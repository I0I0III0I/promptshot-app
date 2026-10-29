//! Session de capture de zone : gel, fenêtres figées, overlays de sélection, découpe.
use crate::{flow, frozen, screen::{self, Frame, Monitor}};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::BTreeMap, sync::Mutex, time::{Instant, SystemTime}};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
pub struct Rect { pub x: i32, pub y: i32, pub w: i32, pub h: i32 }

/// Dernière capture, en mémoire (le Quick Access Overlay s'en servira à l'étape 5).
pub struct Capture { pub png: Vec<u8>, pub rect: Rect, pub at: SystemTime }

struct Session {
    frames: Vec<Frame>,
    t0: Instant,
    timings: BTreeMap<String, f64>,
    painted: Vec<serde_json::Value>,
    /// Écran du curseur : son overlay reçoit le clavier.
    active: usize,
}

#[derive(Default)]
pub struct CaptureState {
    session: Mutex<Option<Session>>,
    /// Écrans pour lesquels les overlays ont été préparés.
    overlays: Mutex<Vec<Monitor>>,
    pub last: Mutex<Option<Capture>>,
}

/// Trace de diagnostic (seulement si PROMPTSHOT_TEST_OUT est défini).
pub fn trace(msg: &str) {
    if let Ok(dir) = std::env::var("PROMPTSHOT_TEST_OUT") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(std::path::Path::new(&dir).join("trace.log")) {
            let _ = writeln!(f, "{:?} {msg}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis());
        }
    }
}

