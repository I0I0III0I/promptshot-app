//! Opt-in test directory override, prepared before any Tauri builder exists.
//!
//! `Root` redirects all Tauri app directories (including cache/log), not only
//! WebView storage. Expected main UDF: trace/webview-data; editor UDF remains
//! main/EditorWebView through the unchanged editor helper. This is a context
//! plan, not evidence of the Runtime's effective UDF or protection from its
//! environment/policy overrides. The harness must own a stable private trace;
//! component checks are not a sandbox against concurrent hostile path swaps.
use std::{ffi::OsString, path::PathBuf};

fn check_directory(path: &std::path::Path) -> Result<(), String> {
    let metadata = std::fs::symlink_metadata(path)
        .map_err(|e| format!("PROMPTSHOT_TEST_OUT: trace component: {e}"))?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("PROMPTSHOT_TEST_OUT: reparse point refused".into());
        }
    }
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err("PROMPTSHOT_TEST_OUT: real directory required".into());
    }
    Ok(())
}

fn validate(trace: OsString) -> Result<PathBuf, String> {
    let text = trace
        .to_str()
        .ok_or("PROMPTSHOT_TEST_OUT: non-Unicode path")?;
    // Accept canonical Windows drive paths too, but not device/UNC namespaces.
    let text = text.strip_prefix(r"\\?\").unwrap_or(text);
    let trace = PathBuf::from(text);
    if text.is_empty() || !trace.is_absolute() {
        return Err("PROMPTSHOT_TEST_OUT: absolute nonempty path required".into());
    }
    if text
        .split(['/', '\\'])
        .any(|part| part == "." || part == "..")
    {
        return Err("PROMPTSHOT_TEST_OUT: dot traversal refused".into());
    }
    let source = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .ok_or("missing build source anchor")?;
    let anchor = source.join("app/tests/out");
    let relative = trace
        .strip_prefix(&anchor)
        .map_err(|_| "PROMPTSHOT_TEST_OUT: must be beneath source app/tests/out")?;
    if relative.as_os_str().is_empty() {
        return Err("PROMPTSHOT_TEST_OUT: a private trace subdirectory is required".into());
    }
    // Check each existing component from the trusted build-source anchor; never
    // resolve an unvalidated outside path or create the harness's trace folder.
    let mut checked = source.to_path_buf();
    check_directory(&checked)?;
    for component in trace.strip_prefix(source).unwrap().components() {
        let std::path::Component::Normal(name) = component else {
            return Err("PROMPTSHOT_TEST_OUT: invalid component".into());
        };
        let name_text = name.to_str().ok_or("non-Unicode component")?;
        if name_text.ends_with(['.', ' ']) || name_text.contains([':', '*', '?', '\0']) {
            return Err("PROMPTSHOT_TEST_OUT: ambiguous Windows component".into());
        }
        checked.push(name);
        check_directory(&checked)?;
    }
    trace.canonicalize().map_err(|e| format!("trace path: {e}"))
}

pub(crate) fn prepare<R: tauri::Runtime>(
    context: &mut tauri::Context<R>,
    test_out: Option<OsString>,
) -> Result<(), String> {
    if let Some(trace) = test_out {
        let trace = validate(trace)?;
        crate::test_diagnostic::reserve(&trace).map_err(|e| format!("reserve diagnostic: {e}"))?;
        let main = trace.join("webview-data");
        // Atomic reservation: an existing folder/file/link is never reused.
        std::fs::create_dir(&main).map_err(|e| format!("reserve new webview-data: {e}"))?;
        context.config_mut().app.app_directories_override =
            Some(tauri::utils::config::AppDirectoriesOverride::Root(main));
    }
    Ok(())
}

/// Prepare a fresh history container from the *same* validated test plan.
/// The returned store leaf does not exist yet: Store must create/attest it.
/// No guard means no filesystem access and no production override.
/// This is not wired into history_adapter::initialize until its review completes.
pub(crate) fn reserve_history<R: tauri::Runtime>(
    context: &tauri::Context<R>,
    test_out: Option<OsString>,
) -> Result<Option<PathBuf>, String> {
    let Some(trace) = test_out else {
        return Ok(None);
    };
    let trace = validate(trace)?;
    let expected = trace.join("webview-data");
    match &context.config().app.app_directories_override {
        Some(tauri::utils::config::AppDirectoriesOverride::Root(root)) if root == &expected => {}
        _ => return Err("history test root: missing/mismatched validated profile custody".into()),
    }
    check_directory(&expected)?;
    let container = trace.join("history-data");
    // Exclusive reservation, no reuse, traversal, fallback or shared real store.
    std::fs::create_dir(&container).map_err(|e| format!("reserve new history-data: {e}"))?;
    check_directory(&container)?;
    Ok(Some(container.join("history-v1")))
}

/// Actor-only publication; guard absence returns before validation or IO.
pub(crate) fn publish_history_root(store: &crate::history_store::Store) -> std::io::Result<()> {
    let Some(trace) = crate::qa::var_os("PROMPTSHOT_TEST_OUT") else { return Ok(()); };
    let trace = validate(trace).map_err(std::io::Error::other)?;
    crate::history_witness::publish(store, Some(&trace))
}

fn witness_group(label: &str) -> Result<&'static str, &'static str> {
    if matches!(label, "hub" | "quick" | "settings" | "history") {
        return Ok("main");
    }
    for (prefix, group) in [("overlay-", "main"), ("editor-", "editor")] {
        if let Some(suffix) = label.strip_prefix(prefix) {
            if !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_digit()) {
                return Ok(group);
            }
        }
    }
    Err("UNKNOWN_LABEL")
}

