//! PromptShot : socle de l'application (zone de notification, raccourci global, navigation).
mod project;
mod export;
mod palette;
mod capture;
mod editor;
mod quick;
mod frozen;
mod screen;
mod settings;
mod tray;
mod test_fixture;

use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Arguments WebView2 communs (identiques à « additionalBrowserArgs » dans tauri.conf.json).
/// Valeurs par défaut de Tauri + `--in-process-gpu` : le rendu GPU reste actif mais sans processus GPU
/// séparé (~100 Mo de moins au repos ; cahier des charges §4 : < 150 Mo).
pub const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --in-process-gpu";

/// Événement de navigation envoyé au reducer appFlow porté par la fenêtre « hub ».
pub fn flow(app: &AppHandle, event: serde_json::Value) {
    let _ = app.emit_to("hub", "flow", event);
}

/// Raccourci par défaut (cahier des charges §4) : Ctrl+Maj+S. En V1, il lance la capture de zone ;
/// il ouvrira le mode All-In-One en V2.
pub fn default_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyS)
}

pub fn run() {
    tauri::Builder::default()
        .manage(capture::CaptureState::default())
        .manage(quick::QuickState::default())
        .manage(editor::EditorState::default())
        .manage(project::ProjectState::default())
        .manage(export::ExportState::default())
        // Vignettes de la pile d'accès rapide : http://quick.localhost/<id>
        .register_uri_scheme_protocol("quick", |ctx, req| {
            let started=std::time::Instant::now();
            let png=quick::thumb(ctx.app_handle(), req.uri().path());
            if std::env::var("PROMPTSHOT_TEST_OUT").is_ok() && req.uri().path().ends_with("/full") {
                if let Some(id)=req.uri().path().trim_start_matches('/').split('/').next().and_then(|s|s.parse::<u64>().ok()) {
                    capture::test_hook_pub(&format!("image_{id}.json"),&serde_json::json!({
                        "capture_id":id,"handler_ms":started.elapsed().as_secs_f64()*1000.0,
                        "encoded_bytes":png.as_ref().map(|p|p.len()),"found":png.is_some()
                    }));
                }
            }
            match png {
                // CORS : l'éditeur dessine l'image dans un canevas qu'il doit pouvoir relire (export).
                Some(png) => tauri::http::Response::builder().header("Content-Type", "image/png")
                    .header("Access-Control-Allow-Origin", "*").body(png).unwrap(),
                None => tauri::http::Response::builder().status(404).body(Vec::new()).unwrap(),
            }
        })
        // 2e lancement : « promptshot.exe --capture <area|window|screen|timer> » déclenche ce mode
        // (sert aux bancs de test) ; sans argument, capture de zone.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if project::handle_launch(app, &args, std::path::Path::new(&_cwd)) { return; }
            if test_fixture::inject_if_requested(app,&args) { return; }
            // « --restore » ramène la dernière capture fermée (comme le menu de notification).
            if args.iter().any(|a| a == "--restore") { quick::restore(app); return; }
            // « --annotate » : éditeur sur la dernière capture de la pile (bancs de test).
            if args.iter().any(|a| a == "--annotate") { quick::annotate_last(app); return; }
            let mode = args.iter().position(|a| a == "--capture")
                .and_then(|i| args.get(i + 1)).and_then(|m| capture::Mode::parse(m)).unwrap_or(capture::Mode::Area);
            capture::trigger(app, mode, 0);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, sc, ev| {
                    if ev.state() == ShortcutState::Pressed && *sc == default_shortcut() {
                        capture::trigger(app, capture::Mode::Area, 0);
                    }
                })
                .build(),
        )
        .on_window_event(|w, ev| {
            if matches!(ev, tauri::WindowEvent::Destroyed) && w.label().starts_with("editor-") {
                palette::cancel_owner(w.label());
                editor::forget(tauri::Manager::app_handle(w), w.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            export::editor_export,
            project::project_open,
            project::project_save,
            project::project_accept,
            project::project_reject,
            project::project_original,
            project::project_confirm_close,
            palette::pick_screen_color,
            palette::cancel_screen_color,
            settings::get_settings,
            settings::set_settings,
            settings::set_favorite_color,
            capture::overlay_monitor,
            capture::overlay_painted,
            capture::finish_area,
            capture::finish_window,
            capture::timer_fire,
            capture::magnifier,
            capture::cancel_capture,
            quick::quick_list,
            quick::quick_copy,
            quick::quick_save,
            quick::quick_close,
            quick::quick_restore,
            quick::quick_drag,
            quick::quick_annotate,
            quick::quick_layout,
            quick::quick_info,
            editor::editor_ready,
            editor::editor_pending,
            editor::editor_report,
        ])
        .setup(|app| {
            capture::trace("setup: début");
            tray::install(app.handle())?;
            if let Err(e) = app.global_shortcut().register(default_shortcut()) {
                // Conflit (autre application) : l'app reste utilisable depuis la zone de notification.
                eprintln!("raccourci Ctrl+Maj+S indisponible : {e}");
            }
            capture::trace("setup: tray + raccourci ok");
            capture::prepare_overlays(app.handle(), &screen::monitors())?;
            quick::prepare(app.handle())?;
            capture::trace("setup: fin");
            project::handle_launch(app.handle(), &std::env::args().collect::<Vec<_>>(), &std::env::current_dir()?);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de PromptShot");
}
