use crate::ocr::{workers, OcrError};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

#[test]
fn racing_callers_never_create_more_workers_than_capacity() {
    let admission = workers::Admission::new(2);
    let start = std::sync::Barrier::new(32);
    let release = (std::sync::Mutex::new(false), std::sync::Condvar::new());
    let entered = AtomicUsize::new(0);
    let (result_tx, result_rx) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        let mut callers = Vec::new();
        for _ in 0..32 {
            let (admission, start, release, entered) = (&admission, &start, &release, &entered);
            let result_tx = result_tx.clone();
            callers.push(scope.spawn(move || {
                start.wait();
                let result = workers::run(admission, &workers::ThreadSpawner, || {
                    entered.fetch_add(1, Ordering::SeqCst);
                    let (lock, ready) = release;
                    let (released, timed) = ready
                        .wait_timeout_while(
                            lock.lock().unwrap(),
                            Duration::from_secs(10),
                            |value| !*value,
                        )
                        .unwrap();
                    assert!(*released && !timed.timed_out(), "test release deadline");
                    Ok(())
                });
                result_tx.send(result).unwrap();
            }));
        }
        let busy: Vec<_> = (0..30)
            .map(|_| result_rx.recv_timeout(Duration::from_secs(5)).unwrap())
            .collect();
        *release.0.lock().unwrap() = true;
        release.1.notify_all();
        for caller in callers {
            caller.join().unwrap();
        }
        assert!(busy.iter().all(|result| *result == Err(OcrError::Busy)));
        let completed: Vec<_> = (0..2)
            .map(|_| result_rx.recv_timeout(Duration::from_secs(5)).unwrap())
            .collect();
        assert_eq!(completed, vec![Ok(()), Ok(())]);
        assert_eq!(entered.load(Ordering::SeqCst), 2);
    });
    assert_eq!(
        workers::run(&admission, &workers::ThreadSpawner, || Ok(())),
        Ok(())
    );
}

#[test]
fn joined_panic_is_distinct_from_spawn_failure_and_releases_admission() {
    let admission = workers::Admission::new(1);
    assert_eq!(
        workers::run::<()>(&admission, &workers::ThreadSpawner, || panic!(
            "injected worker panic"
        )),
        Err(OcrError::WorkerPanicked)
    );
    let error = OcrError::Runtime {
        stage: "injected",
        hresult: -1,
    };
    assert_eq!(
        workers::run::<()>(&admission, &workers::ThreadSpawner, || Err(error.clone())),
        Err(error)
    );
    assert_eq!(
        workers::run(&admission, &workers::ThreadSpawner, || Ok(42)),
        Ok(42)
    );
}

#[test]
fn reentrant_worker_succeeds_with_capacity_and_rejects_saturation_without_wait() {
    let admission = workers::Admission::new(2);
    let refused = RefuseSpawn(AtomicUsize::new(0));
    assert_eq!(
        workers::run(&admission, &workers::ThreadSpawner, || {
            workers::run(&admission, &workers::ThreadSpawner, || {
                assert_eq!(
                    workers::run(&admission, &refused, || Ok(())),
                    Err(OcrError::Busy)
                );
                Ok("borrowed result")
            })
        }),
        Ok("borrowed result")
    );
    assert_eq!(refused.0.load(Ordering::SeqCst), 0);
    assert_eq!(
        workers::run(&admission, &workers::ThreadSpawner, || Ok(())),
        Ok(())
    );
}

#[test]
fn occupied_capacity_rejects_busy_before_attempting_spawn() {
    let admission = workers::Admission::new(1);
    let refused = RefuseSpawn(AtomicUsize::new(0));
    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        let admission = &admission;
        let holder = scope.spawn(move || {
            workers::run(admission, &workers::ThreadSpawner, move || {
                entered_tx.send(()).unwrap();
                release_rx.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(())
            })
        });
        entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let result = workers::run(admission, &refused, || Ok(()));
        release_tx.send(()).unwrap();
        let completed = holder.join().unwrap();
        assert_eq!(completed, Ok(()));
        assert_eq!(result, Err(OcrError::Busy));
        assert_eq!(refused.0.load(Ordering::SeqCst), 0);
    });
    assert_eq!(
        workers::run(&admission, &workers::ThreadSpawner, || Ok(())),
        Ok(())
    );
}

struct RefuseSpawn(AtomicUsize);
impl workers::Spawner for RefuseSpawn {
    fn spawn<'scope, 'env, T, F>(
        &self,
        _: &'scope std::thread::Scope<'scope, 'env>,
        _: F,
    ) -> std::io::Result<std::thread::ScopedJoinHandle<'scope, T>>
    where
        F: FnOnce() -> T + Send + 'scope,
        T: Send + 'scope,
    {
        self.0.fetch_add(1, Ordering::SeqCst);
        Err(std::io::Error::from_raw_os_error(5))
    }
}

#[test]
fn spawn_refusal_is_typed_without_running_work_and_releases_admission() {
    let admission = workers::Admission::new(1);
    let spawner = RefuseSpawn(AtomicUsize::new(0));
    let called = AtomicUsize::new(0);
    let result = workers::run(&admission, &spawner, || {
        called.fetch_add(1, Ordering::SeqCst);
        Ok(())
    });
    assert_eq!(
        result,
        Err(OcrError::WorkerSpawn {
            kind: std::io::ErrorKind::PermissionDenied,
            os_code: Some(5),
        })
    );
    assert_eq!(spawner.0.load(Ordering::SeqCst), 1);
    assert_eq!(called.load(Ordering::SeqCst), 0);
    assert_eq!(
        workers::run(&admission, &workers::ThreadSpawner, || Ok(7)),
        Ok(7)
    );
}