fn witness_path(observed: &str, expected: &str) -> Result<(), &'static str> {
    fn normalized(s: &str) -> Option<String> {
        let s = s.strip_prefix(r"\\?\").unwrap_or(s).replace('/', "\\");
        let b = s.as_bytes();
        if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1] != b':' || b[2] != b'\\' {
            return None;
        }
        if s[3..].split('\\').any(|p| {
            p.is_empty()
                || p == "."
                || p == ".."
                || p.ends_with(['.', ' '])
                || p.contains([':', '*', '?', '\0'])
        }) {
            return None;
        }
        Some(s.to_ascii_lowercase())
    }
    match (normalized(observed), normalized(expected)) {
        (Some(a), Some(b)) if a == b => Ok(()),
        _ => Err("OUTSIDE_PRIVATE_RUN"),
    }
}

fn strict_witness_text(units: &[u16]) -> Result<String, &'static str> {
    if units.is_empty() {
        return Err("EMPTY_STRING");
    }
    String::from_utf16(units).map_err(|_| "INVALID_UTF16")
}

fn publish_witness(
    trace: &std::path::Path,
    sequence: u64,
    value: &serde_json::Value,
) -> Result<(), String> {
    use std::io::Write;
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    // Store pins trace ancestors without delete sharing. Publish inside a fresh
    // child, not directly in that pinned directory (Win32 sharing violation).
    let publication = trace.join(format!("udf-{sequence}"));
    std::fs::create_dir(&publication).map_err(|e| e.to_string())?;
    let temporary = publication.join("witness.tmp");
    let destination = publication.join("witness.json");
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)
        .map_err(|e| e.to_string())?;
    file.write_all(&bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    // A hard link publishes completed bytes atomically without replacing any
    // existing incarnation, unlike rename-overwrite on some platforms.
    std::fs::hard_link(&temporary, &destination).map_err(|e| e.to_string())?;
    std::fs::remove_file(temporary).map_err(|e| e.to_string())?;
    if std::fs::read(destination).map_err(|e| e.to_string())? != bytes {
        return Err("READBACK_MISMATCH".into());
    }
    Ok(())
}

