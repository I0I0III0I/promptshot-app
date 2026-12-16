use super::*;
#[test]
fn worker_panic_fails_pending_capture_and_releases_queue_permits() {
    let (release, blocked) = mpsc::channel();
    let (done_tx, done) = mpsc::channel();
    let runtime = Runtime::start_with_spawn(
        move || {
            blocked.recv().unwrap();
            panic!("SYNTH resolver panic")
        },
        || TimestampInput::Invalid,
        move |job| {
            std::thread::Builder::new()
                .spawn(move || {
                    job();
                    done_tx.send(()).unwrap();
                })
                .map(|_| ())
                .map_err(|_| Fault::WorkerSpawn)
        },
        INTERVAL,
    )
    .unwrap();
    let source = Arc::new(b"SYNTH".to_vec());
    let weak = Arc::downgrade(&source);
    runtime
        .capture(7, UNIX_EPOCH, "area", &source, &source)
        .unwrap();
    drop(source);
    assert!(weak.upgrade().is_some());
    let ticket = runtime.request(Request::Stats).unwrap();
    release.send(()).unwrap();
    done.recv_timeout(Duration::from_secs(3)).unwrap();
    assert!(matches!(ticket.wait(), Err(Fault::WorkerStopped)));
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Failed {
            quick_id: 7,
            error: Fault::WorkerStopped
        })
    ));
    assert!(!runtime.status().ready);
    assert_eq!(runtime.admitted.load(Ordering::Acquire), 0);
    assert!(weak.upgrade().is_none(), "panic releases retained payloads");
    assert!(matches!(
        runtime.request(Request::Stats),
        Err(Fault::WorkerStopped)
    ));
}
