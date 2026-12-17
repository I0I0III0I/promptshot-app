//! PromptShot : socle de l'application (zone de notification, raccourci global, navigation).
mod logging;
mod qa;
mod history_policy;
mod history_store;
#[cfg(any(test, feature = "qa"))]
mod history_witness;
mod history_runtime;
mod history_window;
mod history_adapter;
mod ocr;
mod ocr_adapter;
mod project;
mod export;
mod palette;
mod aio_ocr;
mod capture;
mod window_pixels;
mod window_wgc;
mod editor;
mod quick;
mod pinned;
mod frozen;
mod screen;
mod settings;
mod tray;
mod dialogs;
mod welcome;
// Bancs de test : compilés seulement sous `cargo test` ou `--features qa` (jamais dans l'installeur).
#[cfg(any(test, feature = "qa"))]
mod test_fixture;
#[cfg(any(test, feature = "qa"))]
mod test_diagnostic;
#[cfg(any(test, feature = "qa"))]
mod test_webview_profile;
#[cfg(any(test, feature = "qa"))]
mod test_history_handoff;
// Build normal : mêmes points d'entrée, réduits à des no-op sans E/S ni FFI.
#[cfg(not(any(test, feature = "qa")))]
mod test_disabled;
#[cfg(not(any(test, feature = "qa")))]
use test_disabled::{
    diagnostic as test_diagnostic, fixture as test_fixture,
    history_handoff as test_history_handoff, webview_profile as test_webview_profile,
};

use tauri::{AppHandle, Emitter};


/// Arguments WebView2 communs (identiques à « additionalBrowserArgs » dans tauri.conf.json).
/// Valeurs par défaut de Tauri + `--in-process-gpu` : le rendu GPU reste actif mais sans processus GPU
/// séparé (~100 Mo de moins au repos ; cahier des charges §4 : < 150 Mo).
/// `--renderer-process-limit=1` : toutes ces fenêtres (une seule origine, l'app elle-même) partagent un
/// unique processus de rendu au lieu d'un par fenêtre de capture (S14, ~25 Mo par écran). L'éditeur,
/// qui a son propre profil et ses propres arguments, reste isolé.
pub const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,SpareRendererForSitePerProcess --in-process-gpu --renderer-process-limit=1 --enable-features=NetworkServiceInProcess2";

/// Événement de navigation envoyé au reducer appFlow porté par la fenêtre « hub ».
pub fn flow(app: &AppHandle, event: serde_json::Value) {
    if let Err(e) = app.emit_to("hub", "flow", event) {
        log::warn!("navigation : événement non transmis au hub : {e}");
    }
}


fn select_private_history_root(
    handoff: Result<Option<std::path::PathBuf>, String>,
    ordinary: impl FnOnce() -> Result<Option<std::path::PathBuf>, String>,
) -> Result<Option<std::path::PathBuf>, String> {
    match handoff? {
        Some(root) => Ok(Some(root)),
        None => ordinary(),
    }
}