#[cfg(windows)]
fn collect_native(
    native: tauri::webview::PlatformWebview,
    expected: &str,
    phase: &crate::editor::phase::Trace,
) -> Result<serde_json::Value, serde_json::Value> {
    use webview2_com::{
        CoTaskMemPWSTR, Microsoft::Web::WebView2::Win32::ICoreWebView2Environment7,
    };
    use windows_core::{Interface, PWSTR};
    fn com_error(stage: &str, e: windows_core::Error) -> serde_json::Value {
        serde_json::json!({"stage":stage,"ok":false,"hresult":e.code().0})
    }
    fn text(
        stage: &str,
        getter: impl FnOnce(*mut PWSTR) -> windows_core::Result<()>,
    ) -> Result<String, serde_json::Value> {
        let mut raw = PWSTR::null();
        let result = getter(&mut raw);
        let _owned = CoTaskMemPWSTR::from(raw);
        result.map_err(|e| com_error(stage, e))?;
        if raw.is_null() {
            return Err(serde_json::json!({"stage":stage,"ok":false,"error":"NULL_STRING"}));
        }
        // COM allocation remains owned until after the strict owned copy.
        unsafe { strict_witness_text(raw.as_wide()) }
            .map_err(|e| serde_json::json!({"stage":stage,"ok":false,"error":e}))
    }
    unsafe {
        // This is a real getter inside the platform callback, NOT the runtime
        // CreateCoreWebView2Controller completion callback (not exposed here).
        let core = phase.boundary("profile.controller_get_entered", "profile.controller_get_returned", "profile.controller_get_error", ||
            native.controller().CoreWebView2().map_err(|e| com_error("CoreWebView2", e)))?;
        let environment = native.environment();
        let environment7 = phase.boundary("profile.environment7_entered", "profile.environment7_returned", "profile.environment7_error", ||
            environment.cast::<ICoreWebView2Environment7>().map_err(|e| com_error("QueryInterface.Environment7", e)))?;
        let udf = phase.boundary("profile.udf_entered", "profile.udf_returned", "profile.udf_error", || text("UserDataFolder", |out| environment7.UserDataFolder(out)))?;
        phase.boundary("profile.validation_entered", "profile.validation_returned", "profile.validation_error", || witness_path(&udf, expected)
            .map_err(|e| serde_json::json!({"stage":"validation","ok":false,"error":e})))?;
        let version = phase.boundary("profile.version_entered", "profile.version_returned", "profile.version_error", || text("BrowserVersionString", |out| {
            environment.BrowserVersionString(out)
        }))?;
        let mut pid = 0;
        phase.boundary("profile.browser_pid_entered", "profile.browser_pid_returned", "profile.browser_pid_error", || core.BrowserProcessId(&mut pid)
            .map_err(|e| com_error("BrowserProcessId", e)))?;
        if pid == 0 {
            return Err(
                serde_json::json!({"stage":"BrowserProcessId","ok":false,"error":"ZERO_PID"}),
            );
        }
        Ok(
            serde_json::json!({"observed_udf":udf,"browser_version_string":version,"browser_process_id":pid,
            "steps":{"dispatch":true,"CoreWebView2":true,"QueryInterface.Environment7":true,"UserDataFolder":true,"validation":true,"BrowserVersionString":true,"BrowserProcessId":true}}),
        )
    }
}

pub(crate) fn install_witness(
    builder: tauri::Builder<tauri::Wry>,
    context: &tauri::Context<tauri::Wry>,
) -> tauri::Builder<tauri::Wry> {
    // Destination comes only from the already validated pre-Builder plan.
    if crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_none() {
        return builder;
    }
    let Some(tauri::utils::config::AppDirectoriesOverride::Root(main)) =
        &context.config().app.app_directories_override
    else {
        panic!("missing validated test plan");
    };
    let main = main.clone();
    let trace = main.parent().expect("validated trace").to_path_buf();
    let sequence = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(1));
    builder.plugin(tauri::plugin::Builder::<tauri::Wry>::new("test-udf-witness")
        .on_webview_ready(move |view| {
            let id = sequence.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let label = view.label().to_owned();
            let phase = crate::editor::phase::Trace::for_creation(&label);
            phase.phase("profile.on_webview_ready", None);
            let group = witness_group(&label);
            let expected = if group == Ok("editor") { main.join("EditorWebView") } else { main.clone() };
            let trace_callback = trace.clone();
            let base = serde_json::json!({"schema":1,"run_id":trace.to_string_lossy(),"app_pid":std::process::id(),"label":label,"group":group.unwrap_or("unknown"),"incarnation":id,"expected_udf":expected,"utc_ms":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis()});
            let dispatch_base = base.clone();
            let callback_phase = phase.clone();
            phase.phase("profile.dispatch_entered", None);
            let result = view.with_webview(move |native| {
                let phase = callback_phase;
                phase.phase("profile.callback_entered", None);
                phase.phase("profile.attestation_entered", None);
                #[cfg(windows)]
                let observation = match group {
                    Ok(_) => collect_native(native, expected.to_str().expect("validated Unicode plan"), &phase),
                    Err(e) => Err(serde_json::json!({"stage":"classification","ok":false,"error":e})),
                };
                #[cfg(not(windows))]
                let observation: Result<serde_json::Value, serde_json::Value> = Err(serde_json::json!({"error":"UNSUPPORTED_PLATFORM"}));
                phase.phase("profile.attestation_returned", Some(observation.is_ok()));
                if observation.is_err() { phase.error("profile.attestation_error", "effective profile attestation failed; inspect witness"); }
                let mut value = base;
                value["ok"] = serde_json::json!(observation.is_ok());
                match observation { Ok(data) => value["observation"] = data, Err(error) => value["error"] = error };
                queue_witness(trace_callback, id, value, phase.clone());
                phase.phase("profile.callback_returned", Some(true));
            });
            phase.phase("profile.dispatch_returned", Some(result.is_ok()));
            if let Err(e) = result {
                let mut value = dispatch_base;
                value["ok"] = serde_json::json!(false);
                value["error"] = serde_json::json!({"stage":"dispatch","error":e.to_string()});
                phase.error("profile.dispatch_error", &e.to_string());
                queue_witness(trace.clone(), id, value, phase.clone());
            }
        }).build())
}

