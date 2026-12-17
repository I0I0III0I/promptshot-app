//! F01: an independent window owns an immutable Quick snapshot, never a card ID URL.
use crate::quick::{EditorSnapshot, QuickState};

use std::{
    collections::HashMap,
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex},
};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

struct Owned {
    snapshot: Arc<EditorSnapshot>,
    closing: bool,
}

#[derive(Default)]
pub struct PinnedState {
    owners: Mutex<HashMap<String, Owned>>,
    next: AtomicU64,

}

impl PinnedState {
    // Labels are never reused: a late Destroyed cannot release a newer owner.
    pub(crate) fn retain(&self, snapshot: Arc<EditorSnapshot>) -> String {
        let label = format!("pinned-{}", self.next.fetch_add(1, Ordering::Relaxed) + 1);
        self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(label.clone(), Owned { snapshot, closing: false });
        label
    }

    pub(crate) fn original(&self, label: &str) -> Option<Arc<Vec<u8>>> {
        self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(label).map(|s| s.snapshot.png.clone())
    }

    fn snapshot(&self, label: &str) -> Option<Arc<EditorSnapshot>> {
        self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(label).map(|s| s.snapshot.clone())
    }

    fn request_close(&self, label: &str, native: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
        let was_closing = {
            let mut owners = self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            let Some(owner) = owners.get_mut(label) else { return Ok(()); };
            let previous = owner.closing;
            owner.closing = true;
            previous
        };
        let result = native(); // A pending close explicitly resubmits, without freeing the original.
        if result.is_err() {
            if let Some(owner) = self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get_mut(label) { owner.closing = was_closing; }
        }
        result
    }


    pub(crate) fn forget(&self, label: &str) {
        self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(label);
    }
}

pub(crate) fn admit(caller: &str, quick: &QuickState, id: u64) -> Result<Arc<EditorSnapshot>, String> {
    if caller != crate::quick::LABEL {
        return Err("Épingler est réservé à l’accès rapide".into());
    }
    quick.active_snapshot(id).ok_or_else(|| "capture Quick introuvable".into())
}

// Async avoids constructing a Windows WebView from a synchronous IPC handler.
#[tauri::command]
pub async fn quick_pin(app: AppHandle, window: WebviewWindow, id: u64) -> Result<(), String> {
    let snapshot = admit(window.label(), &app.state::<QuickState>(), id)?;
    let pins = app.state::<PinnedState>();
    // Assignment precedes WebView creation: its first read cannot race admission.
    // No state lock is held across native creation/message pumping.
    // C3 : 100 % = pixels réels, à l'emplacement de la capture ; réduite seulement si elle ne tient pas.
    let (iw, ih) = snapshot.size();
    let mons = crate::screen::monitors();
    let (cx, cy) = crate::screen::cursor();
    let monitor = snapshot.origin().and_then(|(x, y)| mons.iter().find(|m| m.contains(x, y)))
        .or_else(|| mons.iter().find(|m| m.contains(cx, cy)))
        .or_else(|| mons.iter().find(|m| m.primary)).or_else(|| mons.first()).cloned()
        .ok_or("aucun écran disponible")?;
    let place = initial_place(iw, ih, snapshot.origin(), crate::screen::work_area(&monitor), monitor.scale)?;
    let label = pins.retain(snapshot);
    let built = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html?w=pinned".into()))
        .title("PromptShot — capture épinglée")
        .decorations(false)
        .transparent(true)
        // Tauri's supported undecorated shadow flag also removes the Windows
        // 1px white frame; keep native transparency/hit-testing and focus intact.
        .shadow(false)
        .resizable(false)
        .inner_size(640.0, 480.0)
        .always_on_top(true)
        .skip_taskbar(false)
        .visible(false)
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .build();
    let win = match built {
        Ok(win) => win,
        Err(e) => { pins.forget(&label); log::error!("création de la flottante : {e}"); return Err("La capture n’a pas pu être épinglée. Réessayez.".into()); }
    };
    if pins.original(&label).is_none() {
        let _ = win.destroy();
        return Err("La capture épinglée a été fermée pendant son ouverture.".into());
    }
    let layout = win.set_size(tauri::PhysicalSize::new(place[2] as u32, place[3] as u32))
        .and_then(|_| win.set_position(tauri::PhysicalPosition::new(place[0], place[1])));
    if let Err(e) = layout {
        let _ = win.destroy();
        log::error!("placement de la flottante : {e}");
        return Err("La capture épinglée n’a pas pu être placée à l’écran. Réessayez.".into());
    }

    if let Err(e) = win.show() {
        // Destroyed is authoritative. If OS destruction also fails, keep ownership
        // for the still-existing window rather than releasing its image early.
        let cleanup = win.destroy().err();
        return Err(format!("affichage de la flottante : {e}; fermeture : {cleanup:?}"));
    }
    Ok(()) // Quick, history, project and export state are deliberately untouched.
}

