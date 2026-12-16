//! Exact-label history singleton. UI creation stays on the tray/main-thread path.
use tauri::{AppHandle, Manager, WebviewWindow};

const LABEL: &str = "history";
const URL: &str = "index.html?w=history";
// Reference prototype_template.html:1017: 1344 × 828. Below 900 px the UI
// compacts (180 px sidebar, icon-only selection bar, smaller cards), so the
// minimum keeps two card columns and the whole confirmation bar visible.
const INITIAL: (f64, f64) = (1344.0, 828.0);
const MINIMUM: (f64, f64) = (800.0, 560.0);

trait WindowHost {
    fn exists(&self) -> bool;
    fn create(&mut self) -> Result<(), String>;
    fn unminimize(&mut self) -> Result<(), String>;
    fn show(&mut self) -> Result<(), String>;
    fn focus(&mut self) -> Result<(), String>;
}
fn open(host: &mut impl WindowHost) -> Result<(), String> {
    if !host.exists() {
        host.create()?;
    }
    host.unminimize()?;
    host.show()?;
    host.focus()
}
struct NativeHost<'a> {
    app: &'a AppHandle,
    window: Option<WebviewWindow>,
}
impl NativeHost<'_> {
    fn window(&self) -> Result<&WebviewWindow, String> {
        self.window
            .as_ref()
            .ok_or_else(|| "Fenêtre Historique absente".into())
    }
}
impl WindowHost for NativeHost<'_> {
    fn exists(&self) -> bool {
        self.window.is_some()
    }
    fn create(&mut self) -> Result<(), String> {
        self.window = Some(
            tauri::WebviewWindowBuilder::new(self.app, LABEL, tauri::WebviewUrl::App(URL.into()))
                .title("PromptShot — Historique")
                .inner_size(INITIAL.0, INITIAL.1)
                .min_inner_size(MINIMUM.0, MINIMUM.1)
                .decorations(false)
                .transparent(true)
                .shadow(true)
                .visible(false)
                .additional_browser_args(crate::WEBVIEW_ARGS)
                .build()
                .map_err(|e| e.to_string())?,
        );
        Ok(())
    }
    fn unminimize(&mut self) -> Result<(), String> {
        self.window()?.unminimize().map_err(|e| e.to_string())
    }
    fn show(&mut self) -> Result<(), String> {
        self.window()?.show().map_err(|e| e.to_string())
    }
    fn focus(&mut self) -> Result<(), String> {
        self.window()?.set_focus().map_err(|e| e.to_string())
    }
}
/// Only called by the serialized Tauri tray event loop (no worker/IPC caller).
/// Normal close destroys the window; it is not intercepted or hidden.
pub fn show(app: &AppHandle) -> Result<(), String> {
    open(&mut NativeHost {
        app,
        window: app.get_webview_window(LABEL),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)]
    struct Host {
        exists: bool,
        calls: Vec<&'static str>,
        fail: Option<&'static str>,
    }
    impl WindowHost for Host {
        fn exists(&self) -> bool {
            self.exists
        }
        fn create(&mut self) -> Result<(), String> {
            self.calls.push("create");
            if self.fail == Some("create") {
                return Err("create".into());
            }
            self.exists = true;
            Ok(())
        }
        fn unminimize(&mut self) -> Result<(), String> {
            self.calls.push("unminimize");
            if self.fail == Some("unminimize") {
                Err("unminimize".into())
            } else {
                Ok(())
            }
        }
        fn show(&mut self) -> Result<(), String> {
            self.calls.push("show");
            if self.fail == Some("show") {
                Err("show".into())
            } else {
                Ok(())
            }
        }
        fn focus(&mut self) -> Result<(), String> {
            self.calls.push("focus");
            if self.fail == Some("focus") {
                Err("focus".into())
            } else {
                Ok(())
            }
        }
    }
    #[test]
    fn exact_label_route_and_history_commands_remain_wired() {
        assert_eq!(LABEL, "history");
        assert_eq!(URL, "index.html?w=history");
        assert!(crate::history_runtime::authorize(LABEL).is_ok());
        for other in ["history-1", "history-extra", "settings"] {
            assert!(crate::history_runtime::authorize(other).is_err());
        }
        let entry = include_str!("lib.rs");
        for command in [
            "history_list_page",
            "history_read",
            "history_restore",
            "history_delete",
            "history_stats",
            "history_status",
            "history_annotate",
            "history_copy",
            "history_drag",
            "history_pin",
        ] {
            assert!(entry.contains(&format!("history_adapter::{command},")));
        }
        let tray = include_str!("tray.rs");
        assert!(tray.contains("crate::history_window::show(app)"));
        assert!(MINIMUM.0 >= 800.0 && MINIMUM.1 >= 560.0);
    }
    #[test]
    fn private_history_requires_guard_validated_profile_and_fresh_reservation() {
        use tauri::utils::config::AppDirectoriesOverride;
        let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("tests/out/v2-history-window/seam");
        std::fs::create_dir_all(&base).unwrap();
        let trace = tempfile::tempdir_in(base).unwrap();
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        assert_eq!(
            crate::test_webview_profile::reserve_history(&context, None).unwrap(),
            None
        );
        let guard = Some(trace.path().as_os_str().to_owned());
        assert!(crate::test_webview_profile::reserve_history(&context, guard.clone()).is_err());
        assert!(!trace.path().join("history-data").exists());
        crate::test_webview_profile::prepare(&mut context, guard.clone()).unwrap();
        let root = crate::test_webview_profile::reserve_history(&context, guard.clone())
            .unwrap()
            .unwrap();
        assert_eq!(
            root,
            trace
                .path()
                .canonicalize()
                .unwrap()
                .join("history-data/history-v1")
        );
        assert!(!root.exists());
        assert!(root.parent().unwrap().is_dir());
        assert!(crate::test_webview_profile::reserve_history(&context, guard).is_err());
        let other = tempfile::tempdir_in(trace.path().parent().unwrap()).unwrap();
        assert!(crate::test_webview_profile::reserve_history(
            &context,
            Some(other.path().as_os_str().to_owned())
        )
        .is_err());
        context.config_mut().app.app_directories_override =
            Some(AppDirectoriesOverride::Root(trace.path().join("foreign")));
        assert!(crate::test_webview_profile::reserve_history(
            &context,
            Some(trace.path().as_os_str().to_owned())
        )
        .is_err());
        assert!(
            crate::test_webview_profile::reserve_history(&context, Some("relative".into()))
                .is_err()
        );
    }
    #[test]
    fn creates_once_then_restores_and_focuses_existing_singleton() {
        let mut host = Host::default();
        open(&mut host).unwrap();
        open(&mut host).unwrap();
        assert_eq!(
            host.calls,
            [
                "create",
                "unminimize",
                "show",
                "focus",
                "unminimize",
                "show",
                "focus"
            ]
        );
        host.exists = false; // ordinary native close destroys it; next click recreates.
        host.calls.clear();
        open(&mut host).unwrap();
        assert_eq!(host.calls, ["create", "unminimize", "show", "focus"]);
    }
    #[test]
    fn failures_propagate_without_later_activation_or_duplicate_creation() {
        for failure in ["create", "unminimize", "show", "focus"] {
            let mut host = Host {
                fail: Some(failure),
                ..Default::default()
            };
            assert_eq!(open(&mut host), Err(failure.into()));
            assert_eq!(host.calls.last(), Some(&failure));
            host.fail = None;
            host.calls.clear();
            open(&mut host).unwrap();
            assert_eq!(
                host.calls.iter().filter(|&&c| c == "create").count(),
                usize::from(failure == "create")
            );
        }
    }
}
