//! Icône et menu de la zone de notification (écran « Bureau + menu » du prototype).
//! Seuls les modes déjà livrés y figurent ; les autres arrivent avec leur étape.
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle,
};

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::with_items(app, &[
        &MenuItem::with_id(app, "area", "Zone", true, Some("Ctrl+Shift+S"))?,
        &PredefinedMenuItem::separator(app)?,
        &MenuItem::with_id(app, "quit", "Quitter PromptShot", true, None::<&str>)?,
    ])?;
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("icône"))
        .tooltip("PromptShot")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            // Délai : le menu doit avoir disparu avant le gel de l'écran.
            "area" => crate::capture::trigger(app, 200),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}
