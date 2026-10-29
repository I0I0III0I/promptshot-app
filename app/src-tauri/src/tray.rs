//! Icône et menu de la zone de notification (écran « Bureau + menu » du prototype).
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle,
};

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, label: &str, accel: Option<&str>| MenuItem::with_id(app, id, label, true, accel);
    let menu = Menu::with_items(app, &[
        &item("aio", "Capturer", Some("Ctrl+Shift+S"))?,
        &PredefinedMenuItem::separator(app)?,
        &item("area", "Zone", None)?,
        &item("window", "Fenêtre", None)?,
        &item("screen", "Plein écran", None)?,
        &item("timer", "Plein écran avec minuteur", None)?,
        &PredefinedMenuItem::separator(app)?,
        &item("quit", "Quitter PromptShot", None)?,
    ])?;
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("icône"))
        .tooltip("PromptShot")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, ev| {
            use serde_json::json;
            let e = match ev.id().as_ref() {
                "aio" => json!({ "type": "HOTKEY_ALL_IN_ONE" }),
                "area" => json!({ "type": "START", "mode": "area" }),
                "window" => json!({ "type": "START", "mode": "window" }),
                "screen" => json!({ "type": "START", "mode": "screen" }),
                "timer" => json!({ "type": "START", "mode": "screen", "withTimer": true }),
                "quit" => { app.exit(0); return; }
                _ => return,
            };
            crate::flow(app, e);
        })
        .build(app)?;
    Ok(())
}