/// Octets PNG bruts (ArrayBuffer côté front, affiché via une URL blob:) : ni base64, ni data-URL (axe 7).
#[tauri::command]
pub fn pinned_read(window: WebviewWindow, st: State<'_, PinnedState>) -> Result<tauri::ipc::Response, String> {
    // Caller identity is injected by Tauri, not an arbitrary label/ID argument.
    read_original(&st, window.label())
}

fn read_original(st: &PinnedState, label: &str) -> Result<tauri::ipc::Response, String> {
    let png = st.original(label).ok_or("aucun original attribué à cette fenêtre")?;
    Ok(tauri::ipc::Response::new(png.as_ref().clone()))
}

#[tauri::command]
pub async fn pinned_close(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let label = window.label().to_owned();
    on_main(app, move |app| close_owned(app, &label)).await
}


// One main-thread queue for IPC and tray, no mutex held while calling Tauri.
async fn on_main<T: Send + 'static>(app: AppHandle,
    action: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    let handle = app.clone();
    app.run_on_main_thread(move || { let _ = tx.send(action(&handle)); }).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| e.to_string()))
        .await.map_err(|e| e.to_string())?
        ?
}

fn close_owned(app: &AppHandle, label: &str) -> Result<(), String> {
    let st = app.state::<PinnedState>();
    st.request_close(label, || {
        let win = app.get_webview_window(label).ok_or("flottante introuvable : fermeture non confirmée")?;
        win.close().map_err(|e| e.to_string())
    }) // Only Destroyed releases ownership.
}

pub(crate) fn destroyed(app: &AppHandle, label: &str) {
    app.state::<PinnedState>().forget(label);
    // Annoter depuis une flottante enregistre son original auprès de l'éditeur sous ce label.
    app.state::<QuickState>().forget_editor(label);
}

/// Marge transparente (px logiques) autour de l'image : l'ombre CSS y tient sans cadre natif.
pub(crate) const PAD: f64 = 12.0;
const MAX_SIDE: u64 = 16_384;

fn pad_px(scale: f64) -> u32 { (PAD * scale).round() as u32 }

// C3 : 100 % = pixels réels de l'original (taille physique), plus la marge d'ombre.
// Read the caller's current native scale on EVERY resize (never renderer DPR).
fn display_size(image: (u32, u32), percent: u32, scale: f64) -> Result<tauri::PhysicalSize<u32>, String> {
    if !(10..=400).contains(&percent) {
        return Err("taille attendue : 10 à 400 %".into());
    }
    if !scale.is_finite() || !(0.5..=8.0).contains(&scale) {
        return Err("échelle DPI invalide".into());
    }
    if image.0 == 0 || image.1 == 0 {
        return Err("image vide".into());
    }
    let side = |v: u32| ((u64::from(v) * u64::from(percent) + 50) / 100).max(1) + 2 * u64::from(pad_px(scale));
    let (w, h) = (side(image.0), side(image.1));
    if w > MAX_SIDE || h > MAX_SIDE { return Err("taille trop grande pour l’écran".into()); }
    Ok(tauri::PhysicalSize::new(w as u32, h as u32))
}