/// Mémoire des overlays cachés (cahier des charges §4 : < 150 Mo au repos). WebView2 réduit sa
/// mémoire en niveau « bas » (pages et caches déchargés) ; on repasse en « normal » avant d'afficher.
fn webview_memory(w: &tauri::WebviewWindow, low: bool) {
    let _ = w.with_webview(move |wv| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use windows_core::Interface;
        if let Ok(core) = wv.controller().CoreWebView2() {
            if let Ok(c19) = core.cast::<ICoreWebView2_19>() {
                let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
                let _ = c19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

fn ms(t0: Instant) -> f64 { (t0.elapsed().as_secs_f64() * 10_000.0).round() / 10.0 }
fn label(i: usize) -> String { format!("overlay-{i}") }

/// Crée (ou recrée si la configuration des écrans a changé) un overlay transparent caché par écran.
pub fn prepare_overlays(app: &AppHandle, mons: &[Monitor]) -> tauri::Result<()> {
    trace("prepare_overlays: début");
    let st = app.state::<CaptureState>();
    {
        // Verrou relâché AVANT de créer les fenêtres : leurs pages appellent overlay_monitor pendant la
        // création, sur ce même fil principal (sinon interblocage).
        let mut cur = st.overlays.lock().unwrap();
        if *cur == mons { return Ok(()); }
        *cur = mons.to_vec();
    }
    for (l, w) in app.webview_windows() { if l.starts_with("overlay-") { let _ = w.destroy(); } }
    for m in mons {
        let w = WebviewWindowBuilder::new(app, label(m.index), WebviewUrl::App(format!("index.html?w=overlay&i={}", m.index).into()))
            .title("PromptShot — sélection")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            // Mêmes arguments que la fenêtre hub (tauri.conf.json) : toutes les WebView partagent un
            // seul environnement WebView2, qui exige des arguments identiques.
            .additional_browser_args(crate::WEBVIEW_ARGS)
            .build()?;
        trace(&format!("overlay {} construit", m.index));
        screen::place(w.hwnd()?.0 as _, m, false);
        webview_memory(&w, true);
        trace(&format!("overlay {} placé", m.index));
    }
    Ok(())
}

/// Déclenche une capture de zone. `delay_ms` laisse par exemple le menu de notification disparaître.
pub fn trigger(app: &AppHandle, delay_ms: u64) {
    trace("trigger");
    let t0 = Instant::now();
    let a = app.clone();
    std::thread::spawn(move || {
        if delay_ms > 0 { std::thread::sleep(std::time::Duration::from_millis(delay_ms)); }
        let b = a.clone();
        let _ = a.run_on_main_thread(move || begin_area(&b, t0));
    });
}

fn begin_area(app: &AppHandle, t0: Instant) {
    trace("begin_area");
    let st = app.state::<CaptureState>();
    if st.session.lock().unwrap().is_some() { return; } // raccourci ignoré pendant une capture
    let mut timings = BTreeMap::new();
    timings.insert("file_attente_ms".into(), ms(t0));
    let mons = screen::monitors();
    // 1. Gel : copie de chaque écran, avant tout changement visible.
    let frames: Vec<Frame> = mons.iter().map(Frame::grab).collect();
    timings.insert("gel_ms".into(), ms(t0));
    // 2. Image figée affichée par des fenêtres natives : c'est « l'écran figé » perçu.
    frozen::show(&frames);
    timings.insert("ecran_fige_ms".into(), ms(t0));
    *st.session.lock().unwrap() = Some(Session { frames, t0, timings, painted: vec![], active: 0 });
    // 3. Interface de sélection au-dessus.
    if let Err(e) = prepare_overlays(app, &mons) { eprintln!("overlays : {e}"); }
    let (cx, cy) = screen::cursor();
    let active = mons.iter().position(|m| m.contains(cx, cy)).unwrap_or(0);
    for m in &mons {
        if let Some(w) = app.get_webview_window(&label(m.index)) {
            webview_memory(&w, false);
            if let Ok(h) = w.hwnd() {
                screen::place(h.0 as _, m, true);
                if screen::window_rect(h.0 as _) != (m.x, m.y, m.w, m.h) { screen::place(h.0 as _, m, true); }
            }
        }
    }
    let _ = app.emit("capture-start", json!({ "active": active }));
    if let Some(s) = st.session.lock().unwrap().as_mut() { s.timings.insert("overlays_affiches_ms".into(), ms(t0)); }
    if let Some(s) = st.session.lock().unwrap().as_mut() { s.active = active; }
    flow(app, json!({ "type": "START", "mode": "area" }));
}

fn end_session(app: &AppHandle) -> Option<Session> {
    let st = app.state::<CaptureState>();
    for (l, w) in app.webview_windows() {
        if l.starts_with("overlay-") {
            if let Ok(h) = w.hwnd() { screen::hide(h.0 as _); }
            webview_memory(&w, true);
        }
    }
    frozen::close_all();
    let s = st.session.lock().unwrap().take();
    s
}

#[tauri::command]
pub fn overlay_monitor(index: usize, st: State<'_, CaptureState>) -> Option<Monitor> {
    st.overlays.lock().unwrap().get(index).cloned()
}

/// Premier rendu de l'overlay après « capture-start » (mesure + vérification de la couverture).
#[tauri::command]
pub fn overlay_painted(app: AppHandle, index: usize, dpr: f64, inner_w: f64, inner_h: f64, st: State<'_, CaptureState>) {
    let mon = st.overlays.lock().unwrap().get(index).cloned();
    let mut g = st.session.lock().unwrap();
    let Some(s) = g.as_mut() else { return };
    let rect = app.get_webview_window(&label(index)).and_then(|w| w.hwnd().ok()).map(|h| screen::window_rect(h.0 as _));
    let covers = mon.as_ref().map(|m| {
        rect == Some((m.x, m.y, m.w, m.h)) && (inner_w * dpr).round() as i32 == m.w && (inner_h * dpr).round() as i32 == m.h
    }).unwrap_or(false);
    s.painted.push(json!({ "index": index, "dpr": dpr, "window_rect": rect, "covers_monitor": covers, "ms": ms(s.t0) }));
    if s.painted.len() == s.frames.len() {
        s.timings.insert("selection_prete_ms".into(), ms(s.t0));
        // Clavier (Échap, Entrée, flèches, Maj, Espace) sur l'overlay de l'écran du curseur, sans clic préalable.
        // Après l'affichage : l'activation bloque le fil principal ~100 ms sans rien changer à l'écran.
        let active = s.active;
        drop(g);
        let fg = app.get_webview_window(&label(active)).map(|w| {
            let ok = w.hwnd().map(|h| screen::force_foreground(h.0 as _)).unwrap_or(false);
            let _ = w.set_focus();
            ok
        }).unwrap_or(false);
        let mut g = st.session.lock().unwrap();
        let Some(s) = g.as_mut() else { return };
        s.timings.insert("clavier_obtenu".into(), if fg { 1.0 } else { 0.0 });
        s.timings.insert("clavier_ms".into(), ms(s.t0));
        test_hook(&app, "ready.json", &json!({ "timings": s.timings, "overlays": s.painted }));
    }
}

/// Côté de la grille de la loupe (design « Zone + loupe » : 11 × 11 pixels).
pub const LOUPE: i32 = 11;

/// Pixels de l'image FIGÉE autour du pixel (x, y) local à l'écran : 121 couleurs 0xRRGGBB, -1 hors écran.
#[tauri::command]
pub fn magnifier(app: AppHandle, index: usize, x: i32, y: i32, st: State<'_, CaptureState>) -> Vec<i32> {
    let g = st.session.lock().unwrap();
    let Some(f) = g.as_ref().and_then(|s| s.frames.get(index)) else { return vec![] };
    let m = &f.mon;
    let r = LOUPE / 2;
    let (x0, y0) = ((x - r).max(0), (y - r).max(0));
    let (x1, y1) = ((x + r + 1).min(m.w), (y + r + 1).min(m.h));
    let mut out = vec![-1i32; (LOUPE * LOUPE) as usize];
    if x1 > x0 && y1 > y0 {
        let px = f.read(x0, y0, x1 - x0, y1 - y0);
        for yy in y0..y1 {
            for xx in x0..x1 {
                let i = (((yy - y0) * (x1 - x0) + (xx - x0)) * 4) as usize;
                let rgb = ((px[i + 2] as i32) << 16) | ((px[i + 1] as i32) << 8) | px[i] as i32;
                out[((yy - y + r) * LOUPE + (xx - x + r)) as usize] = rgb;
            }
        }
    }
    let (mx, my) = (m.x, m.y);
    drop(g);
    test_hook(&app, "loupe.json", &json!({ "index": index, "x": x, "y": y, "abs": [x + mx, y + my], "grid": out }));
    out
}

#[tauri::command]
pub fn finish_area(app: AppHandle, index: usize, rect: Rect, st: State<'_, CaptureState>) -> Result<(), String> {
    let (pixels, mon, timings, painted) = {
        let g = st.session.lock().unwrap();
        let s = g.as_ref().ok_or("aucune capture en cours")?;
        let f = s.frames.get(index).ok_or("écran inconnu")?;
        let m = &f.mon;
        let (lx, ly) = (rect.x - m.x, rect.y - m.y);
        if lx < 0 || ly < 0 || rect.w <= 0 || rect.h <= 0 || lx + rect.w > m.w || ly + rect.h > m.h {
            return Err(format!("zone hors écran : {rect:?}"));
        }
        (f.read(lx, ly, rect.w, rect.h), m.clone(), s.timings.clone(), s.painted.clone())
    };
    end_session(&app);
    flow(&app, json!({ "type": "CONFIRM" }));
    // Encodage hors du fil principal.
    let app2 = app.clone();
    std::thread::spawn(move || {
        let png = screen::png(rect.w as u32, rect.h as u32, &pixels);
        test_hook(&app2, "capture.png", &png);
        test_hook(&app2, "result.json", &json!({
            "rect": rect, "monitor": mon, "monitors": screen::monitors(), "timings": timings, "overlays": painted,
        }));
        *app2.state::<CaptureState>().last.lock().unwrap() = Some(Capture { png, rect, at: SystemTime::now() });
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_capture(app: AppHandle) {
    if end_session(&app).is_some() { flow(&app, json!({ "type": "CANCEL" })); }
}

/// Sorties de test, actives seulement si la variable PROMPTSHOT_TEST_OUT désigne un dossier.
fn test_hook<T: TestOut + ?Sized>(_app: &AppHandle, name: &str, data: &T) {
    if let Ok(dir) = std::env::var("PROMPTSHOT_TEST_OUT") {
        let p = std::path::Path::new(&dir);
        let _ = std::fs::create_dir_all(p);
        let tmp = p.join(format!("{name}.tmp"));
        if std::fs::write(&tmp, data.bytes()).is_ok() { let _ = std::fs::rename(&tmp, p.join(name)); }
    }
}
trait TestOut { fn bytes(&self) -> Vec<u8>; }
impl TestOut for serde_json::Value { fn bytes(&self) -> Vec<u8> { serde_json::to_vec_pretty(self).unwrap() } }
impl TestOut for Vec<u8> { fn bytes(&self) -> Vec<u8> { self.clone() } }
