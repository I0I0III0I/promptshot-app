//! Generation-owned admission: at most one posted GUI tick or worker.
//! Le minuteur ne poste un tick que lorsque l'échéance publiée par le worker est atteinte
//! (`next_due`) : cadence élevée sans réveils inutiles du thread GUI, toujours sans backlog.
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};

const GLOBAL_MS: u64 = 300_000;
const TAIL_MS: u64 = 500;
// Explicit bounded encode + GUI-delivery budget; candidate calibration remains required.
// Separate from tail acquisition: never extends the global session lifetime.
pub const ENCODE_MS: u64 = 15_000;
struct Lease {
    deadline: u64,
    stopped: bool,
    encoding: bool,
}
pub struct Clock {
    pub cancelled: AtomicBool,
    pub expired: AtomicBool,
    pending: AtomicBool,
    next: AtomicU64,
    lease: Mutex<Lease>,
}
impl Clock {
    pub fn new() -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            expired: AtomicBool::new(false),
            pending: AtomicBool::new(false),
            next: AtomicU64::new(0),
            lease: Mutex::new(Lease {
                deadline: GLOBAL_MS,
                stopped: false,
                encoding: false,
            }),
        }
    }
    pub fn stop(&self, now: u64) {
        let mut lease = self.lease.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !lease.stopped && !lease.encoding {
            lease.deadline = lease.deadline.min(now.saturating_add(TAIL_MS));
            lease.stopped = true;
        }
    }
    fn valid_locked(&self, now: u64, lease: &Lease) -> bool {
        if now >= lease.deadline {
            self.expired.store(true, Ordering::SeqCst);
        }
        !self.cancelled.load(Ordering::SeqCst) && !self.expired.load(Ordering::SeqCst)
    }
    pub fn valid(&self, now: u64) -> bool {
        self.valid_locked(now, &self.lease.lock().unwrap_or_else(std::sync::PoisonError::into_inner))
    }
    /// Linearized with watchdog validity: an expired tail can never be revived.
    /// Called only after the GUI owns a ready, fresh tail and the worker permit.
    pub fn begin_encode(&self, now: u64) -> bool {
        let mut lease = self.lease.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !self.valid_locked(now, &lease) || !lease.stopped || lease.encoding {
            return false;
        }
        lease.encoding = true;
        lease.deadline = GLOBAL_MS.min(now.saturating_add(ENCODE_MS));
        true
    }
    pub fn admit(&self, now: u64) -> bool {
        self.valid(now)
            && self
                .pending
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
    }
    pub fn admit_terminal(&self) -> bool {
        !self.cancelled.load(Ordering::SeqCst)
            && self
                .pending
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
    }
    /// Indice seulement : l'échéance réelle reste vérifiée par `Auto::due` sur le GUI.
    pub fn set_next(&self, at: u64) {
        self.next.store(at, Ordering::SeqCst);
    }
    pub fn due_hint(&self, now: u64) -> bool {
        now >= self.next.load(Ordering::SeqCst)
    }
    pub fn release(&self) {
        self.pending.store(false, Ordering::SeqCst);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn encode_requires_a_stopped_tail_so_a_full_result_must_stop_first() {
        // Résultat plein publié sans Terminer : l'arrêt implicite doit précéder l'encodage.
        let c = Clock::new();
        assert!(!c.begin_encode(1_000), "jamais d'encodage sans arrêt");
        c.stop(1_000);
        assert!(c.begin_encode(1_010));
    }
    #[test]
    fn no_backlog_and_delay_is_one_fresh_tick() {
        let c = Clock::new();
        assert!(c.admit(0));
        for t in 1..1000 {
            assert!(!c.admit(t));
        }
        c.release();
        assert!(c.admit(1000));
    }
    #[test]
    fn cancel_does_not_release_inflight_or_revive() {
        let c = Clock::new();
        assert!(c.admit(0));
        c.cancelled.store(true, Ordering::SeqCst);
        c.release();
        assert!(!c.admit(100));
        assert!(!c.valid(100));
    }
    #[test]
    fn stop_expires_even_without_gui_samples() {
        let c = Clock::new();
        assert!(c.admit(0));
        c.stop(100);
        assert!(c.valid(599));
        assert!(!c.valid(600));
        c.release();
        assert!(!c.admit(601));
    }
    #[test]
    fn stop_is_idempotent_not_extended_by_retry() {
        let c = Clock::new();
        c.stop(100);
        c.stop(400);
        assert!(!c.valid(600));
    }
    #[test]
    fn old_callback_cannot_release_new_generation() {
        let old = Clock::new();
        let new = Clock::new();
        assert!(old.admit(0));
        old.cancelled.store(true, Ordering::SeqCst);
        assert!(new.admit(0));
        old.release();
        assert!(!new.admit(100));
    }
    #[test]
    fn next_due_hint_gates_posts_without_touching_admission() {
        let c = Clock::new();
        assert!(c.due_hint(0));
        c.set_next(116);
        assert!(!c.due_hint(115));
        assert!(c.due_hint(116));
        // L'indice ne remplace ni la validité ni l'admission unique.
        assert!(c.admit(116));
        assert!(!c.admit(117));
        c.cancelled.store(true, Ordering::SeqCst);
        c.release();
        assert!(!c.admit(200));
    }
    #[test]
    fn lifetime_expires_without_samples() {
        assert!(!Clock::new().valid(300_000));
    }
}
