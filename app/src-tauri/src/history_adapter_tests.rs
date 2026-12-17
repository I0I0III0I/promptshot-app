use super::*;

#[test]
fn synthetic_actor_persists_only_under_guard_reserved_history_leaf() {
    let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("tests/out/v2-history-private-seam/guard-fixtures");
    std::fs::create_dir_all(&base).unwrap();
    let trace = tempfile::Builder::new()
        .prefix("SYNTH-")
        .tempdir_in(base)
        .unwrap();
    let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
    let guard = Some(trace.path().as_os_str().to_owned());
    crate::test_webview_profile::prepare(&mut context, guard.clone()).unwrap();
    let root = crate::test_webview_profile::reserve_history(&context, guard)
        .unwrap()
        .unwrap();
    assert!(!root.exists());
    let actor_root = private_store_root(root.clone());
    let runtime = Runtime::start(
        move || Ok(actor_root),
        || crate::history_policy::TimestampInput::UnixMillis(1234),
    )
    .unwrap();
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, 1, 1);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder
            .write_header()
            .unwrap()
            .write_image_data(&[12, 34, 56, 255])
            .unwrap();
    }
    let bytes = Arc::new(bytes);
    runtime
        .capture(
            1,
            std::time::UNIX_EPOCH + std::time::Duration::from_millis(123),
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
        panic!("page expected");
    };
    assert_eq!(page.records.len(), 1);
    let Reply::Restore(restored) = runtime
        .request(Request::Restore(page.records[0].entry_id.clone()))
        .unwrap()
        .wait()
        .unwrap()
    else {
        panic!("restore expected");
    };
    assert_eq!(restored.original, *bytes);
    assert!(root.is_dir());
    let trace_path = trace.path().canonicalize().unwrap();
    let mut children: Vec<_> = std::fs::read_dir(&trace_path)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    children.sort();
    // `prepare` réserve aussi le dossier « diagnostic » (session.witness) dès qu'un garde de
    // test est fourni : c'est le répertoire de diagnostic QA attendu, jamais créé hors garde
    // (qa::var_os renvoie None dans un build sans QA, et prepare ne touche alors à rien).
    assert_eq!(children, ["diagnostic", "history-data", "webview-data"]);
    let diagnostic: Vec<_> = std::fs::read_dir(trace_path.join("diagnostic"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(diagnostic, ["session.witness"]);
    assert_eq!(
        std::fs::read_dir(root.parent().unwrap()).unwrap().count(),
        1
    );
    fn inspect(path: &std::path::Path, root: &std::path::Path) -> usize {
        let mut count = 0;
        for entry in std::fs::read_dir(path).unwrap() {
            let entry = entry.unwrap();
            let path = entry.path();
            assert!(path.starts_with(root));
            assert!(!entry.file_type().unwrap().is_symlink());
            if path.is_dir() {
                count += inspect(&path, root);
            } else {
                count += 1;
            }
        }
        count
    }
    assert!(inspect(&root, &root) > 0);
    // Runtime owns an actor thread: preserve this SYNTH store rather than racing
    // TempDir deletion against its final shutdown/handles.
    let _preserved = trace.keep();
}
#[test]
fn command_and_restore_admission_are_bounded_and_release_on_drop() {
    let admission = Admission::new(4);
    let permits: Vec<_> = (0..4).map(|_| admission.enter().unwrap()).collect();
    assert!(matches!(admission.enter(), Err(Fault::Busy)));
    drop(permits);
    assert!(admission.enter().is_ok());
    let restore = Admission::new(1);
    let permit = restore.enter().unwrap();
    assert!(matches!(restore.enter(), Err(Fault::Busy)));
    drop(permit);
    assert!(restore.enter().is_ok());
}
#[test]
fn startup_spawn_failure_is_an_explicit_native_status() {
    let state = HistoryState(Err(Fault::WorkerSpawn));
    assert_eq!(
        state.status().initialization_error,
        Some(Fault::WorkerSpawn)
    );
    assert!(!state.status().ready);
}

#[test]
fn history_copy_rejects_non_png_without_touching_the_clipboard() {
    assert_eq!(copy_png(b"not a png"), Err(Fault::InvalidData));
}

#[test]
fn new_history_faults_have_stable_ui_codes() {
    for (fault, code) in [
        (Fault::ClipboardUnavailable, "clipboard_unavailable"),
        (Fault::EditorUnavailable, "editor_unavailable"),
        (Fault::DragUnavailable, "drag_unavailable"),
    ] {
        assert_eq!(serde_json::to_value(fault).unwrap(), serde_json::json!(code));
    }
}
