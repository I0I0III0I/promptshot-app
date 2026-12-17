//! Premier lancement (S5) : carte d'accueil près de la zone de notification, une seule fois.
//! Elle dit que PromptShot tourne, où le trouver et quel raccourci utiliser ; fermée, la fenêtre
//! est détruite (aucune mémoire gardée au repos).
use tauri::{AppHandle, Manager, PhysicalPosition};

const LABEL: &str = "welcome";
const SIZE: (f64, f64) = (392.0, 232.0);
const MARGIN: f64 = 12.0;

/// Appelé au démarrage : ne fait rien si l'accueil a déjà été présenté.
pub fn show_once(app: &AppHandle) {
    // Bancs de test : jamais de fenêtre en plus de celles qu'ils pilotent.
    if crate::settings::snapshot(app).welcome_shown || crate::qa::var("PROMPTSHOT_TEST_OUT").is_ok() {
        return;
    }
    match show(app) {
        // Présentée : l'indicateur est posé tout de suite (un plantage ne la ferait pas revenir).
        Ok(()) => {
            if let Err(e) = crate::settings::mark_welcome_shown(app) {
                log::warn!("accueil : {e}");
            }
        }
        Err(e) => log::warn!("accueil : {e}"),
    }
}

pub fn show(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.show().map_err(|e| e.to_string())?;
        return w.set_focus().map_err(|e| e.to_string());
    }
    let w = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("index.html?w=welcome".into()))
        .title("Bienvenue dans PromptShot")
        .inner_size(SIZE.0, SIZE.1)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    if let Ok(Some(monitor)) = w.primary_monitor() {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let (x, y) = corner(
            (area.position.x, area.position.y, area.size.width, area.size.height),
            scale,
        );
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    // La page se montre elle-même une fois peinte (welcome_ready), sans flash blanc.
    Ok(())
}

/// Coin bas droit de la zone de travail (au-dessus de la barre des tâches, près de l'horloge).
fn corner((x, y, w, h): (i32, i32, u32, u32), scale: f64) -> (i32, i32) {
    let width = ((SIZE.0 + MARGIN) * scale).round() as i32;
    let height = ((SIZE.1 + MARGIN) * scale).round() as i32;
    (x + w as i32 - width, y + h as i32 - height)
}

#[tauri::command]
pub fn welcome_ready(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != LABEL {
        return Err("Action non autorisée depuis cette fenêtre.".into());
    }
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

/// « Essayer » : ferme la carte puis lance la capture tout-en-un, comme le raccourci.
#[tauri::command]
pub fn welcome_try(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != LABEL {
        return Err("Action non autorisée depuis cette fenêtre.".into());
    }
    window.destroy().map_err(|e| e.to_string())?;
    crate::capture::trigger_all_in_one(&app, 250);
    Ok(())
}

/// « Revoir l'accueil » depuis les Réglages.
#[tauri::command]
pub async fn open_welcome(app: AppHandle) -> Result<(), String> {
    show(&app)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn card_sits_in_the_bottom_right_corner_of_the_work_area() {
        // 1920×1040 de zone de travail (barre de 40 px), 100 % puis 150 %.
        assert_eq!(corner((0, 0, 1920, 1040), 1.0), (1920 - 404, 1040 - 244));
        assert_eq!(corner((1920, 0, 2880, 1560), 1.5), (1920 + 2880 - 606, 1560 - 366));
    }
}
