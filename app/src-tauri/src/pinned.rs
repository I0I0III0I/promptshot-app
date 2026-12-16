//! F01: an independent window owns an immutable Quick snapshot, never a card ID URL.
use crate::quick::{EditorSnapshot, QuickState};

use base64::Engine;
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
        Err(e) => { pins.forget(&label); return Err(format!("création de la flottante : {e}")); }
    };
    if pins.original(&label).is_none() {
        let _ = win.destroy();
        return Err("flottante fermée pendant l’ouverture".into());
    }

    if let Err(e) = win.show() {
        // Destroyed is authoritative. If OS destruction also fails, keep ownership
        // for the still-existing window rather than releasing its image early.
        let cleanup = win.destroy().err();
        return Err(format!("affichage de la flottante : {e}; fermeture : {cleanup:?}"));
    }
    Ok(()) // Quick, history, project and export state are deliberately untouched.
}

#[tauri::command]
pub fn pinned_read(window: WebviewWindow, st: State<'_, PinnedState>) -> Result<String, String> {
    // Caller identity is injected by Tauri, not an arbitrary label/ID argument.
    let png = st.original(window.label()).ok_or("aucun original attribué à cette fenêtre")?;
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png.as_slice())))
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
}

// 100% is the F01 640×480 logical client, not source-pixel zoom.
// Read the caller's current native scale on EVERY resize (never renderer DPR).
fn display_size(percent: u32, scale: f64) -> Result<tauri::PhysicalSize<u32>, String> {
    if !(50..=150).contains(&percent) || percent % 10 != 0 {
        return Err("taille attendue : 50 à 150 %, pas de 10".into());
    }
    if !scale.is_finite() || !(0.5..=8.0).contains(&scale) {
        return Err("échelle DPI invalide".into());
    }
    Ok(tauri::LogicalSize::new(640.0 * percent as f64 / 100.0, 480.0 * percent as f64 / 100.0).to_physical(scale))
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
    if st.original(window.label()).is_none() { return Err("flottante non attribuée".into()); }
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    window.set_size(display_size(percent, scale)?).map_err(|e| e.to_string())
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
    #[test]
    fn size_is_logical_and_converted_at_current_dpi() {
        for (dpi, expected) in [(1.0, (640,480)), (1.25,(800,600)), (1.5,(960,720)), (2.0,(1280,960))] {
            let size = display_size(100, dpi).unwrap();
            assert_eq!((size.width,size.height), expected);
        }
        assert_eq!(display_size(50, 2.0).unwrap(), tauri::PhysicalSize::new(640,480));
        assert_eq!(display_size(150, 1.0).unwrap(), tauri::PhysicalSize::new(960,720));
        for percent in [0,49,51,151,u32::MAX] { assert!(display_size(percent,1.0).is_err()); }
        for dpi in [0.0,-1.0,f64::NAN,f64::INFINITY] { assert!(display_size(100,dpi).is_err()); }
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

