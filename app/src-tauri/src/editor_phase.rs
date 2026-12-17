//! Diagnostic-only, lossy nonblocking producer; durable immutable phase receipts.
//! Absence of a receipt is UNKNOWN (queue full/writer failure/process exit), not success.
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    mpsc::{sync_channel, SyncSender},
    OnceLock,
};
static REQUEST: AtomicU64 = AtomicU64::new(1);
static EVENT: AtomicU64 = AtomicU64::new(1);
static LOST: AtomicU64 = AtomicU64::new(0);
static WRITER: OnceLock<Option<SyncSender<Value>>> = OnceLock::new();
#[cfg(test)]
mod queue_tests {
    use super::*;
    #[test]
    fn full_and_disconnected_queue_return_without_product_lock_wait() {
        let (tx, rx) = sync_channel(1);
        let pool = std::sync::Mutex::new(());
        let _held = pool.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let before = LOST.load(Ordering::Relaxed);
        try_enqueue(&tx, json!({"first":true}));
        try_enqueue(&tx, json!({"overflow":true}));
        assert!(LOST.load(Ordering::Relaxed) > before);
        assert_eq!(rx.try_recv().unwrap()["first"], true);
        drop(rx);
        let before = LOST.load(Ordering::Relaxed);
        try_enqueue(&tx, json!({"disconnected":true}));
        assert!(LOST.load(Ordering::Relaxed) > before);
    }
}

// Bounded diagnostic-only correlation, immutable once per actual editor generation.
// No global mutex or callback/COM wait; capacity refusal is explicit, never aliasing.
static CREATIONS: [std::sync::atomic::AtomicPtr<Trace>; 1024] =
    [const { std::sync::atomic::AtomicPtr::new(std::ptr::null_mut()) }; 1024];
std::thread_local! { static TASK: std::cell::RefCell<Option<Trace>> = const { std::cell::RefCell::new(None) }; }

pub(crate) fn task_scope<T>(trace: &Trace, work: impl FnOnce() -> T) -> T {
    if trace.0.is_none() {
        return work();
    }
    struct Restore(Option<Trace>);
    impl Drop for Restore {
        fn drop(&mut self) {
            TASK.with(|slot| {
                slot.replace(self.0.take());
            });
        }
    }
    let _restore = Restore(TASK.with(|slot| slot.replace(Some(trace.clone()))));
    work()
}
fn try_enqueue(tx: &SyncSender<Value>, value: Value) {
    if tx.try_send(value).is_err() {
        LOST.fetch_add(1, Ordering::Relaxed);
    }
}
fn generation(label: &str) -> Option<usize> {
    let suffix = label.strip_prefix("editor-")?;
    if suffix.is_empty() || !suffix.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    suffix.parse::<usize>().ok()?.checked_sub(1)
}

