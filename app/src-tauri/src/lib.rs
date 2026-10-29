//! PromptShot : socle de l'application (zone de notification, raccourci global, fenêtre centrale).
mod tray;

use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Événement de navigation envoyé au reducer appFlow porté par la fenêtre « hub ».
pub fn flow(app: &AppHandle, event: serde_json::Value) {
    let _ = app.emit_to("hub", "flow", event);
}

/// Raccourci All-In-One par défaut (cahier des charges §4) : Ctrl+Maj+S.
pub fn default_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyS)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            flow(app, serde_json::json!({ "type": "HOTKEY_ALL_IN_ONE" }));
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, sc, ev| {
                    if ev.state() == ShortcutState::Pressed && *sc == default_shortcut() {
                        flow(app, serde_json::json!({ "type": "HOTKEY_ALL_IN_ONE" }));
                    }
                })
                .build(),
        )
        .setup(|app| {
            tray::install(app.handle())?;
            if let Err(e) = app.global_shortcut().register(default_shortcut()) {
                // Conflit (autre application) : l'app reste utilisable depuis la zone de notification.
                eprintln!("raccourci Ctrl+Maj+S indisponible : {e}");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de PromptShot");
}
