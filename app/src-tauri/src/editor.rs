//! Fenêtre de l'éditeur (étape 6).
//!
//! L'éditeur tourne dans un processus WebView distinct, avec processus GPU séparé : c'est ce qui rend l'édition
//! fluide sur une image 4K (avec le GPU intégré au processus, comme pour les overlays, on tombe à 30 images/s).
//! Créer ce processus coûte ~350 ms ; une fenêtre d'éditeur cachée est donc préparée dès qu'une capture arrive
//! dans la pile d'accès rapide, et détruite quand la pile se vide sans éditeur ouvert : la mémoire au repos
//! n'est pas concernée.
use crate::screen;
use serde_json::json;
use std::{collections::HashMap, sync::Mutex, time::Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

struct Opening {
    started: Instant,
    request_started: Instant,
    snapshot_ms: f64,
    capture_id: u64,
    pooled: bool,
}

#[derive(Default)]
pub struct EditorState {
    /// Heure de la demande d'ouverture, par fenêtre : mesure « Annoter -> éditeur prêt ».
    opening: Mutex<HashMap<String, Opening>>,
    /// Fenêtre préparée, cachée, pas encore attribuée à une capture.
    pool: Mutex<Option<String>>,
    /// Capture -> fenêtre d'éditeur.
    by_id: Mutex<HashMap<u64, String>>,
    seq: Mutex<u64>,
}

const EDITOR_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Conservative quit policy: never bypass the per-editor save/cancel guard.
pub fn request_quit(app:&AppHandle){
    let pool=app.state::<EditorState>().pool.lock().unwrap().clone();
    let open=app.webview_windows().keys().any(|l|l.starts_with("editor-")&&Some(l)!=pool.as_ref());
    if !open{app.exit(0);return;}
    std::thread::spawn(||{
        rfd::MessageDialog::new().set_title("Projets ouverts").set_description("Fermez les éditeurs en enregistrant ou en abandonnant leurs modifications, puis choisissez à nouveau Quitter PromptShot.").show();
    });
}

fn editor_data_dir(app: &AppHandle) -> std::path::PathBuf {
    app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir()).join("EditorWebView")
}

pub(crate) fn create(app: &AppHandle) -> Result<String, String> {
    let st = app.state::<EditorState>();
    let l = { let mut s = st.seq.lock().unwrap(); *s += 1; format!("editor-{}", *s) };
    WebviewWindowBuilder::new(app, &l, WebviewUrl::App("index.html?w=editor".into()))
        .title("PromptShot — éditeur")
        .decorations(false)
        .shadow(true)
        .resizable(true)
        // Windows HTML5 File drops must reach the editor's local FileReader path.
        .disable_drag_drop_handler()
        .visible(false)
        .min_inner_size(720.0, 480.0)
        .additional_browser_args(EDITOR_ARGS)
        .data_directory(editor_data_dir(app))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(l)
}

/// Prépare une fenêtre d'éditeur cachée (sans effet si une est déjà prête).
pub fn prewarm(app: &AppHandle) {
    let st = app.state::<EditorState>();
    let mut pool = st.pool.lock().unwrap();
    if pool.as_ref().is_some_and(|l| app.get_webview_window(l).is_some()) { return; }
    *pool = create(app).ok();
}

/// La pile est vide : la fenêtre préparée est libérée.
pub fn release_pool(app: &AppHandle) {
    let l = app.state::<EditorState>().pool.lock().unwrap().take();
    if let Some(w) = l.and_then(|l| app.get_webview_window(&l)) { let _ = w.destroy(); }
}

pub fn open(app: &AppHandle, id: u64) -> Result<(), String> {
    let request_started = Instant::now();
    let st = app.state::<EditorState>();
    let existing = st.by_id.lock().unwrap().get(&id).cloned();
    if let Some(w) = existing.and_then(|l| app.get_webview_window(&l)) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    // Une seule copie des octets à l'ouverture ; les réouvertures partagent le snapshot.
    // Le conserver localement avant de créer la fenêtre protège aussi de l'éviction concurrente.
    let quick = app.state::<crate::quick::QuickState>();
    let snapshot = quick.editor_snapshot(id).ok_or("capture introuvable")?;
    let snapshot_ms=request_started.elapsed().as_secs_f64()*1000.0;
    let t = Instant::now();
    let pooled = st.pool.lock().unwrap().take().filter(|l| app.get_webview_window(l).is_some());
    let used_pool=pooled.is_some();
    let l = match pooled { Some(l) => l, None => create(app)? };
    {
        // Sérialise l'attribution avec Destroyed/forget, sans création ni destruction sous verrou.
        let mut owners = st.by_id.lock().unwrap();
        if app.get_webview_window(&l).is_none() { return Err("fenêtre absente".into()); }
        quick.pin_editor(&l, snapshot);
        st.opening.lock().unwrap().insert(l.clone(), Opening { started:t,request_started,snapshot_ms,capture_id:id,pooled:used_pool });
        owners.insert(id, l.clone());
    }
    // La page reçoit la capture à afficher ; si elle n'est pas encore chargée, elle la demandera par
    // editor_pending au démarrage.
    if let Err(e) = app.emit_to(&l, "editor-load", id) {
        forget(app, &l);
        if let Some(w) = app.get_webview_window(&l) { let _ = w.destroy(); }
        return Err(e.to_string());
    }
    Ok(())
}