/// Position et taille initiales (physiques) : à l'emplacement d'origine si l'image tient à 100 %,
/// sinon réduite pour tenir dans la zone de travail et centrée. `work` = gauche, haut, droite, bas.
fn initial_place(iw: u32, ih: u32, origin: Option<(i32, i32)>, work: (i32, i32, i32, i32), scale: f64) -> Result<[i32; 4], String> {
    let pad = pad_px(scale) as i32;
    let (ww, wh) = (work.2 - work.0, work.3 - work.1);
    if ww <= 2 * pad || wh <= 2 * pad { return Err("zone de travail invalide".into()); }
    let fit = (f64::from(ww - 2 * pad) / f64::from(iw.max(1))).min(f64::from(wh - 2 * pad) / f64::from(ih.max(1)));
    let percent = if fit >= 1.0 { 100 } else { ((fit * 100.0).floor() as u32).clamp(10, 99) };
    let size = display_size((iw, ih), percent, scale)?;
    let (w, h) = (size.width as i32, size.height as i32);
    let centered = (work.0 + (ww - w) / 2, work.1 + (wh - h) / 2);
    let (x, y) = match origin {
        Some((ox, oy)) if percent == 100 => (
            (ox - pad).clamp(work.0, (work.2 - w).max(work.0)),
            (oy - pad).clamp(work.1, (work.3 - h).max(work.1)),
        ),
        _ => centered,
    };
    Ok([x, y, w, h])
}

fn nudge(position: tauri::PhysicalPosition<i32>, direction: &str, accelerated: bool) -> Result<tauri::PhysicalPosition<i32>, String> {
    let step = if accelerated { 10 } else { 1 };
    let (dx,dy) = match direction {
        "left" => (-step,0), "right" => (step,0), "up" => (0,-step), "down" => (0,step),
        _ => return Err("direction invalide".into()),
    };
    Ok(tauri::PhysicalPosition::new(position.x.checked_add(dx).ok_or("position hors limites")?, position.y.checked_add(dy).ok_or("position hors limites")?))
}

#[tauri::command]
pub fn pinned_resize(window: WebviewWindow, st: State<'_, PinnedState>, percent: u32) -> Result<(), String> {
    let snapshot = st.snapshot(window.label()).ok_or("flottante non attribuée")?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    // Le coin haut-gauche reste fixe : le ratio est conservé par construction.
    window.set_size(display_size(snapshot.size(), percent, scale)?).map_err(|e| e.to_string())
}

/// C4 : actions de la barre et du menu de la flottante, sur SON original (aucun ID du renderer).
#[tauri::command]
pub async fn pinned_action(app: AppHandle, window: WebviewWindow, action: String, on: Option<bool>) -> Result<Option<String>, String> {
    let label = window.label().to_owned();
    let snapshot = app.state::<PinnedState>().snapshot(&label).ok_or("flottante non attribuée")?;
    match action.as_str() {
        "copy" => crate::quick::copy_png(&snapshot.png).map(|_| None),
        "save" => {
            let settings = crate::settings::get_settings(app.clone())?;
            crate::quick::save_capture(&settings, &snapshot.png, snapshot.captured_at()).map(|p| Some(p.to_string_lossy().into_owned()))
        }
        "topmost" => window.set_always_on_top(on.unwrap_or(true)).map(|_| None).map_err(|e| e.to_string()),
        "annotate" => {
            // L'original reste disponible pour l'éditeur même si la carte a quitté l'accès rapide.
            let id = snapshot.id();
            app.state::<QuickState>().pin_editor(&label, snapshot);
            crate::flow(&app, serde_json::json!({ "type": "OPEN", "scene": "editor" }));
            let trace = crate::editor::phase::Trace::new(Some(id));
            crate::editor::open_traced(&app, id, &trace).await.map(|_| None)
        }
        _ => Err("action inconnue".into()),
    }
}

#[tauri::command]
pub fn pinned_move(window: WebviewWindow, st: State<'_, PinnedState>, direction: String, accelerated: bool) -> Result<(), String> {
    if st.original(window.label()).is_none() { return Err("flottante non attribuée".into()); }
    let position = window.outer_position().map_err(|e| e.to_string())?;
    window.set_position(nudge(position, &direction, accelerated)?).map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "pinned_state_tests.rs"]