/// Origine des pages de l'application, seule autorisée à relire les images du protocole quick :
/// le serveur de développement (devUrl) sans « custom-protocol », sinon http://tauri.localhost (WebView2).
fn quick_origin<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> String {
    match &app.config().build.dev_url {
        Some(url) if tauri::is_dev() => url.origin().ascii_serialization(),
        _ => "http://tauri.localhost".into(),
    }
}
pub fn run() {
    // Journal et crochet de panique avant tout le reste : rien ne se perd au démarrage.
    logging::init();
    log::info!("PromptShot {} : démarrage", env!("CARGO_PKG_VERSION"));
    let mut context = tauri::generate_context!();
    test_webview_profile::prepare(&mut context, crate::qa::var_os("PROMPTSHOT_TEST_OUT"))
        .expect("profil WebView de test invalide : lancement refusé");
    // Handoff authority arrives only on the explicitly inherited owner pipe.
    // The unchanged prepare above still exclusively reserves this NEW profile.
    let guarded_udf = match &context.config().app.app_directories_override {
        Some(tauri::utils::config::AppDirectoriesOverride::Root(root))
            if crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_some() => Some(root.as_path()),
        _ => None,
    };
    let handoff = test_history_handoff::prepare(
        guarded_udf.and_then(std::path::Path::parent), guarded_udf,
        crate::qa::var_os("PROMPTSHOT_TEST_HISTORY_HANDOFF_HANDLE"),
    ).map_err(|e|e.to_string());
    let private_history_root = select_private_history_root(handoff, ||
        test_webview_profile::reserve_history(&context, crate::qa::var_os("PROMPTSHOT_TEST_OUT"))
    ).expect("racine/handoff historique privé invalide : lancement refusé");
    let builder = tauri::Builder::default()
        .manage(capture::CaptureState::default())
        .manage(quick::QuickState::default())
        .manage(pinned::PinnedState::default())
        .manage(editor::EditorState::default())
        .manage(project::ProjectState::default())
        .manage(export::ExportState::default())
        .manage(settings::RuntimeSettings::default())
        // Vignettes de la pile d'accès rapide : http://quick.localhost/<id>
        .register_uri_scheme_protocol("quick", |ctx, req| {
            let started=std::time::Instant::now();
            let png=quick::thumb(ctx.app_handle(), req.uri().path());
            if crate::qa::var("PROMPTSHOT_TEST_OUT").is_ok() && req.uri().path().ends_with("/full") {
                if let Some(id)=req.uri().path().trim_start_matches('/').split('/').next().and_then(|s|s.parse::<u64>().ok()) {
                    capture::test_hook_pub(&format!("image_{id}.json"),&serde_json::json!({
                        "capture_id":id,"handler_ms":started.elapsed().as_secs_f64()*1000.0,
                        "encoded_bytes":png.as_ref().map(|p|p.len()),"found":png.is_some()
                    }));
                }
            }
            match png {
                // CORS : l'éditeur dessine l'image dans un canevas qu'il doit pouvoir relire (export,
                // img.crossOrigin='anonymous'). Seule l'origine de l'application y est autorisée (axe 2).
                Some(png) => tauri::http::Response::builder().header("Content-Type", "image/png")
                    .header("Access-Control-Allow-Origin", quick_origin(ctx.app_handle()))
                    .body(png).unwrap(),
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
            // « --annotate » : éditeur sur la dernière capture de la pile (bancs de test, build QA seulement).
            if qa::ENABLED && args.iter().any(|a| a == "--annotate") { quick::annotate_last(app); return; }
            let mode = args.iter().position(|a| a == "--capture")
                .and_then(|i| args.get(i + 1)).and_then(|m| capture::Mode::parse(m)).unwrap_or(capture::Mode::Area);
            capture::trigger(app, mode, 0);
        }))
        // A single shortcut-specific callback in settings owns dispatch (including the default).
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|w, ev| {
            if matches!(ev, tauri::WindowEvent::Destroyed) {
                pinned::destroyed(tauri::Manager::app_handle(w), w.label());
            }
            // Un enregistreur de raccourci ouvert à la fermeture des Réglages ne les laisse jamais suspendus.
            if matches!(ev, tauri::WindowEvent::Destroyed) && w.label() == "settings" {
                settings::resume_shortcuts(tauri::Manager::app_handle(w));
            }
            if matches!(ev, tauri::WindowEvent::Destroyed) && w.label().starts_with("editor-") {
                palette::cancel_owner(w.label());
                editor::forget(tauri::Manager::app_handle(w), w.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            history_adapter::history_list_page,
            history_adapter::history_read,
            history_adapter::history_restore,
            history_adapter::history_delete,
            history_adapter::history_stats,
            history_adapter::history_status,
            history_adapter::history_annotate,
            history_adapter::history_copy,
            history_adapter::history_drag,
            history_adapter::history_pin,
            ocr_adapter::editor_ocr,
            ocr_adapter::editor_ocr_capabilities,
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
            settings::check_shortcut,
            settings::shortcut_conflicts,
            settings::open_folder,
            settings::suspend_shortcuts,
            settings::open_history,
            welcome::welcome_ready,
            welcome::welcome_try,
            welcome::open_welcome,
            capture::overlay_monitor,
            capture::overlay_painted,
            capture::finish_area,
            capture::selection_relay,
            capture::all_in_one_choose,
            capture::all_in_one_ocr,
            capture::all_in_one_copy_text,
            capture::all_in_one_ocr_capabilities,
            capture::scroll_start,
            capture::scroll_begin,
            capture::scroll_step,
            capture::scroll_stop,
            capture::scroll_cancel,
            capture::finish_window,
            capture::reserve_window_transparent,
            capture::finish_window_transparent,
            capture::cancel_window_transparent,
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
            pinned::quick_pin,
            pinned::pinned_read,
            pinned::pinned_close,
            pinned::pinned_resize,
            pinned::pinned_move,
            pinned::pinned_action,

            quick::quick_layout,
            quick::quick_info,
            editor::editor_ready,
            editor::editor_pending,
            editor::editor_report,
        ])
        .setup(move |app| {
            capture::trace("setup: début");
            // Dossier de logs de l'application (%LOCALAPPDATA%\<identifiant>\logs, ou racine des bancs de test).
            match tauri::Manager::path(app).app_log_dir() {
                Ok(dir) => logging::attach_dir(dir),
                Err(e) => log::warn!("journal : dossier de logs introuvable : {e}"),
            }
            history_adapter::initialize(app.handle(), private_history_root);
            // Réglages d'abord : le menu de notification affiche les raccourcis enregistrés.
            match settings::initialize(app.handle()) {
                // Un raccourci refusé par Windows n'empêche pas les autres : Réglages montre le conflit.
                Ok(refused) if !refused.is_empty() => {
                    if let Err(e) = settings::show_tab(app.handle(), Some("shortcuts")) { settings::report_error(&e); }
                }
                Ok(_) => {}
                Err(e) => {
                    settings::report_error(&e);
                    if let Err(e) = settings::show(app.handle()) { settings::report_error(&e); }
                }
            }
            tray::install(app.handle())?;
            capture::trace("setup: tray + raccourci ok");
            capture::prepare_overlays(app.handle(), &screen::monitors())?;
            // S14 : l'accès rapide n'est plus créé ici (mémoire au repos) mais à la première capture.
            capture::trace("setup: fin");
            project::handle_launch(app.handle(), &std::env::args().collect::<Vec<_>>(), &std::env::current_dir()?);
            // Premier lancement : carte d'accueil (une seule fois, indicateur dans les réglages).
            welcome::show_once(app.handle());
            Ok(())
        });
    test_webview_profile::install_witness(builder, &context)
        .run(context)
        .expect("erreur au lancement de PromptShot");
}
