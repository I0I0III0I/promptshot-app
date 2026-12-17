//! Icône et menu de la zone de notification (écran « Bureau + menu » du prototype).
//! Icône monochrome selon le thème de la barre des tâches, icônes de menu selon le thème des
//! applications, raccourcis affichés à droite des libellés et tenus à jour avec les réglages.
use std::sync::Mutex;
use tauri::{
    image::Image,
    menu::{IconMenuItem, Menu, PredefinedMenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};

const TRAY_ID: &str = "main";

/// (id, libellé, icône du design system, raccourci lu dans les réglages)
type ShortcutOf = fn(&crate::settings::Settings) -> &str;
const ENTRIES: &[(&str, &str, &str, Option<ShortcutOf>)] = &[
    ("all_in_one", "Capturer", "apps", Some(|s| &s.area_shortcut)),
    ("-", "", "", None),
    ("area", "Zone", "area", Some(|s| &s.shortcut_area)),
    ("window", "Fenêtre", "window", Some(|s| &s.shortcut_window)),
    ("screen", "Plein écran", "screen", Some(|s| &s.shortcut_screen)),
    ("timer", "Plein écran avec minuteur", "timer", Some(|s| &s.shortcut_timer)),
    ("scroll", "Défilante", "scroll", Some(|s| &s.shortcut_scroll)),
    ("text", "Copier du texte", "ocr", Some(|s| &s.shortcut_text)),
    ("-", "", "", None),
    ("pin", "Épingler la dernière capture", "pin", None),
    ("restore", "Rouvrir la dernière capture fermée", "restore", None),
    ("-", "", "", None),
    ("history", "Historique", "history", Some(|s| &s.shortcut_history)),
    ("settings", "Réglages", "settings", None),
    ("-", "", "", None),
    ("quit", "Quitter PromptShot", "close", None),
];

struct TrayState {
    items: Vec<(&'static str, IconMenuItem<tauri::Wry>)>,
    /// (barre claire, menus clairs, taille) au dernier rafraîchissement des icônes.
    theme: Mutex<Option<(bool, bool, u32)>>,
}

/// Texte d'une entrée : libellé, tabulation, raccourci (« Ctrl + Maj + S ») aligné à droite.
pub(crate) fn entry_text(label: &str, shortcut: &str) -> String {
    if shortcut.is_empty() {
        label.to_owned()
    } else {
        format!("{label}\t{}", crate::settings::shortcut_label(shortcut))
    }
}

fn light(value: &str) -> bool {
    use windows_sys::Win32::System::Registry::*;
    let mut data: u32 = 1;
    let mut size = 4u32;
    let key: Vec<u16> = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let name: Vec<u16> = value.encode_utf16().chain(Some(0)).collect();
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            (&mut data as *mut u32).cast(),
            &mut size,
        )
    };
    // Valeur absente (Windows 10 ancien) : la barre et les menus Windows sont sombres par défaut.
    status == 0 && data != 0
}
/// Taille des petites icônes (16 px à 100 %, 20 à 125 %, 24 à 150 %, 32 à 200 %).
fn small_icon_size() -> u32 {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSMICON};
    (unsafe { GetSystemMetrics(SM_CXSMICON) }).clamp(16, 64) as u32
}

fn tray_png(light_taskbar: bool, size: u32) -> &'static [u8] {
    // dark/light = thème de la barre : glyphe blanc sur barre sombre, presque noir sur barre claire.
    match (light_taskbar, size) {
        (false, ..=16) => include_bytes!("../icons/tray/tray-dark-16.png"),
        (false, ..=20) => include_bytes!("../icons/tray/tray-dark-20.png"),
        (false, ..=24) => include_bytes!("../icons/tray/tray-dark-24.png"),
        (false, _) => include_bytes!("../icons/tray/tray-dark-32.png"),
        (true, ..=16) => include_bytes!("../icons/tray/tray-light-16.png"),
        (true, ..=20) => include_bytes!("../icons/tray/tray-light-20.png"),
        (true, ..=24) => include_bytes!("../icons/tray/tray-light-24.png"),
        (true, _) => include_bytes!("../icons/tray/tray-light-32.png"),
    }
}

