use super::*;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::{Duration, UNIX_EPOCH},
};

pub(super) fn fixture(label: &str) -> PathBuf {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let app = if manifest.ends_with("src-tauri") {
        manifest.parent().unwrap()
    } else {
        manifest.parent().unwrap().parent().unwrap()
    };
    let base = app.join("tests/out/v2-history-integration/fixtures");
    std::fs::create_dir_all(&base).unwrap();
    let path = base.join(format!(
        "SYNTH-{label}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&path).unwrap();
    path.join("history-v1")
}
pub(super) fn png() -> Arc<Vec<u8>> {
    let mut b = Vec::new();
    {
        let mut e = png::Encoder::new(&mut b, 1, 1);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.write_header()
            .unwrap()
            .write_image_data(&[12, 34, 56, 255])
            .unwrap();
    }
    Arc::new(b)
}
pub(super) fn reply(runtime: &Runtime, request: Request) -> Reply {
    runtime.request(request).unwrap().wait().unwrap()
}
#[test]
fn actor_shares_capture_and_restores_without_mutating_date_or_store() {
    let root = fixture("roundtrip");
    let calls = Arc::new(AtomicUsize::new(0));
    let n = calls.clone();
    let runtime = Runtime::start(
        move || Ok(root),
        move || {
            n.fetch_add(1, Ordering::SeqCst);
            TimestampInput::UnixMillis(1234)
        },
    )
    .unwrap();
    let bytes = png();
    runtime
        .capture(
            1,
            UNIX_EPOCH + Duration::from_millis(123),
            "area",
            &bytes,
            &bytes,
        )
        .unwrap();
    let Reply::Page(page) = reply(&runtime, Request::List { cursor: None }) else {
        panic!()
    };
    assert_eq!(page.records.len(), 1);
    let record = &page.records[0];
    assert_eq!(record.captured_at, 123);
    let id = record.entry_id.clone();
    let Reply::Restore(snapshot) = reply(&runtime, Request::Restore(id.clone())) else {
        panic!()
    };
    assert_eq!(snapshot.record.captured_at, 123);
    assert_eq!(snapshot.original, *bytes);
    let Reply::Stats(stats) = reply(&runtime, Request::Stats) else {
        panic!()
    };
    assert_eq!(stats.entries, 1);
    let Reply::Read(read) = reply(&runtime, Request::Read(id)) else {
        panic!()
    };
    assert_eq!(read.thumbnail, *bytes);
    assert_eq!(
        calls.load(Ordering::SeqCst),
        1,
        "one startup batch, never clock-per-entry"
    );
    assert!(matches!(
        runtime.status().last_capture,
        Some(CaptureState::Stored { quick_id: 1, .. })
    ));
}

#[test]
fn same_date_captures_are_unique_and_outlive_dropped_sources() {
    let root = fixture("shared-source-lifetime");
    let (release, blocked) = std::sync::mpsc::channel();
    let runtime = Runtime::start(
        move || {
            blocked.recv().unwrap();
            Ok(root)
        },
        || TimestampInput::UnixMillis(456),
    )
    .unwrap();
    let original = png();
    let thumbnail = png();
    let expected = original.as_ref().clone();
    let weak = Arc::downgrade(&original);
    let at = UNIX_EPOCH + Duration::from_millis(123);
    for id in 1..=2 {
        runtime
            .capture(id, at, "window", &original, &thumbnail)
            .unwrap();
    }
    drop(original);
    drop(thumbnail);
    assert!(weak.upgrade().is_some(), "queued captures own their source");
    release.send(()).unwrap();
    let Reply::Page(page) = reply(&runtime, Request::List { cursor: None }) else {
        panic!()
    };
    assert_eq!(page.records.len(), 2);
    assert_ne!(page.records[0].entry_id, page.records[1].entry_id);
    assert!(
        weak.upgrade().is_none(),
        "processed envelopes release shared sources"
    );
    for record in page.records {
        assert_eq!(record.captured_at, 123);
        assert_eq!(record.mode, "window");
        let Reply::Restore(entry) = reply(&runtime, Request::Restore(record.entry_id)) else {
            panic!()
        };
        assert_eq!(entry.original, expected);
        assert_eq!(entry.thumbnail, expected);
    }
    let Reply::Stats(stats) = reply(&runtime, Request::Stats) else {
        panic!()
    };
    assert_eq!(stats.entries, 2, "restores must not add entries");
}

#[test]
fn authorization_is_exact_history_only() {
    assert!(authorize("history").is_ok());
    for label in ["hub", "quick", "editor-1", "history-1", "../history", ""] {
        assert_eq!(authorize(label), Err(Fault::Forbidden));
    }
}
