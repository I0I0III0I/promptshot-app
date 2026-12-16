use super::tests::{fixture, png, reply};
use super::*;

// Count payload-sized allocation requests only on the test's calling thread.
// Other tests/the actual IO actor do not affect this structural (not latency) check.
struct CallerAllocator;
thread_local! {
    static TRACK_CALLER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static LARGE_ALLOCATIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}
fn track_allocation(size: usize) {
    if size >= MAX_THUMBNAIL_BYTES {
        let _ = TRACK_CALLER.try_with(|active| {
            if active.get() {
                let _ = LARGE_ALLOCATIONS.try_with(|count| count.set(count.get() + 1));
            }
        });
    }
}
unsafe impl std::alloc::GlobalAlloc for CallerAllocator {
    unsafe fn alloc(&self, layout: std::alloc::Layout) -> *mut u8 {
        track_allocation(layout.size());
        std::alloc::GlobalAlloc::alloc(&std::alloc::System, layout)
    }
    unsafe fn alloc_zeroed(&self, layout: std::alloc::Layout) -> *mut u8 {
        track_allocation(layout.size());
        std::alloc::GlobalAlloc::alloc_zeroed(&std::alloc::System, layout)
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: std::alloc::Layout, size: usize) -> *mut u8 {
        track_allocation(size);
        std::alloc::GlobalAlloc::realloc(&std::alloc::System, ptr, layout, size)
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: std::alloc::Layout) {
        std::alloc::GlobalAlloc::dealloc(&std::alloc::System, ptr, layout);
    }
}
#[global_allocator]
static CALLER_ALLOCATOR: CallerAllocator = CallerAllocator;

#[test]
fn capture_admission_retains_original_allocations_without_caller_copy() {
    // A paused actor makes the ownership transfer observable without timing or IO.
    let (tx, rx) = mpsc::sync_channel(CAPACITY);
    let runtime = Runtime {
        tx,
        admitted: Arc::new(AtomicUsize::new(0)),
        status: Arc::new(Mutex::new(Status::default())),
    };
    let original = Arc::new(vec![17; MAX_ORIGINAL_BYTES]);
    let thumbnail = Arc::new(vec![23; MAX_THUMBNAIL_BYTES]);
    let original_ptr = original.as_ptr();
    let thumbnail_ptr = thumbnail.as_ptr();
    let original_lifetime = Arc::downgrade(&original);
    let thumbnail_lifetime = Arc::downgrade(&thumbnail);
    TRACK_CALLER.with(|active| active.set(true));
    // Positive control: make sure this thread-local observer sees a real copy.
    drop(std::hint::black_box(thumbnail.as_ref().clone()));
    TRACK_CALLER.with(|active| active.set(false));
    assert_eq!(LARGE_ALLOCATIONS.with(|count| count.replace(0)), 1);
    TRACK_CALLER.with(|active| active.set(true));
    for id in 1..=CAPACITY as u64 {
        runtime
            .capture(id, UNIX_EPOCH, "area", &original, &thumbnail)
            .unwrap();
    }
    assert_eq!(
        runtime.capture(9, UNIX_EPOCH, "area", &original, &thumbnail),
        Err(Fault::Busy)
    );
    TRACK_CALLER.with(|active| active.set(false));
    assert_eq!(
        LARGE_ALLOCATIONS.with(|count| count.replace(0)),
        0,
        "payload-sized allocation on capture caller"
    );
    assert_eq!(Arc::strong_count(&original), CAPACITY + 1);
    assert_eq!(Arc::strong_count(&thumbnail), CAPACITY + 1);
    drop(original);
    drop(thumbnail);
    assert!(original_lifetime.upgrade().is_some());
    assert!(thumbnail_lifetime.upgrade().is_some());
    for id in 1..=CAPACITY as u64 {
        let envelope = rx.try_recv().unwrap();
        let Work::Capture(ref capture) = envelope.work else {
            panic!()
        };
        assert_eq!(capture.quick_id, id);
        assert_eq!(
            capture.original.as_ptr(),
            original_ptr,
            "original payload was copied on caller"
        );
        assert_eq!(
            capture.thumbnail.as_ptr(),
            thumbnail_ptr,
            "thumbnail payload was copied on caller"
        );
        drop(envelope);
    }
    assert_eq!(runtime.admitted.load(Ordering::Acquire), 0);
    assert!(original_lifetime.upgrade().is_none());
    assert!(thumbnail_lifetime.upgrade().is_none());
    runtime
        .capture(
            10,
            UNIX_EPOCH,
            "area",
            &Arc::new(Vec::new()),
            &Arc::new(Vec::new()),
        )
        .unwrap();
    drop(rx); // Disconnection drops the accepted envelope and its owners/permit.
    assert_eq!(runtime.admitted.load(Ordering::Acquire), 0);
    let source = Arc::new(vec![42]);
    assert_eq!(
        runtime.capture(11, UNIX_EPOCH, "area", &source, &source),
        Err(Fault::WorkerStopped)
    );
    assert_eq!(Arc::strong_count(&source), 1);
    assert_eq!(runtime.admitted.load(Ordering::Acquire), 0);
}
#[test]
fn capture_owns_private_bytes_and_unsupported_root_is_explicit_without_fallback() {
    let root = fixture("private-copy");
    let (release, blocked) = mpsc::channel();
    let runtime = Runtime::start(
        move || {
            blocked.recv().unwrap();
            Ok(root)
        },
        || TimestampInput::UnixMillis(0),
    )
    .unwrap();
    let expected = png();
    let mut source = expected.clone();
    runtime
        .capture(1, UNIX_EPOCH, "area", &source, &source)
        .unwrap();
    Arc::make_mut(&mut source).fill(0);
    release.send(()).unwrap();
    let Reply::Page(page) = reply(&runtime, Request::List { cursor: None }) else {
        panic!()
    };
    let Reply::Restore(entry) = reply(&runtime, Request::Restore(page.records[0].entry_id.clone()))
    else {
        panic!()
    };
    assert_eq!(entry.original, *expected);
    assert_eq!(entry.thumbnail, *expected);
    let root = fixture("unsupported").with_file_name("unsupported-é");
    let runtime = Runtime::start(move || Ok(root), || TimestampInput::UnixMillis(0)).unwrap();
    assert!(matches!(
        runtime.request(Request::Stats).unwrap().wait(),
        Err(Fault::UnsupportedPath)
    ));
    assert_eq!(
        runtime.status().initialization_error,
        Some(Fault::UnsupportedPath)
    );
}

