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


/// Arguments WebView2 communs (identiques à « additionalBrowserArgs » dans tauri.conf.json).
/// Valeurs par défaut de Tauri + `--in-process-gpu` : le rendu GPU reste actif mais sans processus GPU
/// séparé (~100 Mo de moins au repos ; cahier des charges §4 : < 150 Mo).
pub const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --in-process-gpu";

/// Événement de navigation envoyé au reducer appFlow porté par la fenêtre « hub ».
pub fn flow(app: &AppHandle, event: serde_json::Value) {
    let _ = app.emit_to("hub", "flow", event);
}


pub fn run() {
    tauri::Builder::default()
        .manage(capture::CaptureState::default())
        .manage(quick::QuickState::default())
        .manage(editor::EditorState::default())
        .manage(project::ProjectState::default())
        .manage(export::ExportState::default())
        .manage(settings::RuntimeSettings::default())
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
        // A single shortcut-specific callback in settings owns dispatch (including the default).
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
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
            settings::open_settings,
            settings::choose_save_directory,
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
            if let Err(e) = settings::initialize(app.handle()) {
                settings::report_error(&e);
                if let Err(e) = settings::show(app.handle()) { settings::report_error(&e); }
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
