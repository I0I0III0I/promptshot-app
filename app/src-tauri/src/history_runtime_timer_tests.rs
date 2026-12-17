use super::tests::{fixture, png, reply};
use super::*;
#[test]
fn automatic_running_retry_reports_deferred_then_resumes_with_one_now_per_batch() {
    use std::os::windows::fs::OpenOptionsExt;
    let root = fixture("timer");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let id = store.add(0, "screen", &image, &image).unwrap();
    assert_eq!(
        store
            .delete_with_checkpoint(&id, |s| if s == "tombstone" {
                Err(io::Error::other("SYNTH"))
            } else {
                Ok(())
            })
            .unwrap(),
        DeleteOutcome::Deferred
    );
    drop(store);
    let held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(root.join("staging").join(&id).join("original.png"))
        .unwrap();
    let (tx, rx) = mpsc::channel();
    let runtime = Runtime::start_with_interval(
        move || Ok(root),
        move || {
            tx.send(()).unwrap();
            TimestampInput::UnixMillis(0)
        },
        Duration::from_millis(100),
    )
    .unwrap();
    rx.recv_timeout(Duration::from_secs(3)).unwrap();
    reply(&runtime, Request::Stats);
    assert_eq!(runtime.status().purge.deferred, 1);
    drop(held);
    rx.recv_timeout(Duration::from_secs(3)).unwrap();
    reply(&runtime, Request::Stats);
    assert_eq!(runtime.status().purge.deferred, 0);
    assert_eq!(runtime.status().purge.erased, 1);
}
#[test]
fn invalid_clock_does_not_purge_and_capacity_failure_does_not_claim_capture_stored() {
    let root = fixture("full");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    for _ in 0..crate::history_store::MAX_TRANSACTIONS {
        store.add(0, "area", &image, &image).unwrap();
    }
    drop(store);
    let runtime = Runtime::start(move || Ok(root), || TimestampInput::Invalid).unwrap();
    runtime
        .capture(1, UNIX_EPOCH, "area", &image, &image)
        .unwrap();
    reply(&runtime, Request::Stats);
    assert_eq!(runtime.status().purge.error, Some(Fault::InvalidClock));
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Failed {
            error: Fault::StorageFull,
            ..
        })
    ));
    let Reply::Page(first) = reply(&runtime, Request::List { cursor: None }) else {
        panic!()
    };
    assert_eq!(first.records.len(), MAX_LIST);
    let token = first.next.unwrap();
    let Reply::Page(second) = reply(
        &runtime,
        Request::List {
            cursor: Some(token),
        },
    ) else {
        panic!()
    };
    assert_eq!(second.records.len(), MAX_LIST);
    assert!(matches!(
        runtime
            .request(Request::List {
                cursor: Some(token)
            })
            .unwrap()
            .wait(),
        Err(Fault::StaleCursor)
    ));
    let Reply::Deleted(Deleted::Erased) =
        reply(&runtime, Request::Delete(first.records[0].entry_id.clone()))
    else {
        panic!()
    };
    assert!(matches!(
        runtime
            .request(Request::Read(first.records[0].entry_id.clone()))
            .unwrap()
            .wait(),
        Err(Fault::NotFound)
    ));
}