#[link(name = "kernel32")]
extern "system" {
    fn QueryPerformanceCounter(value: *mut i64) -> i32;
    fn QueryPerformanceFrequency(value: *mut i64) -> i32;
    fn GetCurrentThreadId() -> u32;
}
fn qpc() -> (i64, i64) {
    let (mut ticks, mut frequency) = (0, 0);
    unsafe {
        QueryPerformanceCounter(&mut ticks);
        QueryPerformanceFrequency(&mut frequency);
    }
    (ticks, frequency)
}
fn writer() -> Option<&'static SyncSender<Value>> {
    WRITER
        .get_or_init(|| {
            let (tx, rx) = sync_channel::<Value>(1024);
            std::thread::Builder::new()
                .name("editor-phase-writer".into())
                .spawn(move || {
                    for value in rx {
                        let leaf = format!(
                            "editor-phase-{:012}.json",
                            value["event_id"].as_u64().unwrap_or(0)
                        );
                        let outcome = serde_json::to_vec(&value)
                            .map_err(std::io::Error::other)
                            .and_then(|bytes| crate::test_diagnostic::publish(&leaf, &bytes));
                        if let Err(error) = outcome {
                            LOST.fetch_add(1, Ordering::Relaxed);
                            crate::test_diagnostic::record_failure(&leaf, &error);
                        }
                    }
                })
                .map_err(|error| {
                    crate::test_diagnostic::record_failure("editor-phase-writer", &error);
                    error
                })
                .ok()
                .map(|_| tx)
        })
        .as_ref()
}
#[derive(Clone, Default)]
pub(crate) struct Trace(Option<Context>);
#[derive(Clone)]
struct Context {
    request: u64,
    capture: Option<u64>,
    start: i64,
    frequency: i64,
    label: Option<String>,
}
impl Trace {
    pub(crate) fn new(capture: Option<u64>) -> Self {
        if !crate::test_diagnostic::phase_enabled() {
            return Self::default();
        }
        // Initialization happens before any instrumented product mutex acquisition.
        let _ = writer();
        Self::enabled(capture)
    }
    pub(crate) fn for_task(capture: u64) -> Self {
        if !crate::test_diagnostic::phase_enabled() {
            return Self::default();
        }
        // Only prewarm inherits this scope: reentrant Annoter must get its own request.
        if let Some(mut inherited) = TASK.with(|slot| slot.borrow().clone()) {
            if let Some(c) = inherited.0.as_mut() {
                c.capture = Some(capture);
            }
            return inherited;
        }
        Self::new(Some(capture))
    }
    fn enabled(capture: Option<u64>) -> Self {
        let (start, frequency) = qpc();
        Self(Some(Context {
            request: REQUEST.fetch_add(1, Ordering::Relaxed),
            capture,
            start,
            frequency,
            label: None,
        }))
    }
    #[cfg(test)]
    pub(crate) fn synthetic(capture: u64) -> Self {
        Self::enabled(Some(capture))
    }
    pub(crate) fn bind_creation(&self) {
        let Some(c) = &self.0 else {
            return;
        };
        let result = c
            .label
            .as_deref()
            .and_then(generation)
            .and_then(|n| CREATIONS.get(n))
            .map(|slot| {
                let ptr = Box::into_raw(Box::new(self.clone()));
                if slot
                    .compare_exchange(
                        std::ptr::null_mut(),
                        ptr,
                        Ordering::Release,
                        Ordering::Relaxed,
                    )
                    .is_ok()
                {
                    true
                } else {
                    unsafe {
                        drop(Box::from_raw(ptr));
                    }
                    false
                }
            })
            .unwrap_or(false);
        if !result {
            self.error(
                "correlation.creation_refused",
                "missing/duplicate/out-of-capacity generation",
            );
        }
    }
    /// Témoin de profil WebView (bancs de test seulement).
    #[cfg(any(test, feature = "qa"))]
    pub(crate) fn for_creation(label: &str) -> Self {
        if !crate::test_diagnostic::phase_enabled() {
            return Self::default();
        }
        if let Some(trace) = generation(label)
            .and_then(|n| CREATIONS.get(n))
            .and_then(|slot| {
                // Entries are immutable and retained until process exit (at most 1024).
                unsafe { slot.load(Ordering::Acquire).as_ref() }
            })
        {
            return trace.clone();
        }
        let trace = Self::new(None).label(label);
        if label.starts_with("editor-") {
            trace.error(
                "correlation.creation_missing",
                "no registered creation; request/capture unknown",
            );
        }
        trace
    }
    // Real boundaries wrapped once and extracted verbatim by the offline harness.
    #[cfg(any(test, feature = "qa"))]
    pub(crate) fn boundary<T, E>(
        &self,
        entered: &str,
        returned: &str,
        error: &str,
        work: impl FnOnce() -> Result<T, E>,
    ) -> Result<T, E> {
        self.phase(entered, None);
        let result = work();
        self.phase(returned, Some(result.is_ok()));
        if result.is_err() {
            self.error(
                error,
                "boundary returned error; inspect immutable witness/stderr",
            );
        }
        result
    }
    pub(crate) fn label(&self, label: &str) -> Self {
        let mut out = self.clone();
        if let Some(c) = out.0.as_mut() {
            c.label = Some(label.into());
        }
        out
    }
    pub(crate) fn record(&self, phase: &str, ok: Option<bool>) -> Option<Value> {
        let c = self.0.as_ref()?;
        let (tick, _) = qpc();
        Some(
            json!({"schema":1,"event_id":EVENT.fetch_add(1,Ordering::Relaxed),
            "request_id":c.request,"capture_id":c.capture,"label":c.label,
            "generation":c.label.as_deref().and_then(|s|s.strip_prefix("editor-")).and_then(|s|s.parse::<u64>().ok()),
            "phase":phase,"ok":ok,"clock":"QPC","qpc_ticks":tick,"qpc_frequency":c.frequency,
            "elapsed_ms":if c.frequency>0 {(tick-c.start) as f64*1000.0/c.frequency as f64}else{0.0},
            "pid":std::process::id(),"thread_id":unsafe{GetCurrentThreadId()},
            "lost_before":LOST.load(Ordering::Relaxed)}),
        )
    }
    pub(crate) fn phase(&self, phase: &str, ok: Option<bool>) {
        // No filesystem access, product mutex, wait, retry or callback on producers.
        let Some(value) = self.record(phase, ok) else {
            return;
        };
        Self::enqueue(value);
    }
    pub(crate) fn error(&self, phase: &str, error: &str) {
        let Some(mut value) = self.record(phase, Some(false)) else {
            return;
        };
        value["error"] = json!(error);
        Self::enqueue(value);
    }
    fn enqueue(value: Value) {
        match WRITER.get().and_then(|w| w.as_ref()) {
            Some(tx) => try_enqueue(tx, value),
            None => {
                LOST.fetch_add(1, Ordering::Relaxed);
            }
        }
    }
}