fn queue_witness(trace: PathBuf, id: u64, value: serde_json::Value, phase: crate::editor::phase::Trace) {
    phase.phase("profile.publication_queued", None);
    let writer_phase = phase.clone();
    if let Err(e) = std::thread::Builder::new()
        .name("test-udf-writer".into())
        .spawn(move || {
            let outcome = writer_phase.boundary("profile.publication_begin", "profile.publication_done", "profile.publication_error", || publish_witness(&trace, id, &value));
            if let Err(e) = outcome {
                eprintln!("UDF_WITNESS_PUBLICATION_FAILED {id}: {e}");
            }
        })
    {
        phase.error("profile.publication_dispatch_error", &e.to_string());
        eprintln!("UDF_WITNESS_DISPATCH_FAILED {id}: {e}");
    }
    // Missing/partial publications and stderr errors are mandatory harness failures.
}

#[cfg(test)]
mod witness_tests {
    use super::*;
    #[test]
    fn witness_publication_is_immutable_and_failure_is_not_success() {
        let dir = tempfile::tempdir().unwrap();
        let value = serde_json::json!({"ok":true});
        publish_witness(dir.path(), 1, &value).unwrap();
        assert!(publish_witness(dir.path(), 1, &value).is_err());
        assert!(publish_witness(&dir.path().join("missing"), 2, &value).is_err());
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(
                &std::fs::read(dir.path().join("udf-1/witness.json")).unwrap()
            )
            .unwrap(),
            value
        );
        assert!(strict_witness_text(&[0xD800]).is_err());
        assert!(strict_witness_text(&[]).is_err());
        assert_eq!(strict_witness_text(&[65]).unwrap(), "A");
    }
    #[test]
    fn native_hook_is_guarded_and_installed_before_run() {
        let source = include_str!("lib.rs");
        assert!(source.contains("test_webview_profile::install_witness(builder, &context)"));
        assert!(
            source
                .find("test_webview_profile::install_witness")
                .unwrap()
                < source.find(".run(context)").unwrap()
        );
    }
    #[test]
    fn witness_rejects_unknown_labels_and_nonexact_paths() {
        assert_eq!(witness_group("history"), Ok("main"));
        assert_eq!(witness_group("hub"), Ok("main"));
        assert_eq!(witness_group("editor-12"), Ok("editor"));
        for label in ["alien", "editor-", "overlay-x", "editor-../x"] {
            assert!(witness_group(label).is_err());
        }
        let expected = r"C:\private\webview-data";
        assert!(witness_path(r"\\?\C:\private\webview-data", expected).is_ok());
        for observed in [
            r"C:\private\webview-data-foreign",
            r"C:\private\webview-data\..",
            "",
            "relative",
        ] {
            assert!(witness_path(observed, expected).is_err());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::utils::config::AppDirectoriesOverride;

    fn fixture() -> tempfile::TempDir {
        let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("tests/out/network-research/profile-seam");
        std::fs::create_dir_all(&base).unwrap();
        tempfile::Builder::new()
            .prefix("synth-")
            .tempdir_in(base)
            .unwrap()
    }

    #[test]
    fn entrypoint_prepares_context_before_builder_and_runs_that_context() {
        // Static wiring regression check; deliberately does not launch a GUI.
        let source = include_str!("lib.rs");
        let run = &source[source.find("pub fn run()").unwrap()..];
        let prepare = run
            .find("test_webview_profile::prepare(")
            .expect("missing preparation");
        let builder = run.find("tauri::Builder::default()").unwrap();
        assert!(prepare < builder);
        assert!(run[..builder].contains("crate::qa::var_os(\"PROMPTSHOT_TEST_OUT\")"));
        assert!(run[..builder].contains(".expect("));
        assert!(run.contains(".run(context)"));
    }

    #[test]
    #[cfg(windows)]
    fn refuses_junction_trace_and_junction_ancestor() {
        let private = fixture();
        let target = private.path().join("target");
        std::fs::create_dir(&target).unwrap();
        std::fs::create_dir(target.join("nested")).unwrap();
        let link = private.path().join("junction");
        let output = std::process::Command::new("cmd.exe")
            .args(["/D", "/C", "mklink", "/J"])
            .arg(link.to_str().unwrap().replace('/', "\\"))
            .arg(target.to_str().unwrap().replace('/', "\\"))
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "private junction setup failed: {output:?}"
        );
        let direct = validate(link.clone().into_os_string());
        let ancestor = validate(link.join("nested").into_os_string());
        // Unlink only the owned SYNTH junction before TempDir cleanup.
        std::fs::remove_dir(&link).unwrap();
        assert!(direct.is_err(), "junction trace accepted: {direct:?}");
        assert!(
            ancestor.is_err(),
            "junction ancestor accepted: {ancestor:?}"
        );
        assert!(!target.join("webview-data").exists());
    }

    #[test]
    fn absence_leaves_entire_context_configuration_unchanged() {
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        context.config_mut().app.app_directories_override = Some(AppDirectoriesOverride::Root(
            PathBuf::from("synthetic-existing-override"),
        ));
        let before = serde_json::to_value(context.config()).unwrap();
        prepare(&mut context, None).unwrap();
        assert_eq!(before, serde_json::to_value(context.config()).unwrap());
    }

    #[test]
    fn existing_destination_is_refused_without_reading_its_contents() {
        let trace = fixture();
        let mut first: tauri::Context<tauri::Wry> = tauri::generate_context!();
        prepare(&mut first, Some(trace.path().as_os_str().to_owned())).unwrap();
        let mut second: tauri::Context<tauri::Wry> = tauri::generate_context!();
        assert!(prepare(&mut second, Some(trace.path().as_os_str().to_owned())).is_err());
        assert!(second.config().app.app_directories_override.is_none());
    }

    #[test]
    fn rejects_malformed_unreserved_or_outside_trace() {
        let private = fixture();
        let mut cases: Vec<OsString> = vec![
            "".into(),
            "relative/trace".into(),
            "C:relative".into(),
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).into_os_string(),
            private.path().join("missing").into_os_string(),
            private.path().join(".").into_os_string(),
            private.path().join("trailing.").into_os_string(),
            private.path().join("stream:ads").into_os_string(),
        ];
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStringExt;
            cases.push(OsString::from_wide(&[0xD800]));
        }
        let accepted: Vec<_> = cases
            .into_iter()
            .filter(|p| validate(p.clone()).is_ok())
            .collect();
        assert!(accepted.is_empty(), "invalid paths accepted: {accepted:?}");
    }

    #[test]
    fn rejects_parent_traversal_without_context_mutation() {
        let trace = fixture();
        let path = trace
            .path()
            .join("..")
            .join(trace.path().file_name().unwrap());
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        assert!(prepare(&mut context, Some(path.into_os_string())).is_err());
        assert!(context.config().app.app_directories_override.is_none());
        assert!(!trace.path().join("webview-data").exists());
    }

    #[test]
    fn context_has_private_distinct_paths_before_builder() {
        let trace = fixture();
        let trace = trace.path().canonicalize().unwrap();
        let main = trace.join("webview-data");
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        prepare(&mut context, Some(trace.into_os_string())).unwrap();
        match &context.config().app.app_directories_override {
            Some(AppDirectoriesOverride::Root(root)) => assert_eq!(root, &main),
            other => panic!("expected private root before Builder, got {other:?}"),
        }
        assert!(main.is_dir());
        let editor = main.join("EditorWebView");
        assert_ne!(main, editor);
        assert_eq!(editor.parent(), Some(main.as_path()));
        assert!(
            !editor.exists(),
            "editor creates its own distinct directory later"
        );
    }
}
