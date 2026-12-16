//! Icône et menu de la zone de notification (écran « Bureau + menu » du prototype).
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle,
};

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "area", "Zone", true, None::<&str>)?,
            &MenuItem::with_id(app, "window", "Fenêtre", true, None::<&str>)?,
            &MenuItem::with_id(app, "screen", "Plein écran", true, None::<&str>)?,
            &MenuItem::with_id(
                app,
                "timer",
                "Plein écran avec minuteur",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "restore",
                "Restaurer la dernière capture",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,

            &MenuItem::with_id(app, "history", "Historique…", true, None::<&str>)?,
            &MenuItem::with_id(app, "settings", "Réglages…", true, None::<&str>)?,
            &MenuItem::with_id(app, "quit", "Quitter PromptShot", true, None::<&str>)?,
        ],
    )?;
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("icône"))
        .tooltip("PromptShot")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            // Délai : le menu doit avoir disparu avant le gel de l'écran.
            "area" => crate::capture::trigger(app, crate::capture::Mode::Area, 200),
            "window" => crate::capture::trigger(app, crate::capture::Mode::Window, 200),
            "screen" => crate::capture::trigger(app, crate::capture::Mode::Screen, 200),
            "timer" => crate::capture::trigger(app, crate::capture::Mode::Timer, 200),
            "restore" => crate::quick::restore(app),

            "history" => {
                if let Err(e) = crate::history_window::show(app) {
                    eprintln!("historique : {e}");
                    rfd::MessageDialog::new()
                        .set_title("PromptShot — Historique")
                        .set_description(&e)
                        .set_level(rfd::MessageLevel::Error)
                        .show();
                }
            }
            "settings" => {
                if let Err(e) = crate::settings::show(app) {
                    crate::settings::report_error(&e);
                }
            }
            "quit" => crate::editor::request_quit(app),
            _ => {}
        })
        .build(app)?;

    Ok(())
}