/// Au chargement de la page : capture déjà attribuée à cette fenêtre (aucune si elle est en réserve).
pub(crate) fn prepare_project(app: &AppHandle, label: &str) {
    let now=Instant::now();
    app.state::<EditorState>().opening.lock().unwrap().insert(label.into(),Opening{started:now,request_started:now,snapshot_ms:0.0,capture_id:0,pooled:false});
}
#[tauri::command]
pub fn editor_pending(app: AppHandle, window: tauri::WebviewWindow) -> Option<serde_json::Value> {
    if let Some(project)=crate::project::pending(&app,window.label()){return Some(project);}
    let st = app.state::<EditorState>();
    let r = st.by_id.lock().unwrap().iter().find(|(_, l)| *l == window.label()).map(|(id, _)| *id);
    r.map(|id|json!(id))
}

/// Fenêtre fermée : on oublie son attribution.
pub fn forget(app: &AppHandle, label: &str) {
    crate::project::forget(app,label);
    let st = app.state::<EditorState>();
    let mut owners = st.by_id.lock().unwrap();
    owners.retain(|_, l| l != label);
    app.state::<crate::quick::QuickState>().forget_editor(label);
    st.opening.lock().unwrap().remove(label);
    drop(owners);
    let mut pool = st.pool.lock().unwrap();
    if pool.as_deref() == Some(label) { *pool = None; }
}

/// La page a dessiné l'image : la fenêtre est placée (80 % de la zone de travail de l'écran du curseur,
/// centrée), montrée et activée.
#[tauri::command]
pub fn editor_ready(app: AppHandle, window: tauri::WebviewWindow, marks: Option<serde_json::Value>) -> Result<(), String> {
    let t = app.state::<EditorState>().opening.lock().unwrap().remove(window.label());
    let Some(opening) = t else { let _ = window.set_focus(); return Ok(()); };
    let t=opening.started;
    let page_ready_ms=t.elapsed().as_secs_f64()*1000.0;
    let mons = screen::monitors();
    let (cx, cy) = screen::cursor();
    let m = mons.iter().find(|m| m.contains(cx, cy)).or_else(|| mons.iter().find(|m| m.primary)).cloned()
        .ok_or("aucun écran")?;
    let (wl, wt, wr, wb) = screen::work_area(&m);
    let (w, h) = (((wr - wl) as f64 * 0.8) as i32, ((wb - wt) as f64 * 0.8) as i32);
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as _;
    screen::place_rect(hwnd, wl + (wr - wl - w) / 2, wt + (wb - wt - h) / 2, w, h, true);
    let placed_ms=t.elapsed().as_secs_f64()*1000.0;
    // Fenêtre normale (pas « toujours au-dessus ») : place_rect l'a mise au premier plan.
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
    let topmost_cleared_ms=t.elapsed().as_secs_f64()*1000.0;
    screen::force_foreground(hwnd);
    let foreground_ms=t.elapsed().as_secs_f64()*1000.0;
    let _ = window.set_focus();
    crate::capture::test_hook_pub("editor_open.json", &json!({
        "label": window.label(), "page_marks_ms": marks, "page_ready_ms":page_ready_ms,"placed_ms":placed_ms,
        "capture_id":opening.capture_id,"used_pool":opening.pooled,"snapshot_ms":opening.snapshot_ms,
        "topmost_cleared_ms":topmost_cleared_ms,"foreground_ms":foreground_ms,
        "request_ms":opening.request_started.elapsed().as_secs_f64()*1000.0,
        "open_ms": (t.elapsed().as_secs_f64() * 10000.0).round() / 10.0,
    }));
    Ok(())
}

/// État publié par l'éditeur pour les bancs de test (seulement si PROMPTSHOT_TEST_OUT est défini) :
/// on y ajoute l'origine de la zone cliente et l'échelle, pour convertir en pixels physiques absolus.
#[tauri::command]
pub fn editor_report(window: tauri::WebviewWindow, data: serde_json::Value) {
    if std::env::var("PROMPTSHOT_TEST_OUT").is_err() { return; }
    let pos = window.inner_position().map(|p| (p.x, p.y)).unwrap_or((0, 0));
    let scale = window.scale_factor().unwrap_or(1.0);
    crate::capture::test_hook_pub("editor.json", &json!({ "client": [pos.0, pos.1], "scale": scale, "page": data }));
}