macro_rules! menu_icons {
    ($($name:literal),*) => {
        fn menu_png(name: &str, light_menu: bool, large: bool) -> Option<&'static [u8]> {
            match (name, light_menu, large) {
                $(
                    ($name, false, false) => Some(include_bytes!(concat!("../icons/menu/", $name, "-dark-16.png"))),
                    ($name, false, true) => Some(include_bytes!(concat!("../icons/menu/", $name, "-dark-32.png"))),
                    ($name, true, false) => Some(include_bytes!(concat!("../icons/menu/", $name, "-light-16.png"))),
                    ($name, true, true) => Some(include_bytes!(concat!("../icons/menu/", $name, "-light-32.png"))),
                )*
                _ => None,
            }
        }
    };
}
menu_icons!("apps", "area", "window", "screen", "timer", "scroll", "ocr", "pin", "restore", "history", "settings", "close");

/// PNG décodé et ramené à `size` px (les fichiers sont dessinés pour 16/20/24/32 px).
fn scaled(png: &[u8], size: u32) -> Option<Image<'static>> {
    let decoded = image::load_from_memory_with_format(png, image::ImageFormat::Png).ok()?.to_rgba8();
    let decoded = if decoded.width() == size {
        decoded
    } else {
        image::imageops::resize(&decoded, size, size, image::imageops::FilterType::Lanczos3)
    };
    Some(Image::new_owned(decoded.into_raw(), size, size))
}
fn menu_icon(name: &str, light_menu: bool, size: u32) -> Option<Image<'static>> {
    scaled(menu_png(name, light_menu, size > 16)?, size)
}

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let settings = crate::settings::snapshot(app);
    let (light_taskbar, light_menu, size) = (light("SystemUsesLightTheme"), light("AppsUseLightTheme"), small_icon_size());
    let mut items = Vec::new();
    let menu = Menu::new(app)?;
    for (id, label, icon, shortcut) in ENTRIES {
        if *id == "-" {
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            continue;
        }
        let text = entry_text(label, shortcut.map(|f| f(&settings)).unwrap_or(""));
        let item = IconMenuItem::with_id(app, *id, text, true, menu_icon(icon, light_menu, size), None::<&str>)?;
        menu.append(&item)?;
        items.push((*id, item));
    }
    let icon = scaled(tray_png(light_taskbar, size), size)
        .or_else(|| app.default_window_icon().cloned());
    let mut builder = TrayIconBuilder::with_id(TRAY_ID);
    // Icône introuvable (ressource corrompue) : le menu reste installé plutôt que de faire paniquer le démarrage.
    match icon {
        Some(icon) => builder = builder.icon(icon),
        None => log::error!("zone de notification : icône indisponible"),
    }
    builder
        .tooltip(tooltip(&settings))
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_tray_icon_event(|tray, event| {
            // Le thème Windows a pu changer depuis le dernier affichage : on suit avant d'ouvrir.
            if matches!(event, TrayIconEvent::Enter { .. } | TrayIconEvent::Click { .. }) {
                refresh_theme(tray.app_handle());
            }
        })
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            // Délai : le menu doit avoir disparu avant le gel de l'écran.
            "all_in_one" => crate::capture::trigger_all_in_one(app, 200),
            "area" => crate::capture::trigger(app, crate::capture::Mode::Area, 200),
            "window" => crate::capture::trigger(app, crate::capture::Mode::Window, 200),
            "screen" => crate::capture::trigger(app, crate::capture::Mode::Screen, 200),
            "timer" => crate::capture::trigger(app, crate::capture::Mode::Timer, 200),
            // S3 : tout-en-un ouvert directement sur Défilement, ou sur Texte avec copie directe.
            "scroll" => crate::capture::trigger_all_in_one_with(app, crate::capture::AioStart::Scroll, 200),
            "text" => crate::capture::trigger_all_in_one_with(app, crate::capture::AioStart::Text, 200),
            "pin" => pin_last(app),
            "restore" => crate::quick::restore(app),
            "history" => {
                if let Err(e) = crate::history_window::show(app) {
                    log::error!("historique : {e}");
                    crate::dialogs::error("L’historique ne s’ouvre pas", "Réessayez dans un instant. Si le problème persiste, redémarrez PromptShot.");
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
    app.manage(TrayState { items, theme: Mutex::new(Some((light_taskbar, light_menu, size))) });
    Ok(())
}

fn tooltip(settings: &crate::settings::Settings) -> String {
    format!("PromptShot — {} pour capturer", crate::settings::shortcut_label(&settings.area_shortcut))
}

/// Libellés et info-bulle suivent les raccourcis enregistrés.
pub fn refresh(app: &AppHandle, settings: &crate::settings::Settings) {
    let Some(state) = app.try_state::<TrayState>() else { return };
    for (id, item) in &state.items {
        if let Some((_, label, _, shortcut)) = ENTRIES.iter().find(|(e, ..)| e == id) {
            let _ = item.set_text(entry_text(label, shortcut.map(|f| f(settings)).unwrap_or("")));
        }
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip(settings)));
    }
}

