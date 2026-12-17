use super::*;

#[test]
fn quick_and_editor_pin_share_original_allocations() {
    let st = QuickState::default();
    let source = entry();
    let original_ptr = source.original.as_ptr();
    let thumbnail_ptr = source.thumbnail.as_ptr();
    let id = restore_history_snapshot(&st, source, &[monitor()], (0, 0)).unwrap();
    {
        let items = st.items.lock().unwrap();
        assert_eq!(items[0].png.as_ptr(), original_ptr);
        assert_eq!(items[0].thumb.as_ptr(), thumbnail_ptr);
    }
    let snapshot = st.editor_snapshot(id).unwrap();
    assert_eq!(
        snapshot.png.as_ptr(),
        original_ptr,
        "pin copied original payload"
    );
    assert_eq!(
        snapshot.thumb.as_ptr(),
        thumbnail_ptr,
        "pin copied thumbnail payload"
    );
    st.pin_editor("editor-SYNTH", snapshot);
    st.items.lock().unwrap().clear();
    let pinned = st.editor_snapshot(id).unwrap();
    assert_eq!(pinned.png.as_ptr(), original_ptr);
    assert_eq!(pinned.thumb.as_ptr(), thumbnail_ptr);
    assert_eq!(st.editor_original("editor-SYNTH"), Some(vec![1, 2, 3, 4]));
}
#[test]
fn actor_to_quick_restore_does_not_duplicate_store_and_delete_keeps_memory_pin() {
    use crate::history_policy::TimestampInput;
    use crate::history_runtime::{Reply, Request, Runtime};
    let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let base = manifest
        .parent()
        .unwrap()
        .join("tests/out/v2-history-integration/fixtures");
    std::fs::create_dir_all(&base).unwrap();
    let parent = base.join(format!(
        "SYNTH-quick-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&parent).unwrap();
    let runtime = Runtime::start(
        move || Ok(parent.join("history-v1")),
        || TimestampInput::UnixMillis(500),
    )
    .unwrap();
    let mut bytes = Vec::new();
    {
        let mut e = png::Encoder::new(&mut bytes, 1, 1);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.write_header()
            .unwrap()
            .write_image_data(&[1, 2, 3, 255])
            .unwrap();
    }
    let bytes = Arc::new(bytes);
    runtime
        .capture(
            1,
            UNIX_EPOCH + std::time::Duration::from_millis(123),
            "area",
            &bytes,
            &bytes,
        )
        .unwrap();
    let Reply::Page(page) = runtime
        .request(Request::List { cursor: None })
        .unwrap()
        .wait()
        .unwrap()
    else {
        panic!()
    };
    let entry_id = page.records[0].entry_id.clone();
    let st = QuickState::default();
    let mut first = 0;
    for i in 0..10 {
        let Reply::Restore(entry) = runtime
            .request(Request::Restore(entry_id.clone()))
            .unwrap()
            .wait()
            .unwrap()
        else {
            panic!()
        };
        let id = restore_history_snapshot(&st, entry, &[monitor()], (0, 0)).unwrap();
        assert_eq!(st.info(id).unwrap().at, 123);
        if i == 0 {
            first = id;
            st.pin_editor("editor-SYNTH", st.editor_snapshot(id).unwrap());
        }
    }
    let Reply::Stats(stats) = runtime.request(Request::Stats).unwrap().wait().unwrap() else {
        panic!()
    };
    assert_eq!(stats.entries, 1);
    runtime
        .request(Request::Delete(entry_id))
        .unwrap()
        .wait()
        .unwrap();
    let Reply::Stats(stats) = runtime.request(Request::Stats).unwrap().wait().unwrap() else {
        panic!()
    };
    assert_eq!(stats.entries, 0);
    assert_eq!(st.image(first, true), Some(bytes.as_ref().clone()));
    assert!(st.info(first).unwrap().saved.is_none());
}
fn entry() -> crate::history_store::Entry {
    crate::history_store::Entry {
        record: crate::history_store::Record {
            version: 1,
            store_id: "a".repeat(32),
            entry_id: "b".repeat(32),
            captured_at: 123,
            mode: "area".into(),
            width: 1,
            height: 1,
            thumbnail_width: 1,
            thumbnail_height: 1,
            original_bytes: 4,
            thumbnail_bytes: 2,
        },
        original: vec![1, 2, 3, 4],
        thumbnail: vec![5, 6],
    }
}
fn monitor() -> Monitor {
    Monitor {
        index: 0,
        name: "SYNTH".into(),
        primary: true,
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        scale: 1.0,
    }
}
#[test]
fn history_restoration_preserves_date_has_no_fake_project_and_keeps_editor_pin() {
    let st = QuickState::default();
    let id = restore_history_snapshot(&st, entry(), &[monitor()], (0, 0)).unwrap();
    let info = st.info(id).unwrap();
    assert_eq!(info.at, 123);
    assert_eq!(info.saved, None);
    assert!(!info.copied);
    st.pin_editor("editor-SYNTH", st.editor_snapshot(id).unwrap());
    for _ in 0..10 {
        restore_history_snapshot(&st, entry(), &[monitor()], (0, 0)).unwrap();
    }
    assert_eq!(st.image(id, true), Some(vec![1, 2, 3, 4]));
    assert_eq!(st.info(id).unwrap().at, 123);
    st.forget_editor("editor-SYNTH");
    assert!(st.image(id, true).is_none());
}
#[test]
fn history_restore_without_monitor_does_not_mutate_quick() {
    let st = QuickState::default();
    assert!(restore_history_snapshot(&st, entry(), &[], (0, 0)).is_err());
    assert!(st.items.lock().unwrap().is_empty());
}