mod state_tests;

#[cfg(test)]
mod display_tests {
    use super::*;
    // C3 : avant, 100 % = fenêtre fixe 640×480 logiques (image réduite ~3×) ; désormais 100 % = pixels réels.
    #[test]
    fn hundred_percent_is_real_pixels_plus_the_shadow_margin_at_any_dpi() {
        for (dpi, pad) in [(1.0, 12), (1.25, 15), (1.5, 18), (2.0, 24)] {
            let size = display_size((1920, 1080), 100, dpi).unwrap();
            assert_eq!((size.width, size.height), (1920 + 2 * pad, 1080 + 2 * pad));
        }
        assert_eq!(display_size((1000, 500), 50, 1.0).unwrap(), tauri::PhysicalSize::new(524, 274));
        assert_eq!(display_size((1000, 500), 137, 1.0).unwrap(), tauri::PhysicalSize::new(1394, 709));
        // Le ratio de l'image est conservé à toute échelle.
        for p in [10, 33, 77, 100, 250, 400] {
            let s = display_size((1600, 900), p, 1.0).unwrap();
            let (w, h) = (f64::from(s.width - 24), f64::from(s.height - 24));
            assert!((w / h - 16.0 / 9.0).abs() < 0.02, "{p}");
        }
        for percent in [0, 9, 401, u32::MAX] { assert!(display_size((10, 10), percent, 1.0).is_err()); }
        for dpi in [0.0, -1.0, f64::NAN, f64::INFINITY] { assert!(display_size((10, 10), 100, dpi).is_err()); }
        assert!(display_size((0, 10), 100, 1.0).is_err());
        assert!(display_size((8000, 10), 400, 1.0).is_err());
    }
    #[test]
    fn opens_at_the_capture_origin_at_100_percent_or_fits_and_centers() {
        // Écran secondaire à origine négative, 150 % : la capture s'ouvre exactement sur place.
        let work = (-2560, -1440, 0, -40);
        assert_eq!(initial_place(640, 360, Some((-2000, -1000)), work, 1.5).unwrap(), [-2018, -1018, 676, 396]);
        // Collée au bord : la marge d'ombre est rognée par la zone de travail, l'image reste en place au mieux.
        assert_eq!(initial_place(640, 360, Some((-2560, -1440)), work, 1.0).unwrap()[..2], [-2560, -1440]);
        // Plein écran 2560×1440 : ne tient pas avec la barre des tâches → réduite et centrée.
        let p = initial_place(2560, 1440, Some((-2560, -1440)), work, 1.0).unwrap();
        assert!(p[2] <= 2560 && p[3] <= 1400);
        assert_eq!(p[0], -2560 + (2560 - p[2]) / 2);
        // Sans origine (historique restauré) : centrée.
        let c = initial_place(400, 300, None, (0, 0, 1920, 1040), 1.0).unwrap();
        assert_eq!(c, [(1920 - 424) / 2, (1040 - 324) / 2, 424, 324]);
        assert!(initial_place(10, 10, None, (0, 0, 10, 10), 1.0).is_err());
    }
    #[test]
    fn nudge_is_physical_and_preserves_negative_monitor_origins() {
        let p = tauri::PhysicalPosition::new(-1920,-200);
        assert_eq!(nudge(p,"left",false).unwrap(), tauri::PhysicalPosition::new(-1921,-200));
        assert_eq!(nudge(p,"down",true).unwrap(), tauri::PhysicalPosition::new(-1920,-190));
        for dpi in [1.0,1.25,1.5,2.0] {
            let next=nudge(p,"right",false).unwrap();
            let logical: tauri::LogicalPosition<f64> = next.to_logical(dpi);
            assert_eq!(logical.x, -1919.0/dpi);
            assert_eq!(logical.to_physical::<i32>(dpi), next);
        }
        assert!(nudge(p,"foreign",false).is_err());
        assert!(nudge(tauri::PhysicalPosition::new(i32::MAX,0),"right",false).is_err());
        assert!(nudge(tauri::PhysicalPosition::new(0,i32::MIN),"up",true).is_err());
    }
}