fn refresh_theme(app: &AppHandle) {
    let Some(state) = app.try_state::<TrayState>() else { return };
    let now = (light("SystemUsesLightTheme"), light("AppsUseLightTheme"), small_icon_size());
    let mut last = state.theme.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if *last == Some(now) {
        return;
    }
    let (light_taskbar, light_menu, size) = now;
    if last.map(|(t, _, s)| (t, s)) != Some((light_taskbar, size)) {
        if let (Some(tray), Some(icon)) = (app.tray_by_id(TRAY_ID), scaled(tray_png(light_taskbar, size), size)) {
            let _ = tray.set_icon(Some(icon));
        }
    }
    for (id, item) in &state.items {
        if let Some((_, _, icon, _)) = ENTRIES.iter().find(|(e, ..)| e == id) {
            let _ = item.set_icon(menu_icon(icon, light_menu, size));
        }
    }
    *last = Some(now);
}

/// Épingle la carte la plus récente de l'accès rapide, au nom de la pile (seul appelant admis).
fn pin_last(app: &AppHandle) {
    let last = serde_json::to_value(crate::quick::quick_list(app.clone()))
        .ok()
        .and_then(|list| list.as_array()?.last()?.get("id")?.as_u64());
    let (Some(id), Some(quick)) = (last, app.get_webview_window(crate::quick::LABEL)) else {
        crate::dialogs::error("Aucune capture à épingler", "Faites d’abord une capture : elle apparaîtra dans l’accès rapide, puis vous pourrez l’épingler.");
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::pinned::quick_pin(app, quick, id).await {
            log::warn!("épingler : {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn menu_matches_the_prototype_and_shows_shortcuts_in_french() {
        let labels: Vec<_> = ENTRIES.iter().filter(|e| e.0 != "-").map(|e| e.1).collect();
        assert_eq!(
            labels,
            [
                "Capturer", "Zone", "Fenêtre", "Plein écran", "Plein écran avec minuteur", "Défilante", "Copier du texte",
                "Épingler la dernière capture", "Rouvrir la dernière capture fermée", "Historique", "Réglages",
                "Quitter PromptShot"
            ]
        );
        assert_eq!(entry_text("Capturer", "Ctrl+Shift+S"), "Capturer\tCtrl + Maj + S");
        assert_eq!(entry_text("Zone", ""), "Zone");
        let mut s = crate::settings::Settings::default();
        s.shortcut_history = "Ctrl+Alt+H".into();
        let history = ENTRIES.iter().find(|e| e.0 == "history").unwrap();
        assert_eq!(history.3.unwrap()(&s), "Ctrl+Alt+H");
    }
    #[test]
    fn every_menu_and_tray_icon_decodes_at_each_small_size() {
        for size in [16, 20, 24, 32, 40] {
            for light_taskbar in [false, true] {
                let icon = scaled(tray_png(light_taskbar, size), size).unwrap();
                assert_eq!((icon.width(), icon.height()), (size, size));
            }
            for (id, _, name, _) in ENTRIES {
                if *id != "-" {
                    assert!(menu_icon(name, true, size).is_some() && menu_icon(name, false, size).is_some(), "{name}");
                }
            }
        }
    }
}
