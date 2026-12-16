//! Native-only IPC contract for the future *exact* history window. No window
//! is created here. Never serve store originals through a URI/path endpoint.
use crate::{
    capture::Mode,
    history_runtime::{self as rt, Fault, Reply, Request, Runtime},
};
use std::{sync::Arc, time::SystemTime};
use tauri::{AppHandle, Manager, State, WebviewWindow};

// Bound whole command lifetimes, including queued reply buffers/main-thread
// restoration. Separate restore guard survives cancellation inside native closure.
struct Admission {
    active: std::sync::Arc<std::sync::atomic::AtomicUsize>,
    capacity: usize,
}
struct Permit(std::sync::Arc<std::sync::atomic::AtomicUsize>);
impl Admission {
    fn new(capacity: usize) -> Self {
        Self {
            active: Default::default(),
            capacity,
        }
    }
    fn enter(&self) -> Result<Permit, Fault> {
        use std::sync::atomic::Ordering;
        let mut current = self.active.load(Ordering::Acquire);
        loop {
            if current >= self.capacity {
                return Err(Fault::Busy);
            }
            match self.active.compare_exchange_weak(
                current,
                current + 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => break,
                Err(actual) => current = actual,
            }
        }
        Ok(Permit(self.active.clone()))
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::AcqRel);
    }
}
static COMMANDS: std::sync::LazyLock<Admission> = std::sync::LazyLock::new(|| Admission::new(4));
static RESTORE: std::sync::LazyLock<Admission> = std::sync::LazyLock::new(|| Admission::new(1));
pub struct HistoryState(Result<Runtime, Fault>);
#[cfg(test)]
#[path = "history_adapter_tests.rs"]
mod tests;
impl HistoryState {
    fn runtime(&self) -> Result<&Runtime, Fault> {
        self.0.as_ref().map_err(|e| *e)
    }
    fn status(&self) -> rt::Status {
        match &self.0 {
            Ok(r) => r.status(),
            Err(error) => rt::Status {
                initialization_error: Some(*error),
                ..Default::default()
            },
        }
    }
}
// The validated profile guard canonicalizes its trace to a Windows verbatim
// drive path. Store deliberately accepts only ordinary drive-absolute paths;
// drop only that namespace spelling, leaving Store's full attestation intact.
fn private_store_root(root: std::path::PathBuf) -> std::path::PathBuf {
    if let Some(path) = root.to_str().and_then(|path| path.strip_prefix(r"\\?\")) {
        let bytes = path.as_bytes();
        if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
            return std::path::PathBuf::from(path);
        }
    }
    root
}
#[cfg(not(test))]
pub fn initialize(app: &AppHandle, private_root: Option<std::path::PathBuf>) {
    let app_for_root = app.clone();
    let runtime = Runtime::start(
        move || {
            if let Some(root) = private_root {
                return Ok(private_store_root(root));
            }
            // Only ordinary production setup reaches this resolver, on the IO actor.
            let parent = app_for_root
                .path()
                .app_local_data_dir()
                .map_err(|_| Fault::UnsupportedPath)?;
            // Parent creation is not a fallback. Store itself attests every ancestor,
            // creates history-v1 privately and rejects reparse/ACL/unsupported paths.
            std::fs::create_dir_all(&parent).map_err(|e| match e.kind() {
                std::io::ErrorKind::PermissionDenied => Fault::AccessDenied,
                _ => Fault::Io,
            })?;
            Ok(parent.join("history-v1"))
        },
        rt::system_clock,
    );
    app.manage(HistoryState(runtime));
}
#[cfg(test)]
pub fn initialize(app: &AppHandle, _private_root: Option<std::path::PathBuf>) {
    // A product unit test cannot resolve/open a real root even accidentally.
    app.manage(HistoryState(Err(Fault::WorkerStopped)));
}
pub fn capture(app: &AppHandle, id: u64, at: SystemTime, mode: Mode, png: &Arc<Vec<u8>>, thumb: &Arc<Vec<u8>>) {
    let state = app.state::<HistoryState>();
    let mode = match mode {
        Mode::Area => "area",
        Mode::Window => "window",
        Mode::Screen => "screen",
        Mode::Timer => "timer",
        Mode::Scroll => "scroll",
    };
    if let Err(error) = state
        .runtime()
        .and_then(|r| r.capture(id, at, mode, png, thumb))
    {
        // This error is also inspectable via native history_status. Capture lives.
        eprintln!("historique non enregistré : {error:?}");
    }
}
async fn receive(ticket: rt::Ticket) -> Result<Reply, Fault> {
    // Admission was already acquired before scheduling; no unbounded IO jobs.
    tauri::async_runtime::spawn_blocking(move || ticket.wait())
        .await
        .map_err(|_| Fault::WorkerStopped)?
}
fn request(
    window: &WebviewWindow,
    state: &HistoryState,
    request: Request,
) -> Result<rt::Ticket, Fault> {
    rt::authorize(window.label())?;
    state.runtime()?.request(request)
}
#[tauri::command]
pub async fn history_list_page(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    cursor: Option<u64>,
) -> Result<rt::Page, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::List { cursor })?).await? {
        Reply::Page(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub async fn history_read(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<rt::ReadView, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::Read(id))?).await? {
        Reply::Read(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub async fn history_delete(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<rt::Deleted, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::Delete(id))?).await? {
        Reply::Deleted(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub async fn history_stats(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
) -> Result<rt::Stats, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::Stats)?).await? {
        Reply::Stats(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub fn history_status(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
) -> Result<rt::Status, Fault> {
    rt::authorize(window.label())?;
    Ok(state.status())
}
#[tauri::command]
pub async fn history_restore(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<u64, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    let restore = RESTORE.enter()?;
    let Reply::Restore(entry) = receive(request(&window, &state, Request::Restore(id))?).await?
    else {
        return Err(Fault::WorkerStopped);
    };
    // Originals move straight into Quick, never into the IPC response, a project,
    // a fabricated .pshot path or a second Store::add. Editor pins stay untouched.
    let (tx, rx) = std::sync::mpsc::channel();
    let target = app.clone();
    app.run_on_main_thread(move || {
        let _restore = restore;
        let _ = tx.send(crate::quick::restore_history(&target, entry));
    })
    .map_err(|_| Fault::WorkerStopped)?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv()
            .map_err(|_| Fault::WorkerStopped)?
            .map_err(|_| Fault::RestoreUnavailable)
    })
    .await
    .map_err(|_| Fault::WorkerStopped)?
}
