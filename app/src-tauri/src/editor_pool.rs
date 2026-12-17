//! Serialized editor creation/admission. Native callbacks never run under state.
use std::{collections::VecDeque, sync::Mutex};
pub struct Pool<R> {
    state: Mutex<State<R>>,
}
struct State<R> {
    ready: Option<String>,
    pooled: bool,
    building: Option<String>,
    // External handoff outlives the builder/driver reservation. Labels are
    // monotonic generations, never reused, including failed creations.
    external: Option<(String, bool)>,
    cancelled: bool,
    busy: bool,
    warm: bool,
    queue: VecDeque<R>,
}
impl<R> Default for Pool<R> {
    fn default() -> Self {
        Self {
            state: Mutex::new(State {
                ready: None,
                pooled: false,
                building: None,
                external: None,
                cancelled: false,
                busy: false,
                warm: false,
                queue: VecDeque::new(),
            }),
        }
    }
}
impl<R> Pool<R> {
    pub fn ready(&self) -> Option<String> {
        self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).ready.clone()
    }
    pub fn enqueue(&self, r: R) {
        self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).queue.push_back(r);
    }
    pub fn warm(&self) {
        self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).warm = true;
    }
    pub fn release(&self) -> Option<String> {
        let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        s.warm = false;
        s.ready.take()
    }
    pub fn forget(&self, label: &str) {
        let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some((generation, cancelled)) = &mut s.external {
            if generation == label {
                *cancelled = true;
            }
        }
        if s.ready.as_deref() == Some(label) {
            s.ready = None;
        }
        if s.building.as_deref() == Some(label) {
            s.cancelled = true;
        }
    }
    pub fn begin_external(&self, label: String) -> bool {
        let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if s.busy || s.external.is_some() {
            return false;
        }
        s.busy = true;
        s.external = Some((label.clone(), false));
        s.building = Some(label);
        s.cancelled = false;
        true
    }
    pub fn release_external_builder(&self, label: &str) {
        let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if s.building.as_deref() == Some(label) {
            s.busy = false;
            s.building = None;
        }
    }
    /// Only in-memory publication is allowed here: no native call, dispatch,
    /// emit, or other callback which can pump/reenter forget.
    pub fn admit_external(&self, label: &str, publish: impl FnOnce()) -> bool {
        let s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !matches!(&s.external, Some((l, false)) if l == label) {
            return false;
        }
        publish();
        true
    }
    /// Linearize completion after all potentially reentrant notification work.
    pub fn finish_external(&self, label: &str) -> bool {
        let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if s.external.as_ref().map(|(l, _)| l.as_str()) != Some(label) {
            return false;
        }
        let (_, cancelled) = s.external.take().unwrap();
        !cancelled
    }
    #[cfg(test)]
    pub fn try_inspect(&self) -> bool {
        self.state.try_lock().is_ok()
    }
    pub fn drive(
        &self,
        next: impl Fn() -> String,
        create: impl Fn(&str) -> Result<(), String>,
        exists: impl Fn(&str) -> bool,
        assign: impl Fn(&R, &str, bool) -> Result<(), String>,
        complete: impl Fn(R, Result<(), String>),
        destroy: impl Fn(&str),
        existing: impl Fn(&R) -> bool,
    ) {
        {
            let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            if s.busy {
                return;
            }
            s.busy = true;
        }
        loop {
            let front = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).queue.pop_front();
            if let Some(r) = front {
                if existing(&r) {
                    complete(r, Ok(()));
                    continue;
                }
                self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).queue.push_front(r);
            }
            let (ready, request, pooled) = {
                let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                if s.queue.is_empty() && (s.ready.is_some() || !s.warm) {
                    s.busy = false;
                    return;
                }
                let ready = s.ready.take();
                // Do not pop the request until there is a real candidate.
                let request = if ready.is_some() {
                    s.warm = false;
                    s.queue.pop_front()
                } else {
                    None
                };
                (ready, request, s.pooled)
            };
            if let Some(label) = ready {
                if !exists(&label) {
                    if let Some(r) = request {
                        self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).queue.push_front(r);
                    }
                    continue;
                }
                if let Some(r) = request {
                    let result = assign(&r, &label, pooled);
                    if result.is_err() {
                        destroy(&label);
                    }
                    complete(r, result);
                } else {
                    self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).ready = Some(label);
                }
                continue;
            }
            let label = next();
            {
                let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                s.building = Some(label.clone());
                s.cancelled = false;
                s.pooled = s.warm;
            }
            let built = create(&label);
            let (valid, errors) = {
                let mut s = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                let valid = built.is_ok() && !s.cancelled;
                s.building = None;
                let errors = if valid {
                    Vec::new()
                } else {
                    s.warm = false;
                    s.queue.drain(..).collect()
                };
                if valid && (s.warm || !s.queue.is_empty()) {
                    s.ready = Some(label.clone());
                }
                (valid, errors)
            };
            if !valid {
                destroy(&label);
                let error = built
                    .err()
                    .unwrap_or_else(|| "fenêtre fermée pendant création".into());
                for r in errors {
                    complete(r, Err(error.clone()));
                }
            } else {
                let retained = self.state.lock().unwrap_or_else(std::sync::PoisonError::into_inner).ready.as_deref() == Some(label.as_str());
                if !retained {
                    destroy(&label);
                }
            }
        }
    }
}