#[test]
fn explicit_fault_codes_do_not_collapse_acl_paths_or_capacity() {
    assert_eq!(
        fault(io::Error::new(
            io::ErrorKind::InvalidData,
            "DOS alias or unsupported root component"
        )),
        Fault::UnsupportedPath
    );
    assert_eq!(
        fault(io::Error::new(
            io::ErrorKind::InvalidData,
            "unknown or unprotected private ACL/owner"
        )),
        Fault::InvalidAcl
    );
    assert_eq!(
        fault(io::Error::new(io::ErrorKind::StorageFull, "SYNTH")),
        Fault::StorageFull
    );
}
#[test]
fn admission_is_bounded_before_copies_and_recovers_after_failure() {
    let root = fixture("busy");
    let (release, blocked) = mpsc::channel();
    let runtime = Runtime::start(
        move || {
            blocked.recv().unwrap();
            Ok(root)
        },
        || TimestampInput::UnixMillis(0),
    )
    .unwrap();
    let tickets: Vec<_> = (0..CAPACITY)
        .map(|_| runtime.request(Request::Stats).unwrap())
        .collect();
    assert!(matches!(runtime.request(Request::Stats), Err(Fault::Busy)));
    assert_eq!(
        runtime.capture(9, UNIX_EPOCH, "area", &png(), &png()),
        Err(Fault::Busy)
    );
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Failed {
            error: Fault::Busy,
            ..
        })
    ));
    release.send(()).unwrap();
    for ticket in tickets {
        ticket.wait().unwrap();
    }
    reply(&runtime, Request::Stats);
    assert!(matches!(
        runtime.request(Request::Read("../witness.pshot".into())),
        Err(Fault::InvalidData)
    ));
    runtime
        .capture(
            10,
            UNIX_EPOCH,
            "area",
            &Arc::new(b"invalid".to_vec()),
            &Arc::new(b"invalid".to_vec()),
        )
        .unwrap();
    reply(&runtime, Request::Stats);
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Failed {
            quick_id: 10,
            error: Fault::InvalidData
        })
    ));
    assert_eq!(
        runtime.capture(
            11,
            UNIX_EPOCH,
            "area",
            &Arc::new(vec![0; MAX_ORIGINAL_BYTES + 1]),
            &Arc::new(Vec::new())
        ),
        Err(Fault::AssetTooLarge)
    );
    assert_eq!(
        runtime.capture(
            12,
            UNIX_EPOCH - Duration::from_secs(1),
            "area",
            &Arc::new(Vec::new()),
            &Arc::new(Vec::new())
        ),
        Err(Fault::InvalidClock)
    );
    let image = png();
    runtime
        .capture(13, UNIX_EPOCH, "area", &image, &image)
        .unwrap();
    reply(&runtime, Request::Stats);
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Stored { quick_id: 13, .. })
    ));
}
#[test]
fn spawn_failure_never_runs_resolver_and_initialization_failure_has_no_fallback() {
    assert!(matches!(
        Runtime::start_with_spawn(
            || panic!("must not resolve"),
            || TimestampInput::Invalid,
            |_| Err(Fault::WorkerSpawn),
            INTERVAL
        ),
        Err(Fault::WorkerSpawn)
    ));
    let runtime = Runtime::start(|| Err(Fault::AccessDenied), || panic!("must not purge")).unwrap();
    assert!(matches!(
        runtime.request(Request::Stats).unwrap().wait(),
        Err(Fault::AccessDenied)
    ));
    assert!(!runtime.status().ready);
    assert_eq!(
        runtime.status().initialization_error,
        Some(Fault::AccessDenied)
    );
    runtime
        .capture(1, UNIX_EPOCH, "area", &png(), &png())
        .unwrap();
    assert!(runtime.request(Request::Stats).unwrap().wait().is_err());
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Failed {
            error: Fault::AccessDenied,
            ..
        })
    ));
}
#[test]
fn startup_purges_one_clock_batch_and_resumes_deferred_without_touching_witness() {
    use crate::history_policy::RETENTION_MILLIS;
    let root = fixture("purge");
    let witness = root.parent().unwrap().join("witness.pshot");
    std::fs::write(&witness, b"SYNTH project outside history").unwrap();
    let store = Store::create_new(&root).unwrap();
    let image = png();
    for _ in 0..33 {
        store.add(0, "area", &image, &image).unwrap();
    }
    let exact = store.add(1, "area", &image, &image).unwrap();
    let future = store
        .add(RETENTION_MILLIS + 2, "area", &image, &image)
        .unwrap();
    let deferred = store.add(0, "area", &image, &image).unwrap();
    assert_eq!(
        store
            .delete_with_checkpoint(&deferred, |s| if s == "tombstone" {
                Err(io::Error::other("SYNTH"))
            } else {
                Ok(())
            })
            .unwrap(),
        DeleteOutcome::Deferred
    );
    drop(store);
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let runtime = Runtime::start(
        move || Ok(root),
        move || {
            count.fetch_add(1, Ordering::SeqCst);
            TimestampInput::UnixMillis((RETENTION_MILLIS + 1) as i128)
        },
    )
    .unwrap();
    let Reply::Page(page) = reply(&runtime, Request::List { cursor: None }) else {
        panic!()
    };
    assert_eq!(page.records.len(), 2);
    assert!(page.records.iter().any(|r| r.entry_id == exact));
    assert!(page.records.iter().any(|r| r.entry_id == future));
    assert_eq!(runtime.status().purge.erased, 34);
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(
        std::fs::read(witness).unwrap(),
        b"SYNTH project outside history"
    );
    let json = serde_json::to_value(&page).unwrap();
    assert!(json["records"][0].get("original").is_none());
    assert!(json["records"][0].get("path").is_none());
}
