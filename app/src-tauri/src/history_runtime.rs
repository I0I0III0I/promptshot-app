//! Bounded, private history actor. No UI or path authority in requests.
use crate::history_policy::{validate_id, TimestampInput};
use crate::history_store::{
    DeleteOutcome, Entry, ListCursor, Record, Store, MAX_LIST, MAX_ORIGINAL_BYTES,
    MAX_THUMBNAIL_BYTES,
};
use serde::Serialize;
use std::{
    io,
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
pub const CAPACITY: usize = 4;
const INTERVAL: Duration = Duration::from_secs(60);
fn fault(e: io::Error) -> Fault {
    // Store's fixed diagnostics contain no caller paths. Preserve its reviewed
    // API unchanged while separating native policy refusals for future UI.
    if e.kind() == io::ErrorKind::InvalidData {
        match e.to_string().as_str() {
            "non-UTF8 root"
            | "DOS alias or unsupported root component"
            | "absolute fresh root required"
            | "only local drive paths supported"
            | "noncanonical root" => return Fault::UnsupportedPath,
            "unknown ACL SID"
            | "unknown or unprotected private ACL/owner"
            | "private ACL must contain exactly one ACE"
            | "unknown or broadened private ACE"
            | "private ACE is not current user only" => return Fault::InvalidAcl,
            _ => (),
        }
    }
    match e.kind() {
        io::ErrorKind::StorageFull => Fault::StorageFull,
        io::ErrorKind::PermissionDenied => Fault::AccessDenied,
        io::ErrorKind::InvalidInput | io::ErrorKind::Unsupported => Fault::UnsupportedPath,
        io::ErrorKind::InvalidData => Fault::InvalidData,
        io::ErrorKind::NotFound => Fault::NotFound,
        _ => Fault::Io,
    }
}
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum CaptureState {
    Pending { quick_id: u64 },
    Stored { quick_id: u64, entry_id: String },
    Failed { quick_id: u64, error: Fault },
}
#[derive(Debug, Clone, Default, Serialize)]
pub struct PurgeStatus {
    pub scanned: usize,
    pub erased: usize,
    pub deferred: usize,
    pub refused: usize,
    pub error: Option<Fault>,
}
#[derive(Debug, Clone, Default, Serialize)]
pub struct Status {
    pub ready: bool,
    pub initialization_error: Option<Fault>,
    pub last_capture: Option<CaptureState>,
    pub purge: PurgeStatus,
}
#[derive(Debug, Serialize)]
pub struct Page {
    pub records: Vec<Record>,
    pub next: Option<u64>,
}
#[derive(Debug, Serialize)]
pub struct ReadView {
    pub record: Record,
    pub thumbnail: Vec<u8>,
}
#[derive(Debug, Default, Serialize)]
pub struct Stats {
    pub entries: usize,
    pub asset_bytes: u64,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Deleted {
    Absent,
    Erased,
    PurgeDeferred,
}
#[derive(Debug)]
pub enum Reply {
    Page(Page),
    Read(ReadView),
    Restore(Entry),
    Deleted(Deleted),
    Stats(Stats),
    Captured(String),
}
pub enum Request {
    List { cursor: Option<u64> },
    Read(String),
    Restore(String),
    Delete(String),
    Stats,
}
struct Capture {
    quick_id: u64,
    at: i64,
    mode: String,
    original: Arc<Vec<u8>>,
    thumbnail: Arc<Vec<u8>>,
}
enum Work {
    Request(Request),
    Capture(Capture),
}
struct Permit(Arc<AtomicUsize>);
impl Drop for Permit {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}
struct Envelope {
    work: Work,
    reply: Option<mpsc::Sender<Result<Reply, Fault>>>,
    _permit: Permit,
}
pub struct Ticket(mpsc::Receiver<Result<Reply, Fault>>);
impl Ticket {
    pub fn wait(self) -> Result<Reply, Fault> {
        self.0.recv().unwrap_or(Err(Fault::WorkerStopped))
    }
}
pub struct Runtime {
    tx: mpsc::SyncSender<Envelope>,
    admitted: Arc<AtomicUsize>,
    status: Arc<Mutex<Status>>,
}
impl Runtime {
    // Crate-private injection only. No IPC/CLI/environment root override.
    pub(crate) fn start(
        root: impl FnOnce() -> Result<PathBuf, Fault> + Send + 'static,
        clock: impl Fn() -> TimestampInput + Send + 'static,
    ) -> Result<Self, Fault> {
        Self::start_with_interval(root, clock, INTERVAL)
    }
    fn start_with_interval(
        root: impl FnOnce() -> Result<PathBuf, Fault> + Send + 'static,
        clock: impl Fn() -> TimestampInput + Send + 'static,
        interval: Duration,
    ) -> Result<Self, Fault> {
        Self::start_with_spawn(
            root,
            clock,
            |job| {
                std::thread::Builder::new()
                    .name("history-io".into())
                    .spawn(job)
                    .map(|_| ())
                    .map_err(|_| Fault::WorkerSpawn)
            },
            interval,
        )
    }
    fn start_with_spawn(
        root: impl FnOnce() -> Result<PathBuf, Fault> + Send + 'static,
        clock: impl Fn() -> TimestampInput + Send + 'static,
        spawn: impl FnOnce(Box<dyn FnOnce() + Send>) -> Result<(), Fault>,
        interval: Duration,
    ) -> Result<Self, Fault> {
        let (tx, rx) = mpsc::sync_channel(CAPACITY);
        let status = Arc::new(Mutex::new(Status::default()));
        let shared = status.clone();
        spawn(Box::new(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                worker(rx, root, clock, &shared, interval)
            }));
            if result.is_err() {
                let mut s = shared.lock().unwrap_or_else(|e| e.into_inner());
                s.ready = false;
                s.initialization_error = Some(Fault::WorkerStopped);
                if let Some(CaptureState::Pending { quick_id }) = s.last_capture {
                    s.last_capture = Some(CaptureState::Failed {
                        quick_id,
                        error: Fault::WorkerStopped,
                    });
                }
            }
        }))?;
        Ok(Self {
            tx,
            admitted: Arc::new(AtomicUsize::new(0)),
            status,
        })
    }
    pub fn status(&self) -> Status {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
    fn permit(&self) -> Result<Permit, Fault> {
        let mut current = self.admitted.load(Ordering::Acquire);
        loop {
            if current >= CAPACITY {
                return Err(Fault::Busy);
            }
            match self.admitted.compare_exchange_weak(
                current,
                current + 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => break,
                Err(actual) => current = actual,
            }
        }
        Ok(Permit(self.admitted.clone()))
    }
    pub fn request(&self, request: Request) -> Result<Ticket, Fault> {
        match &request {
            Request::Read(id) | Request::Restore(id) | Request::Delete(id) => {
                validate_id(id).map_err(|_| Fault::InvalidData)?
            }
            _ => (),
        }
        let permit = self.permit()?;
        let (tx, rx) = mpsc::channel();
        self.tx
            .try_send(Envelope {
                work: Work::Request(request),
                reply: Some(tx),
                _permit: permit,
            })
            .map_err(send_fault)?;
        Ok(Ticket(rx))
    }
    pub fn capture(
        &self,
        quick_id: u64,
        at: SystemTime,
        mode: &str,
        original: &Arc<Vec<u8>>,
        thumbnail: &Arc<Vec<u8>>,
    ) -> Result<(), Fault> {
        let result = (|| {
            let at = at
                .duration_since(UNIX_EPOCH)
                .ok()
                .and_then(|d| i64::try_from(d.as_millis()).ok())
                .ok_or(Fault::InvalidClock)?;
            if original.len() > MAX_ORIGINAL_BYTES || thumbnail.len() > MAX_THUMBNAIL_BYTES {
                return Err(Fault::AssetTooLarge);
            }
            let permit = self.permit()?;
            let capture = Capture {
                quick_id,
                at,
                mode: mode.to_owned(),
                // Retain the existing allocations only after admission. No
                // payload copy or deferred borrow on the capture/UI thread.
                original: Arc::clone(original),
                thumbnail: Arc::clone(thumbnail),
            };
            let mut status = self.status.lock().unwrap_or_else(|e| e.into_inner());
            self.tx
                .try_send(Envelope {
                    work: Work::Capture(capture),
                    reply: None,
                    _permit: permit,
                })
                .map_err(send_fault)?;
            status.last_capture = Some(CaptureState::Pending { quick_id });
            Ok(())
        })();
        if let Err(error) = result {
            self.status
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .last_capture = Some(CaptureState::Failed { quick_id, error });
        }
        result
    }
}
fn send_fault<T>(e: mpsc::TrySendError<T>) -> Fault {
    match e {
        mpsc::TrySendError::Full(_) => Fault::Busy,
        mpsc::TrySendError::Disconnected(_) => Fault::WorkerStopped,
    }
}
pub(crate) fn system_clock() -> TimestampInput {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .map(|v| TimestampInput::UnixMillis(v as i128))
        .unwrap_or(TimestampInput::Invalid)
}
fn worker(
    rx: mpsc::Receiver<Envelope>,
    root: impl FnOnce() -> Result<PathBuf, Fault>,
    clock: impl Fn() -> TimestampInput,
    status: &Mutex<Status>,
    interval: Duration,
) {
    let store = root().and_then(|root| match Store::open(&root) {
        Ok(store) => Ok(store),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Store::create_new(&root).map_err(fault),
        Err(e) => Err(fault(e)),
    });
    #[cfg(not(test))]
    let store = store.and_then(|store| {
        crate::test_webview_profile::publish_history_root(&store).map_err(fault)?;
        Ok(store)
    });
    {
        let mut s = status.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        s.ready = store.is_ok();
        s.initialization_error = store.as_ref().err().copied();
    }
    if let Ok(store) = &store {
        let result = purge(store, clock());
        status.lock().unwrap_or_else(std::sync::PoisonError::into_inner).purge = result;
    }
    let mut last_purge = Instant::now();
    let mut cursor: Option<(u64, ListCursor)> = None;
    let mut generation: u64 = 0;
    loop {
        let work = match rx.recv_timeout(interval.saturating_sub(last_purge.elapsed())) {
            Ok(work) => Some(work),
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => None,
        };
        if work.is_none() || last_purge.elapsed() >= interval {
            if let Ok(store) = &store {
                let result = purge(store, clock());
                status.lock().unwrap_or_else(std::sync::PoisonError::into_inner).purge = result;
            }
            last_purge = Instant::now();
        }
        let Some(work) = work else { continue };
        let captured = match &work.work {
            Work::Capture(c) => Some(c.quick_id),
            _ => None,
        };
        let result = match &store {
            Err(error) => Err(*error),
            Ok(store) => match work.work {
                Work::Capture(c) => store
                    .add(c.at, &c.mode, &c.original, &c.thumbnail)
                    .map(Reply::Captured)
                    .map_err(fault),
                Work::Request(Request::List { cursor: token }) => {
                    let current = match token {
                        None => {
                            cursor = None;
                            Ok(None)
                        }
                        Some(token) => match cursor.take() {
                            Some((saved, c)) if token == saved => Ok(Some(c)),
                            _ => Err(Fault::StaleCursor),
                        },
                    };
                    current
                        .and_then(|c| store.list_page(MAX_LIST, c).map_err(fault))
                        .map(|page| {
                            generation = generation.wrapping_add(1);
                            let next = page.next.map(|c| {
                                cursor = Some((generation, c));
                                generation
                            });
                            Reply::Page(Page {
                                records: page.records,
                                next,
                            })
                        })
                }
                Work::Request(Request::Read(id)) => store
                    .read(&id)
                    .map(|e| {
                        Reply::Read(ReadView {
                            record: e.record,
                            thumbnail: e.thumbnail,
                        })
                    })
                    .map_err(fault),
                Work::Request(Request::Restore(id)) => {
                    store.read(&id).map(Reply::Restore).map_err(fault)
                }
                Work::Request(Request::Delete(id)) => store
                    .delete(&id)
                    .map(|o| {
                        Reply::Deleted(match o {
                            DeleteOutcome::Absent => Deleted::Absent,
                            DeleteOutcome::Erased => Deleted::Erased,
                            _ => {
                                status.lock().unwrap_or_else(std::sync::PoisonError::into_inner).purge.deferred += 1;
                                Deleted::PurgeDeferred
                            }
                        })
                    })
                    .map_err(fault),
                Work::Request(Request::Stats) => stats(store).map(Reply::Stats),
            },
        };
        if let Some(quick_id) = captured {
            let mut s = status.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            if matches!(s.last_capture, Some(CaptureState::Pending { quick_id: pending }) if pending == quick_id)
            {
                s.last_capture = Some(match &result {
                    Ok(Reply::Captured(id)) => CaptureState::Stored {
                        quick_id,
                        entry_id: id.clone(),
                    },
                    Err(error) => CaptureState::Failed {
                        quick_id,
                        error: *error,
                    },
                    _ => unreachable!(),
                });
            }
        }
        if let Some(reply) = work.reply {
            let _ = reply.send(result);
        }
    }
}
fn purge(store: &Store, now: TimestampInput) -> PurgeStatus {
    let mut result = PurgeStatus::default();
    if !matches!(now, TimestampInput::UnixMillis(v) if v >= 0 && v <= i64::MAX as i128) {
        result.error = Some(Fault::InvalidClock);
        return result;
    }
    let mut cursor = None;
    loop {
        match store.purge_expired(now, MAX_LIST, cursor) {
            Ok(page) => {
                result.scanned += page.scanned;
                result.erased += page.erased;
                result.deferred += page.deferred;
                result.refused += page.refused;
                cursor = page.next;
                if cursor.is_none() {
                    break;
                }
            }
            Err(e) => {
                result.error = Some(fault(e));
                break;
            }
        }
    }
    if result.refused > 0 && result.error.is_none() {
        result.error = Some(Fault::PurgeRefused);
    }
    result
}
fn stats(store: &Store) -> Result<Stats, Fault> {
    let mut stats = Stats::default();
    let mut cursor = None;
    loop {
        let page = store.list_page(MAX_LIST, cursor).map_err(fault)?;
        for record in page.records {
            stats.entries += 1;
            stats.asset_bytes += record.original_bytes + record.thumbnail_bytes;
        }
        cursor = page.next;
        if cursor.is_none() {
            break;
        }
    }
    Ok(stats)
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Fault {
    Forbidden,
    Busy,
    WorkerStopped,
    WorkerSpawn,
    StorageFull,
    UnsupportedPath,
    AccessDenied,
    InvalidAcl,
    InvalidData,
    NotFound,
    Io,
    AssetTooLarge,
    InvalidClock,
    StaleCursor,
    PurgeRefused,
    RestoreUnavailable,
    /// Presse-papiers Windows occupé ou refusé (copie depuis l'Historique).
    ClipboardUnavailable,
    /// L'éditeur n'a pas pu s'ouvrir sur la capture restaurée.
    EditorUnavailable,
    /// Glisser refusé (bouton relâché, autre sortie en cours) ou impossible.
    DragUnavailable,
    /// L'épinglage de la capture restaurée a échoué.
    PinUnavailable,
}
pub fn authorize(label: &str) -> Result<(), Fault> {
    if label == "history" {
        Ok(())
    } else {
        Err(Fault::Forbidden)
    }
}

#[cfg(test)]
#[path = "history_runtime_contract_tests.rs"]
mod contract_tests;
#[cfg(test)]
#[path = "history_runtime_failure_tests.rs"]
mod failure_tests;
#[cfg(test)]
#[path = "history_runtime_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "history_runtime_timer_tests.rs"]
mod timer_tests;
