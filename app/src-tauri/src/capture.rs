//! Sessions de capture : zone, fenêtre, plein écran, minuteur (gel, fenêtres figées, overlays, découpe).
use crate::{flow, frozen, screen::{self, Frame, Monitor}};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::BTreeMap, sync::{Mutex, atomic::{AtomicU64, Ordering}}, time::Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

#[path = "scroll_stitch.rs"] mod scroll_stitch;
#[path = "scroll_session.rs"] mod scroll_session;
#[path = "scroll_codec.rs"] mod scroll_codec;
#[path = "scroll_gdi.rs"] mod scroll_gdi;
#[path = "scroll_capture.rs"] mod scroll_capture;
#[path = "scroll_auto.rs"] mod scroll_auto;
#[path = "scroll_clock.rs"] mod scroll_clock;

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
pub struct Rect { pub x: i32, pub y: i32, pub w: i32, pub h: i32 }

/// Chosen once before live acquisition; missing legacy input means vertical.
#[derive(Clone, Copy, Default, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ScrollAxis { #[default] Vertical, Horizontal }
impl ScrollAxis {
    fn stitch_axis(self) -> scroll_stitch::Axis {
        match self {
            Self::Vertical => scroll_stitch::Axis::Vertical,
            Self::Horizontal => scroll_stitch::Axis::Horizontal,
        }
    }
}

#[cfg(test)]
mod scroll_axis_tests {
    use super::*;
    #[test]
    fn typed_wire_axis_defaults_vertical_and_rejects_unknown_values() {
        assert_eq!(ScrollAxis::default(), ScrollAxis::Vertical);
        for (wire, axis, core) in [
            ("vertical", ScrollAxis::Vertical, scroll_stitch::Axis::Vertical),
            ("horizontal", ScrollAxis::Horizontal, scroll_stitch::Axis::Horizontal),
        ] {
            assert_eq!(serde_json::from_value::<ScrollAxis>(json!(wire)).unwrap(), axis);
            assert_eq!(serde_json::to_value(axis).unwrap(), json!(wire));
            assert_eq!(axis.stitch_axis(), core);
        }
        for wire in [json!("diagonal"), json!("Horizontal"), json!(1), json!(null)] {
            assert!(serde_json::from_value::<ScrollAxis>(wire).is_err());
        }
        #[derive(Deserialize)]
        struct Input { axis: Option<ScrollAxis> }
        for wire in [json!({}), json!({"axis":null})] {
            assert_eq!(serde_json::from_value::<Input>(wire).unwrap().axis.unwrap_or_default(), ScrollAxis::Vertical);
        }
    }
    #[test]
    fn both_axes_keep_exact_final_png_dimensions_and_pixels() {
        for axis in [ScrollAxis::Vertical, ScrollAxis::Horizontal] {
            let frame = |offset: usize, w: usize, h: usize| -> Vec<u8> {
                (0..h).flat_map(|y| (0..w).flat_map(move |x| {
                    let (x,y) = if axis == ScrollAxis::Horizontal {(x+offset,y)} else {(x,y+offset)};
                    [x as u8,y as u8,(x*17+y*31) as u8]
                })).collect()
            };
            let mut session = scroll_session::Manual::with_axis(axis.stitch_axis(),8,8,&frame(0,8,8)).unwrap();
            session.push(&frame(3,8,8)).unwrap();
            let raster = session.finish().unwrap();
            let (w,h) = if axis == ScrollAxis::Horizontal {(11,8)} else {(8,11)};
            assert_eq!((raster.width,raster.height),(w,h));
            let expected = frame(0,w,h);
            let (png,thumb) = scroll_codec::encode_delivery(raster).unwrap();
            let mut decoder = png::Decoder::new(std::io::Cursor::new(png)).read_info().unwrap();
            let mut decoded = vec![0;decoder.output_buffer_size()];
            let info = decoder.next_frame(&mut decoded).unwrap();
            assert_eq!((info.width as usize, info.height as usize),(w,h));
            assert_eq!(decoded,expected);
            let mut decoder = png::Decoder::new(std::io::Cursor::new(thumb)).read_info().unwrap();
            let mut decoded = vec![0;decoder.output_buffer_size()];
            let info = decoder.next_frame(&mut decoded).unwrap();
            assert_eq!((info.width as usize,info.height as usize),(w,h));
            assert_eq!(decoded,expected);
        }
    }
}

/// Modes de capture de la V1 (cahier des charges §3).
#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode { Area, Window, Screen, Timer, Scroll }

impl Mode {
    pub fn parse(s: &str) -> Option<Mode> {
        match s { "area" => Some(Mode::Area), "window" => Some(Mode::Window), "screen" => Some(Mode::Screen), "timer" => Some(Mode::Timer), "scroll" => Some(Mode::Scroll), _ => None }
    }
}

/// Mode initial du tout-en-un (S3) : le menu de notification ouvre directement « Défilement »
/// ou « Copier du texte » (Texte, puis copie directe dans le presse-papiers).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AioStart { Area, Scroll, Text }

impl AioStart {
    /// Champs ajoutés au « capture-start » : mode présélectionné et copie directe du texte.
    pub(crate) fn payload(self, payload: &mut serde_json::Value) {
        match self {
            AioStart::Area => {}
            AioStart::Scroll => payload["initialMode"] = json!("scroll"),
            AioStart::Text => { payload["initialMode"] = json!("ocr"); payload["copyText"] = json!(true); }
        }
    }
}

/// One immutable preferences snapshot per capture; shared by every monitor's overlay.
pub(crate) fn start_payload(mode: Mode, active: usize, windows: serde_json::Value, settings: &crate::settings::Settings) -> serde_json::Value {
    json!({ "mode": mode, "active": active, "windows": windows,
        "seconds": settings.timer_seconds,
        "showMagnifier": settings.show_magnifier, "showCrosshair": settings.show_crosshair })
}


struct Session {
    frames: Vec<Frame>,
    t0: Instant,
    timings: BTreeMap<String, f64>,
    painted: Vec<serde_json::Value>,
    /// Écran du curseur : son overlay reçoit le clavier.
    active: usize,
    mode: Mode,
    all_in_one: bool,
    /// S3 : « Copier du texte » (OCR direct vers le presse-papiers).
    copy_text: bool,
    /// Bound to these exact frames, zero until capture-start is published.
    ocr_generation: u64,
    timer_seconds: u32,
    timer_pending: bool,
    timer_monitor: Option<Monitor>,
    /// C6 : zone ABSOLUE capturée en direct à la fin du minuteur (sinon tout l'écran du minuteur).
    timer_rect: Option<Rect>,
    /// C6 : minuteur en mode Fenêtre — à la fin du compte, la fenêtre sous le curseur
    /// (avec ses menus ouverts) est capturée en direct ; la carte du compte reste compacte.
    timer_window: bool,
    /// Nombre d'overlays dont on attend le premier rendu.
    expect_paint: usize,
    /// Fenêtres capturables (mode fenêtre), dans l'ordre d'empilement, au moment du gel.
    windows: Vec<screen::WinInfo>,
    window_targets: Vec<crate::window_wgc::Target>,
}

#[derive(Default)]
pub struct CaptureState {
    gui_thread: Mutex<Option<std::thread::ThreadId>>,
    scroll: Mutex<Option<scroll_capture::Live>>,
    session: Mutex<Option<Session>>,
    selection_id: AtomicU64,
    selection_ui: Mutex<Option<serde_json::Value>>,
    selection_revision: AtomicU64,
    window_hud: Mutex<Option<(u64, u64, String)>>,
    transparent: Mutex<crate::window_wgc::Requests>,
    /// Écrans pour lesquels les overlays ont été préparés.
    overlays: Mutex<Vec<Monitor>>,
}

/// Trace de diagnostic (seulement si PROMPTSHOT_TEST_OUT est défini).
pub fn trace(msg: &str) {
    if let Ok(dir) = crate::qa::var("PROMPTSHOT_TEST_OUT") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(std::path::Path::new(&dir).join("trace.log")) {
            let _ = writeln!(f, "{:?} {msg}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis());
        }
    }
}

/// Mémoire des overlays cachés (cahier des charges §4 : < 150 Mo au repos). WebView2 réduit sa
/// mémoire en niveau « bas » (pages et caches déchargés) ; on repasse en « normal » avant d'afficher.
pub(crate) fn webview_memory(w: &tauri::WebviewWindow, low: bool) {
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

fn emit_start(app: &AppHandle, mut payload: serde_json::Value) {
    // String identity stays exact across the native/JavaScript boundary.
    let id = app.state::<CaptureState>().selection_id.fetch_add(1, Ordering::SeqCst) + 1;
    *app.state::<CaptureState>().selection_ui.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    if let Some(s) = app.state::<CaptureState>().session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() { s.ocr_generation = id; }
    payload["sessionId"] = json!(id.to_string());
    crate::logging::check("événement « capture-start »", app.emit("capture-start", payload));
}

/// Crée (ou recrée si la configuration des écrans a changé) un overlay transparent caché par écran.
pub fn prepare_overlays(app: &AppHandle, mons: &[Monitor]) -> tauri::Result<()> {
    trace("prepare_overlays: début");
    let st = app.state::<CaptureState>();
    {
        // Verrou relâché AVANT de créer les fenêtres : leurs pages appellent overlay_monitor pendant la
        // création, sur ce même fil principal (sinon interblocage).
        let mut cur = st.overlays.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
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

/// Déclenche une capture. `delay_ms` laisse par exemple le menu de notification disparaître.
/// « Défilante » ouvre le tout-en-un réglé sur Défilement (S3).
pub fn trigger(app: &AppHandle, mode: Mode, delay_ms: u64) {
    match mode {
        Mode::Scroll => trigger_all_in_one_with(app, AioStart::Scroll, delay_ms),
        // Direct Zone uses the same bounded shared selection domain as the shortcut.
        _ => trigger_entry(app, mode, delay_ms, mode == Mode::Area, AioStart::Area),
    }
}

/// Reuses the existing configurable shortcut; V1 direct entry points remain unchanged.
pub fn trigger_all_in_one(app: &AppHandle, delay_ms: u64) {
    trigger_all_in_one_with(app, AioStart::Area, delay_ms);
}

/// Tout-en-un ouvert sur un mode précis (S3 : Défilement, Copier du texte).
pub fn trigger_all_in_one_with(app: &AppHandle, start: AioStart, delay_ms: u64) {
    trigger_entry(app, Mode::Area, delay_ms, true, start);
}

fn trigger_entry(app: &AppHandle, mode: Mode, delay_ms: u64, all_in_one: bool, start: AioStart) {
    trace("trigger");
    let t0 = Instant::now();
    let a = app.clone();
    std::thread::spawn(move || {
        if delay_ms > 0 { std::thread::sleep(std::time::Duration::from_millis(delay_ms)); }
        let b = a.clone();
        crate::logging::check("capture : démarrage non posté sur le fil principal", a.run_on_main_thread(move || begin(&b, mode, t0, all_in_one, start)));
    });
}

fn active_monitor(mons: &[Monitor]) -> usize {
    let (cx, cy) = screen::cursor();
    mons.iter().position(|m| m.contains(cx, cy)).unwrap_or_else(|| mons.iter().position(|m| m.primary).unwrap_or(0))
}

pub fn active(app: &AppHandle) -> bool {
    let st=app.state::<CaptureState>();
    let selecting=st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some();
    selecting || st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() || scroll_capture::worker_busy()
}

fn begin(app: &AppHandle, mode: Mode, t0: Instant, all_in_one: bool, start: AioStart) {
    if crate::palette::active() { return; }
    trace("begin");
    let st = app.state::<CaptureState>();
    if st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() { return; } // raccourci ignoré pendant une capture
    *st.gui_thread.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(std::thread::current().id());
    if st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() || scroll_capture::worker_busy() { return; }
    if st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).busy() { return; }
    let settings = crate::settings::snapshot(app);
    let mut timings = BTreeMap::new();
    timings.insert("file_attente_ms".into(), ms(t0));
    let mons = screen::monitors();
    let active = active_monitor(&mons);
    match mode {
        Mode::Scroll => begin(app, Mode::Area, t0, true, AioStart::Scroll),
        Mode::Screen => {
            // Plein écran immédiat : l'écran du curseur, sans interface.
            let f = Frame::grab(&mons[active]);
            timings.insert("gel_ms".into(), ms(t0));
            let m = f.mon.clone();
            let rect = Rect { x: m.x, y: m.y, w: m.w, h: m.h };
            let px = match f.read(0, 0, m.w, m.h) {
                Ok(px) => px,
                Err(e) => { log::error!("capture plein écran : {e}"); return; }
            };
            flow(app, json!({ "type": "START", "mode": "screen" }));
            deliver(app, Mode::Screen, rect, px, timings);
        }
        Mode::Timer => {
            // Compte à rebours sur l'écran du curseur ; l'écran n'est PAS figé (on capture ce qui se passe à la fin).
            *st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Session {
                frames: vec![], t0, timings, painted: vec![], active, mode, all_in_one: false, copy_text: false, ocr_generation: 0, timer_seconds: settings.timer_seconds, timer_pending: false, timer_monitor: Some(mons[active].clone()), timer_rect: None, timer_window: false, expect_paint: 1, windows: vec![], window_targets: vec![],
            });
            if let Err(e) = prepare_overlays(app, &mons) { log::warn!("overlays : {e}"); }
            show_overlay(app, &mons[active]);
            emit_start(app, start_payload(mode, active, json!([]), &settings));
            flow(app, json!({ "type": "START", "mode": "screen", "withTimer": true }));
        }
        Mode::Area | Mode::Window => {
            // Fenêtres listées AVANT d'afficher les nôtres (ordre d'empilement réel au moment du gel).
            let windows = if mode == Mode::Window || all_in_one { screen::windows() } else { vec![] };
            // Bind V2 selections to the generation and physical DWM bounds at
            // selection time. Failure does not remove the V1 opaque choice.
            let window_targets = windows.iter().filter_map(|w| {
                crate::window_wgc::snapshot(w.hwnd).ok().filter(|t|
                    (t.x,t.y,t.w as i32,t.h as i32)==(w.x,w.y,w.w,w.h))
            }).collect();
            // 1. Gel : copie de chaque écran, avant tout changement visible.
            let frames: Vec<Frame> = mons.iter().map(Frame::grab).collect();
            timings.insert("gel_ms".into(), ms(t0));
            // 2. Image figée affichée par des fenêtres natives : c'est « l'écran figé » perçu.
            frozen::show(&frames);
            timings.insert("ecran_fige_ms".into(), ms(t0));
            let n = frames.len();
            *st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Session {
                frames, t0, timings, painted: vec![], active, mode, all_in_one, copy_text: start == AioStart::Text, ocr_generation: 0, timer_seconds: settings.timer_seconds, timer_pending: false, timer_monitor: None, timer_rect: None, timer_window: false, expect_paint: n, windows: windows.clone(), window_targets,
            });
            // 3. Interface de sélection au-dessus.
            if let Err(e) = prepare_overlays(app, &mons) { log::warn!("overlays : {e}"); }
            for m in &mons { show_overlay(app, m); }
            let mut payload = start_payload(mode, active, json!(windows), &settings);
            payload["allInOne"] = json!(all_in_one);
            if all_in_one { start.payload(&mut payload); }
            emit_start(app, payload);
            if let Some(s) = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() { s.timings.insert("overlays_affiches_ms".into(), ms(t0)); }
            flow(app, json!({ "type": "START", "mode": if mode == Mode::Window { "window" } else { "area" } }));
        }
    }
}

fn show_overlay(app: &AppHandle, m: &Monitor) {
    if let Some(w) = app.get_webview_window(&label(m.index)) {
        webview_memory(&w, false);
        if let Ok(h) = w.hwnd() {
            screen::place(h.0 as _, m, true);
            if screen::window_rect(h.0 as _) != (m.x, m.y, m.w, m.h) { screen::place(h.0 as _, m, true); }
        }
    }
}

fn window_hud_matches(hud: Option<&(u64, u64, String)>, request_id: u64, selection_id: u64, initiator: &str) -> bool {
    hud.is_some_and(|(id, generation, label)| *id == request_id && *generation == selection_id && label == initiator)
}

fn hide_window_overlays(overlays: &[tauri::WebviewWindow], keep: Option<&str>) {
    for w in overlays {
        if Some(w.label()) == keep { continue; }
        if let Ok(h) = w.hwnd() { screen::hide(h.0 as _); }
        webview_memory(w, true);
    }
}

fn hide_overlays(app: &AppHandle) {
    for (l, w) in app.webview_windows() {
        if l.starts_with("overlay-") {
            if let Ok(h) = w.hwnd() { screen::hide(h.0 as _); }
            webview_memory(&w, true);
        }
    }
}

fn end_session(app: &AppHandle) -> Option<Session> {
    let st = app.state::<CaptureState>();
    st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).discard_prepared();
    hide_overlays(app);
    frozen::close_all();
    let s = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
    s
}

#[tauri::command]
pub fn overlay_monitor(index: usize, st: State<'_, CaptureState>) -> Option<Monitor> {
    st.overlays.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(index).cloned()
}

/// UI-only relay; pixel/OCR/scroll commands retain their initiating-overlay guards.
#[tauri::command]
pub fn selection_relay(app: AppHandle, window: tauri::WebviewWindow, session_id: String,
    index: usize, op: String, data: Option<serde_json::Value>, target: Option<usize>, st: State<'_, CaptureState>) -> Result<serde_json::Value, String> {
    let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let s = guard.as_mut().ok_or("Sélection périmée")?;
    let primary = s.frames.iter().position(|f| f.mon.primary).unwrap_or(s.active);
    let allowed = selection_relay_allowed(window.label(), &session_id, s.ocr_generation, index, s.active, primary, s.all_in_one, &op)
        || window_selection_relay_allowed(window.label(), &session_id, s.ocr_generation, index, s.active, primary, s.mode == Mode::Window && !s.all_in_one, &op);
    if !allowed || s.frames.get(index).is_none() { return Err("Relais de sélection refusé".into()); }
    if !matches!(op.as_str(), "read" | "claim" | "snapshot") && target != Some(s.active) {
        return Err("Le choix d’écran a changé".into());
    }
    if op == "claim" && st.selection_ui.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().is_some_and(|v|
        v["busy"].as_bool() == Some(true) || v["consumed"].as_bool() == Some(true) || v["recognition"].as_bool() == Some(true)) {
        return Err("Capture déjà transmise ou reconnaissance ouverte".into());
    }
    if op == "claim" {
        s.active = index;
        *st.selection_ui.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    } else if op == "snapshot" { *st.selection_ui.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = data.clone(); }
    let revision = st.selection_revision.fetch_add(1, Ordering::SeqCst) + 1;
    let message = json!({"sessionId":session_id,"active":s.active,"revision":revision,
        "snapshot":st.selection_ui.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone(),"op":op,"data":data});
    let owner = label(s.active);
    match op.as_str() {
        "read" => {},
        "snapshot" | "claim" => { app.emit("selection-state", &message).map_err(|e|e.to_string())?; },
        _ => { app.emit_to(&owner,"selection-action", &message).map_err(|e|e.to_string())?; }
    }
    Ok(message)
}

fn selection_relay_allowed(caller: &str, id: &str, generation: u64, index: usize, active: usize, primary: usize, aio: bool, op: &str) -> bool {
    if !aio || id != generation.to_string() || caller != label(index) { return false; }
    match op {
        "read" | "claim" => true,
        "snapshot" => index == active,
        "edit" | "dimension" | "timer" | "axis" | "confirm" | "cancel" | "previous" => index == active || index == primary,
        _ => false,
    }
}

// Window gets only its own bounded UI intentions, not AIO pixel/OCR/scroll access.
fn window_selection_relay_allowed(caller: &str, id: &str, generation: u64, index: usize, active: usize, primary: usize, window_mode: bool, op: &str) -> bool {
    if !window_mode || id != generation.to_string() || caller != label(index) { return false; }
    match op {
        "read" | "claim" => true,
        "snapshot" => index == active,
        "window-source" | "window-shadow" | "confirm" | "cancel" => index == active || index == primary,
        _ => false,
    }
}

/// Premier rendu de l'overlay après « capture-start » (mesure + vérification de la couverture).
#[tauri::command]
pub fn overlay_painted(app: AppHandle, index: usize, dpr: f64, inner_w: f64, inner_h: f64, st: State<'_, CaptureState>) {
    let mon = st.overlays.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(index).cloned();
    let mut g = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let Some(s) = g.as_mut() else { return };
    let rect = app.get_webview_window(&label(index)).and_then(|w| w.hwnd().ok()).map(|h| screen::window_rect(h.0 as _));
    let covers = mon.as_ref().map(|m| {
        rect == Some((m.x, m.y, m.w, m.h)) && (inner_w * dpr).round() as i32 == m.w && (inner_h * dpr).round() as i32 == m.h
    }).unwrap_or(false);
    s.painted.push(json!({ "index": index, "dpr": dpr, "window_rect": rect, "covers_monitor": covers, "ms": ms(s.t0) }));
    if s.painted.len() == s.expect_paint {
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
        let mut g = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let Some(s) = g.as_mut() else { return };
        s.timings.insert("clavier_obtenu".into(), if fg { 1.0 } else { 0.0 });
        s.timings.insert("clavier_ms".into(), ms(s.t0));
        test_hook(&app, "ready.json", &json!({ "timings": s.timings, "overlays": s.painted }));
        drop(g);
        // S14 : la sélection est prête ; l'accès rapide se prépare pendant que l'on trace la zone.
        crate::quick::prewarm(&app, 250);
    }
}

/// Côté de la grille de la loupe (design « Zone + loupe » : 11 × 11 pixels).
pub const LOUPE: i32 = 11;

/// Pixels de l'image FIGÉE autour du pixel (x, y) local à l'écran : 121 couleurs 0xRRGGBB, -1 hors écran.
#[tauri::command]
pub fn magnifier(app: AppHandle, index: usize, x: i32, y: i32, st: State<'_, CaptureState>) -> Vec<i32> {
    let g = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let Some(f) = g.as_ref().and_then(|s| s.frames.get(index)) else { return vec![] };
    let m = &f.mon;
    let r = LOUPE / 2;
    let (x0, y0) = ((x - r).max(0), (y - r).max(0));
    let (x1, y1) = ((x + r + 1).min(m.w), (y + r + 1).min(m.h));
    let mut out = vec![-1i32; (LOUPE * LOUPE) as usize];
    if x1 > x0 && y1 > y0 {
        let Ok(px) = f.read(x0, y0, x1 - x0, y1 - y0) else { return out };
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

/// Pixels BGRA d'un rectangle ABSOLU, assemblés depuis les images figées de tous les écrans qu'il touche
/// (une fenêtre peut chevaucher deux écrans). Zones hors écran : noir.
fn compose(frames: &[Frame], r: Rect) -> Vec<u8> {
    let mut out = vec![0u8; r.w.max(0) as usize * r.h.max(0) as usize * 4];
    for f in frames {
        let m = &f.mon;
        let (x0, y0) = (r.x.max(m.x), r.y.max(m.y));
        let (x1, y1) = ((r.x + r.w).min(m.x + m.w), (r.y + r.h).min(m.y + m.h));
        if x1 <= x0 || y1 <= y0 { continue; }
        let (w, h) = (x1 - x0, y1 - y0);
        let px = match f.read(x0 - m.x, y0 - m.y, w, h) {
            Ok(px) => px,
            Err(e) => { log::error!("capture composée : {e}"); continue; }
        };
        for row in 0..h {
            let src = (row * w * 4) as usize;
            let dst = (((y0 - r.y + row) * r.w + (x0 - r.x)) * 4) as usize;
            out[dst..dst + (w * 4) as usize].copy_from_slice(&px[src..src + (w * 4) as usize]);
        }
    }
    out
}

/// C9 : son d'obturateur court (WAV embarqué de 6 Ko, généré pour PromptShot).
static SHUTTER: &[u8] = include_bytes!("../sounds/shutter.wav");

/// Joue le son de capture si le réglage « Son de capture » est actif. Asynchrone (SND_ASYNC) :
/// rend la main tout de suite, aucune latence ajoutée ; volume des sons système (SND_SYSTEM).
/// Appelé à la capture effective (pixels pris), jamais à l'ouverture de l'overlay.
pub(crate) fn shutter(app: &AppHandle) {
    if !crate::settings::snapshot(app).capture_sound { return; }
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT, SND_SYSTEM};
    // SND_MEMORY : le pointeur désigne l'image WAV en mémoire (statique, valide pendant la lecture).
    unsafe { PlaySoundW(SHUTTER.as_ptr().cast(), std::ptr::null_mut(), SND_ASYNC | SND_MEMORY | SND_NODEFAULT | SND_SYSTEM) };
    test_hook_pub("shutter.json", &json!({ "played": true }));
}

/// Fin commune : encodage PNG et vignette hors du fil principal, mémorisation, sorties de test.
fn deliver(app: &AppHandle, mode: Mode, rect: Rect, pixels: Vec<u8>, timings: BTreeMap<String, f64>) {
    deliver_with_presentation(app, mode, rect, pixels, timings, None);
}

fn deliver_with_presentation(app: &AppHandle, mode: Mode, rect: Rect, pixels: Vec<u8>, timings: BTreeMap<String, f64>, presentation_shadow: Option<bool>) {
    shutter(app);
    flow(app, json!({ "type": "CONFIRM" }));
    let app2 = app.clone();
    std::thread::spawn(move || {
        // Axe 6 : conversion, PNG et vignette ici, hors du fil principal ; celui-ci ne fait plus
        // qu'insérer la carte (état + fenêtres). Les pixels sont déplacés, jamais recopiés.
        let (png, thumb) = match crate::quick::prepare(rect, pixels) {
            Ok(prepared) => prepared,
            Err(error) => {
                // Sans ce message, la capture disparaissait en silence (panique du thread).
                // S10 : dialogue natif homogène, sans détail technique (gardé dans le journal).
                log::error!("capture : {error}");
                crate::dialogs::error(
                    "La capture n’a pas pu être enregistrée",
                    "Réessayez. Si le problème persiste, fermez quelques applications puis redémarrez PromptShot.",
                );
                return;
            }
        };
        test_hook(&app2, "capture.png", &png);
        test_hook(&app2, "result.json", &json!({
            "mode": mode, "rect": rect, "monitors": screen::monitors(), "timings": timings,
        }));
        crate::logging::check("événement « capture-done »", app2.emit("capture-done", json!({ "mode": mode, "rect": rect })));
        let a = app2.clone();
        let task_trace = crate::editor::phase::Trace::new(None);
        task_trace.phase("prewarm_task.queued", None);
        let gui_trace = task_trace.clone();
        let dispatched = app2.run_on_main_thread(move || {
            gui_trace.phase("prewarm_task.gui_entered", None);
            crate::editor::phase::task_scope(&gui_trace, ||
                crate::quick::push_encoded_with_presentation(&a, mode, rect, png, thumb, presentation_shadow));
            gui_trace.phase("prewarm_task.gui_exit", Some(true));
        });
        task_trace.phase("prewarm_task.dispatch_returned", Some(dispatched.is_ok()));
        if let Err(error) = dispatched { task_trace.error("prewarm_task.dispatch_error", &error.to_string()); }
    });
}

#[tauri::command]
pub fn scroll_start(app: AppHandle, window: tauri::WebviewWindow, session_id: String, index: usize, rect: Rect, axis: Option<ScrollAxis>) -> Result<(), String> {
    scroll_capture::start(&app, &window, session_id, index, rect, axis.unwrap_or_default())
}
#[tauri::command]
pub fn scroll_begin(app: AppHandle, window: tauri::WebviewWindow, session_id: String) -> Result<(), String> {
    scroll_capture::begin(&app, &window, session_id)
}
#[tauri::command]
pub fn scroll_step(app: AppHandle, window: tauri::WebviewWindow, session_id: String) -> Result<(), String> {
    scroll_capture::step(&app, &window, session_id)
}
#[tauri::command]
pub fn scroll_stop(app: AppHandle, window: tauri::WebviewWindow, session_id: String) -> Result<(), String> {
    scroll_capture::stop(&app, &window, session_id)
}
#[tauri::command]
pub fn scroll_cancel(app: AppHandle, window: tauri::WebviewWindow, session_id: String) -> Result<(), String> {
    scroll_capture::cancel(&app, &window, session_id)
}

#[tauri::command]
pub fn finish_area(app: AppHandle, index: usize, rect: Rect, st: State<'_, CaptureState>) -> Result<(), String> {
    let (pixels, timings) = {
        let g = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = g.as_ref().ok_or("aucune capture en cours")?;
        let f = s.frames.get(index).ok_or("écran inconnu")?;
        let m = &f.mon;
        // Arithmétique vérifiée : un rectangle IPC extrême (ex. w = i32::MAX) ne peut plus déborder la borne.
        let (lx, ly) = screen::local_origin(m, rect.x, rect.y, rect.w, rect.h)
            .ok_or_else(|| format!("zone hors écran : {rect:?}"))?;
        (f.read(lx, ly, rect.w, rect.h)?, s.timings.clone())
    };
    end_session(&app);
    deliver(&app, Mode::Area, rect, pixels, timings);
    Ok(())
}

#[tauri::command]
pub async fn all_in_one_ocr_capabilities(window: tauri::WebviewWindow) -> Result<crate::ocr_adapter::Capabilities, serde_json::Value> {
    if !window.label().strip_prefix("overlay-").is_some_and(|s| s.parse::<usize>().is_ok()) {
        return Err(json!({"code":"forbidden"}));
    }
    crate::ocr_adapter::local_capabilities().await.map_err(|e| serde_json::to_value(e).unwrap_or(json!({"code":"ocr_failed"})))
}

/// OCR retains the frozen native selection. No Quick delivery, file, image IPC,
/// clipboard or end_session: Escape can return to the same physical selection.
#[tauri::command]
pub async fn all_in_one_ocr(window: tauri::WebviewWindow, session_id: String, index: usize, rect: Rect,
    language: String, st: State<'_, CaptureState>) -> Result<serde_json::Value, serde_json::Value> {
    let pixels = {
        let guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard.as_ref().ok_or_else(|| json!({"code":"stale_selection"}))?;
        if !crate::aio_ocr::authorize(window.label(),index,&session_id,s.ocr_generation,s.all_in_one) {
            return Err(json!({"code":"stale_selection"}));
        }
        let f=s.frames.get(index).ok_or_else(|| json!({"code":"invalid_pixels"}))?;
        let m=&f.mon;
        crate::aio_ocr::final_crop([m.x,m.y,m.w,m.h],[rect.x,rect.y,rect.w,rect.h],|x,y,w,h| f.read(x,y,w,h).unwrap_or_default())
            .map_err(|_| json!({"code":"invalid_pixels"}))?
    };
    let result=crate::ocr_adapter::recognize_frozen(rect.w as u32,rect.h as u32,pixels,language).await
        .map_err(|e| serde_json::to_value(e).unwrap_or(json!({"code":"ocr_failed"})))?;
    let mut result=serde_json::to_value(result).map_err(|_| json!({"code":"ocr_failed"}))?;
    result["sessionId"]=json!(session_id);
    Ok(result)
}

/// Langue de « Copier du texte » : la première langue préférée installée (même ordre que le panneau).
fn preferred_language(available: &[String]) -> Option<&'static str> {
    ["fr-FR", "en-US"].into_iter().find(|l| available.iter().any(|a| a == l))
}

/// Lignes non vides du texte reconnu (message de confirmation).
fn text_lines(text: &str) -> usize { text.lines().filter(|l| !l.trim().is_empty()).count() }

/// Toast de confirmation : 360 × 64 px CSS, centré en bas de la zone de travail, à 32 px du bord.
fn toast_rect((wl, _wt, wr, wb): (i32, i32, i32, i32), scale: f64) -> (i32, i32, i32, i32) {
    let (w, h, margin) = ((360.0 * scale).round() as i32, (64.0 * scale).round() as i32, (32.0 * scale).round() as i32);
    (wl + (wr - wl - w) / 2, wb - margin - h, w, h)
}
const TOAST_MS: u64 = 1600;

/// S3 « Copier du texte » : reconnaissance locale de la zone figée, texte copié dans le presse-papiers,
/// puis fin de la capture. L'overlay appelant devient un petit toast (« Texte copié ») le temps de le lire ;
/// le reste de l'écran est rendu tout de suite.
#[tauri::command]
pub async fn all_in_one_copy_text(app: AppHandle, window: tauri::WebviewWindow, session_id: String, index: usize, rect: Rect,
    st: State<'_, CaptureState>) -> Result<serde_json::Value, serde_json::Value> {
    let pixels = {
        let guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard.as_ref().ok_or_else(|| json!({"code":"stale_selection"}))?;
        if !s.copy_text || !crate::aio_ocr::authorize(window.label(), index, &session_id, s.ocr_generation, s.all_in_one) {
            return Err(json!({"code":"stale_selection"}));
        }
        let f = s.frames.get(index).ok_or_else(|| json!({"code":"invalid_pixels"}))?;
        let m = &f.mon;
        crate::aio_ocr::final_crop([m.x, m.y, m.w, m.h], [rect.x, rect.y, rect.w, rect.h], |x, y, w, h| f.read(x, y, w, h).unwrap_or_default())
            .map_err(|_| json!({"code":"invalid_pixels"}))?
    };
    let as_json = |e: crate::ocr_adapter::CommandError| serde_json::to_value(e).unwrap_or(json!({"code":"ocr_failed"}));
    let caps = crate::ocr_adapter::local_capabilities().await.map_err(as_json)?;
    let language = preferred_language(caps.languages()).ok_or_else(|| json!({"code":"language_unavailable"}))?;
    let result = crate::ocr_adapter::recognize_frozen(rect.w as u32, rect.h as u32, pixels, language.into()).await.map_err(as_json)?;
    let text = result.text().trim_end();
    if text.trim().is_empty() { return Err(json!({"code":"no_text"})); }
    {
        // Annulée pendant la reconnaissance : rien n'est copié.
        let guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !guard.as_ref().is_some_and(|s| s.copy_text && s.ocr_generation.to_string() == session_id) {
            return Err(json!({"code":"stale_selection"}));
        }
    }
    arboard::Clipboard::new().and_then(|mut c| c.set_text(text.to_owned())).map_err(|e| {
        log::error!("copier du texte : presse-papiers : {e}");
        json!({"code":"clipboard_unavailable"})
    })?;
    let lines = text_lines(text);
    let (a, keep, id) = (app.clone(), window.label().to_owned(), session_id.clone());
    crate::logging::check("copier du texte : fin non postée sur le fil principal", app.run_on_main_thread(move || finish_copy_text(&a, &id, &keep)));
    Ok(json!({ "sessionId": session_id, "lines": lines, "language": language }))
}

/// Fin de « Copier du texte » sur le fil principal : écran figé et autres overlays retirés,
/// l'overlay appelant réduit au toast, puis caché s'il n'a pas servi entre-temps à une autre capture.
fn finish_copy_text(app: &AppHandle, session_id: &str, keep: &str) {
    let st = app.state::<CaptureState>();
    let session = {
        let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !guard.as_ref().is_some_and(|s| s.ocr_generation.to_string() == session_id) { return; }
        guard.take()
    };
    let Some(session) = session else { return };
    // Réduire d'abord l'overlay au toast (l'écran figé est encore dessous : aucun éclair), puis rendre l'écran.
    let monitor = session.frames.iter().find(|f| label(f.mon.index) == keep).map(|f| f.mon.clone());
    if let (Some(w), Some(m)) = (app.get_webview_window(keep), monitor) {
        if let Ok(h) = w.hwnd() {
            let (x, y, pw, ph) = toast_rect(screen::work_area(&m), m.scale);
            screen::place_rect(h.0 as _, x, y, pw, ph, true);
        }
    }
    st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).discard_prepared();
    hide_window_overlays(&session_overlays(app, &session), Some(keep));
    frozen::close_all();
    flow(app, json!({ "type": "CANCEL" }));
    let generation = st.selection_id.load(Ordering::SeqCst);
    let (a, keep) = (app.clone(), keep.to_owned());
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(TOAST_MS));
        let b = a.clone();
        let queued = a.run_on_main_thread(move || {
            let st = b.state::<CaptureState>();
            // Une nouvelle capture a repris cet overlay (plein écran) : on n'y touche plus.
            if st.selection_id.load(Ordering::SeqCst) != generation { return; }
            if let Some(w) = b.get_webview_window(&keep) {
                if let Ok(h) = w.hwnd() { screen::hide(h.0 as _); }
                webview_memory(&w, true);
            }
        });
        crate::logging::check("copier du texte : masquage du toast non posté sur le fil principal", queued);
    });
}

/// C6 : une zone n'accompagne que le minuteur, et doit tenir entièrement sur l'écran choisi.
fn timer_zone(mode: Mode, m: &Monitor, rect: Option<Rect>) -> Result<Option<Rect>, String> {
    let Some(r) = rect else { return Ok(None) };
    if mode != Mode::Timer { return Err("zone réservée au minuteur".into()); }
    let inside = r.w > 0 && r.h > 0 && r.x >= m.x && r.y >= m.y
        && r.x.checked_add(r.w).is_some_and(|x| x <= m.x + m.w) && r.y.checked_add(r.h).is_some_and(|y| y <= m.y + m.h);
    if !inside { return Err(format!("zone hors écran : {r:?}")); }
    Ok(Some(r))
}

/// C6 : « window » n'accompagne que le minuteur sans zone (la fenêtre est choisie à la fin du compte).
fn timer_target(mode: Mode, rect: Option<Rect>, target: Option<&str>) -> Result<bool, String> {
    match target {
        None => Ok(false),
        Some("window") if mode == Mode::Timer && rect.is_none() => Ok(true),
        Some(other) => Err(format!("cible de minuteur indisponible : {other}")),
    }
}

/// C6 : fenêtre principale sous le curseur, agrandie à ses menus et listes ouverts par-dessus
/// (même application, qui la chevauchent). `stack` va de la plus haute à la plus basse.
pub(crate) fn timer_window_rect(stack: &[screen::StackWin], x: i32, y: i32) -> Option<Rect> {
    let inside = |w: &screen::StackWin| x >= w.x && y >= w.y && x < w.x + w.w && y < w.y + w.h;
    let main = stack.iter().position(|w| !w.popup && inside(w))?;
    let m = &stack[main];
    let (mut x0, mut y0, mut x1, mut y1) = (m.x, m.y, m.x + m.w, m.y + m.h);
    for w in &stack[..main] {
        let overlaps = w.x < m.x + m.w && m.x < w.x + w.w && w.y < m.y + m.h && m.y < w.y + w.h;
        if w.pid == m.pid && (overlaps || inside(w)) {
            x0 = x0.min(w.x); y0 = y0.min(w.y); x1 = x1.max(w.x + w.w); y1 = y1.max(w.y + w.h);
        }
    }
    Some(Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
}

/// Carte du minuteur Fenêtre : une petite fenêtre en bas de l'écran (au-dessus de la barre des tâches),
/// pour que le reste de l'écran reste utilisable (ouvrir un menu pendant le compte).
pub(crate) fn timer_card_rect(work: (i32, i32, i32, i32), scale: f64) -> (i32, i32, i32, i32) {
    let (w, h) = ((388.0 * scale).round() as i32, (236.0 * scale).round() as i32);
    let (l, _, r, b) = work;
    (l + (r - l - w) / 2, b - h - (16.0 * scale).round() as i32, w, h)
}

fn show_timer_card(app: &AppHandle, m: &Monitor) {
    if let Some(w) = app.get_webview_window(&label(m.index)) {
        webview_memory(&w, false);
        if let Ok(h) = w.hwnd() {
            let (x, y, cw, ch) = timer_card_rect(screen::work_area(m), m.scale);
            screen::place_rect(h.0 as _, x, y, cw, ch, true);
        }
    }
}

fn all_in_one_choice(mode: &str, all_in_one: bool, has_frame: bool) -> Result<Mode, String> {
    if !all_in_one || !has_frame { return Err("aucune capture en cours pour cet écran".into()); }
    match Mode::parse(mode) {
        Some(mode @ (Mode::Window | Mode::Screen | Mode::Timer)) => Ok(mode),
        _ => Err("mode de capture indisponible".into()),
    }
}

/// Choose from the existing frozen session. Screen/window never recapture the HUD.
#[tauri::command]
pub fn all_in_one_choose(app: AppHandle, mode: String, index: usize, rect: Option<Rect>, target: Option<String>, st: State<'_, CaptureState>) -> Result<(), String> {
    let mut settings = crate::settings::snapshot(&app);
    let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let session = guard.as_mut().ok_or("aucune capture en cours")?;
    settings.timer_seconds = session.timer_seconds;
    let mode = all_in_one_choice(&mode, session.all_in_one, session.frames.get(index).is_some())?;
    let monitor = session.frames[index].mon.clone();
    let timer_rect = timer_zone(mode, &monitor, rect)?;
    let timer_window = timer_target(mode, timer_rect, target.as_deref())?;
    match mode {
        Mode::Screen => {
            let pixels = session.frames[index].read(0, 0, monitor.w, monitor.h)?;
            let timings = session.timings.clone();
            session.all_in_one = false;
            drop(guard);
            end_session(&app);
            flow(&app, json!({ "type": "START", "mode": "screen" }));
            deliver(&app, Mode::Screen, Rect { x: monitor.x, y: monitor.y, w: monitor.w, h: monitor.h }, pixels, timings);
        }
        Mode::Window => {
            session.all_in_one = false;
            session.mode = Mode::Window;
            session.active = index;
            session.painted.clear();
            session.expect_paint = session.frames.len();
            let windows = json!(session.windows);
            drop(guard);
            emit_start(&app, start_payload(Mode::Window, index, windows, &settings));
            flow(&app, json!({ "type": "START", "mode": "window" }));
        }
        Mode::Timer => {
            // Remove the frozen desktop before countdown; timer_fire owns the later fresh frame.
            let t0 = session.t0;
            let timings = session.timings.clone();
            drop(guard);
            end_session(&app);
            *st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Session {
                frames: vec![], t0, timings, painted: vec![], active: index, mode: Mode::Timer,
                all_in_one: false, copy_text: false, ocr_generation: 0, timer_seconds: settings.timer_seconds, timer_pending: false, timer_monitor: Some(monitor.clone()), timer_rect, timer_window, expect_paint: 1, windows: vec![], window_targets: vec![],
            });
            if timer_window { show_timer_card(&app, &monitor); } else { show_overlay(&app, &monitor); }
            let mut payload = start_payload(Mode::Timer, index, json!([]), &settings);
            if let Some(r) = timer_rect { payload["rect"] = json!(r); }
            if timer_window { payload["target"] = json!("window"); }
            emit_start(&app, payload);
            flow(&app, json!({ "type": "START", "mode": if timer_window { "window" } else if timer_rect.is_some() { "area" } else { "screen" }, "withTimer": true }));
        }
        Mode::Area | Mode::Scroll => unreachable!(),
    }
    Ok(())
}

/// Mode fenêtre : capture du rectangle de la fenêtre (cadre visible DWM, sans la bordure invisible),
/// tel qu'il apparaît sur l'écran figé.
#[tauri::command]
pub fn finish_window(app: AppHandle, hwnd: isize, session_id: Option<String>, presentation_shadow: Option<bool>, st: State<'_, CaptureState>) -> Result<(), String> {
    check_window_selection(&st, session_id.as_deref())?;
    let (pixels, rect, timings) = {
        let g = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = g.as_ref().ok_or("aucune capture en cours")?;
        let w = s.windows.iter().find(|w| w.hwnd == hwnd).ok_or("fenêtre inconnue")?;
        let rect = screen::clip_to_monitors(Rect { x: w.x, y: w.y, w: w.w, h: w.h }, s.frames.iter().map(|f| &f.mon))
            .ok_or("fenêtre hors des écrans")?;
        (compose(&s.frames, rect), rect, s.timings.clone())
    };
    end_session(&app);
    deliver_with_presentation(&app, Mode::Window, rect, pixels, timings, presentation_shadow);
    Ok(())
}

/// V2 opt-in: reserve the exact HWND already present in the frozen selection.
/// UI must retain this native-issued ID for dispatch and scoped cancellation.
fn check_window_selection(st: &CaptureState, session_id: Option<&str>) -> Result<(), String> {
    if session_id.is_some_and(|id| id != st.selection_id.load(Ordering::SeqCst).to_string()) {
        return Err("sélection fenêtre remplacée".into());
    }
    Ok(())
}

#[tauri::command]
pub fn reserve_window_transparent(hwnd: isize, session_id: Option<String>, st: State<'_, CaptureState>) -> Result<u64, String> {
    check_window_selection(&st, session_id.as_deref())?;
    let session = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let s = session.as_ref().ok_or("Aucune sélection de fenêtre en cours. Relancez la capture.")?;
    if s.mode != Mode::Window { return Err("Choisissez d’abord une fenêtre.".into()); }
    let target = s.window_targets.iter().find(|t| t.hwnd == hwnd).copied()
        .ok_or("Cette fenêtre n’est plus disponible. Choisissez-la à nouveau.")?;
    st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).reserve(target).map_err(|e| format!("capture transparente : {e:?}"))
}

#[tauri::command]
pub fn cancel_window_transparent(window: tauri::WebviewWindow, request_id: u64, dismiss: Option<bool>, st: State<'_, CaptureState>) -> Result<(), String> {
    let mut requests = st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    requests.cancel(request_id);
    // A retired error HUD may be dismissed, but never a newer selection or
    // another monitor's HUD. In-flight cancellation still waits for retirement.
    let mut hud = st.window_hud.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if dismiss == Some(true) && requests.busy() && window_hud_matches(hud.as_ref(), request_id, st.selection_id.load(Ordering::SeqCst), window.label()) {
        return Err("Annulation de la capture en cours : patientez avant de fermer.".into());
    }
    if dismiss == Some(true) && !requests.busy() && window_hud_matches(hud.as_ref(), request_id, st.selection_id.load(Ordering::SeqCst), window.label()) {
        if let Ok(h) = window.hwnd() { screen::hide(h.0 as _); }
        webview_memory(&window, true);
        hud.take();
    }
    Ok(())
}

/// Returns dispatch acceptance, not capture success. Completion/error is emitted
/// with requestId. No fallback to the frozen desktop is permitted.
#[tauri::command]
pub fn finish_window_transparent(app: AppHandle, window: tauri::WebviewWindow, request_id: u64, session_id: Option<String>, presentation_shadow: Option<bool>, st: State<'_, CaptureState>) -> Result<(), String> {
    check_window_selection(&st, session_id.as_deref())?;
    {
        let session = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !session.as_ref().is_some_and(|s| s.mode == Mode::Window) {
            return Err("Choisissez d’abord une fenêtre.".into());
        }
    }
    // Bind the caller and terminal visibility to the frozen session, never to
    // an app-wide window enumeration after retirement or a renderer reply.
    let initiator = window.label().to_string();
    let overlays: Vec<_> = {
        let session = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = session.as_ref().ok_or("sélection fenêtre requise")?;
        let labels: Vec<_> = s.frames.iter().map(|f| label(f.mon.index)).collect();
        if !labels.contains(&initiator) { return Err("overlay initiateur requis".into()); }
        labels.iter().filter_map(|l| app.get_webview_window(l)).collect()
    };
    let (target, cancel) = st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).dispatch(request_id).map_err(|e| format!("capture transparente : {e:?}"))?;
    let selection_id = st.selection_id.load(Ordering::SeqCst);
    let session_id = selection_id.to_string();
    *st.window_hud.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((request_id, selection_id, initiator.clone()));
    // Do not hide/show the initiating HWND across two async IPCs: retain its
    // focused progress HUD continuously. Every sibling is consumed now.
    hide_window_overlays(&overlays, Some(&initiator));
    frozen::close_all();
    st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
    crate::logging::check("événement « window-transparent-started »", app.emit("window-transparent-started", json!({ "sessionId": session_id, "requestId": request_id, "initiator": initiator })));
    let a = app.clone();
    let worker = std::thread::Builder::new().name("window-alpha-delivery".into()).spawn(move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let rgba = crate::window_wgc::capture(target, &cancel).map_err(|e| format!("capture transparente : {e:?}"))?;
            let png = crate::window_pixels::transparent_png(&rgba).map_err(|e| format!("capture transparente, encodage : {e:?}"))?;
            let thumb = crate::window_pixels::thumbnail_png(&rgba).map_err(|e| format!("capture transparente, vignette : {e:?}"))?;
            Ok::<_, String>((png, thumb))
        })).unwrap_or_else(|_| Err("capture transparente : interruption inattendue".into()));
        let b = a.clone();
        let queued = a.run_on_main_thread(move || {
            // Retire and publish on the same GUI callback; a late cancellation
            // cannot target a later ID. New captures are blocked until retirement.
            let admitted = b.state::<CaptureState>().transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).retire(request_id);
            // Native main-thread terminal visibility precedes publication. The
            // retained window set belongs only to the consumed frozen session;
            // no late frontend acknowledgement can show it again.
            if !admitted || result.is_ok() {
                hide_window_overlays(&overlays, None);
            }
            if !admitted {
                flow(&b, json!({ "type": "CANCEL" }));
                crate::logging::check("événement « window-transparent-cancelled »", b.emit("window-transparent-cancelled", json!({ "requestId": request_id })));
                return;
            }
            match result {
                Ok((png, thumb)) => {
                    let rect = Rect { x: target.x, y: target.y, w: target.w as i32, h: target.h as i32 };
                    shutter(&b);
                    flow(&b, json!({ "type": "CONFIRM" }));
                    // Metadata is captured by this accepted request's closure.
                    // Source PNG/thumbnail stay untouched; no baked duplicate effect.
                    crate::quick::push_encoded_with_presentation(&b, Mode::Window, rect, png, thumb, presentation_shadow);
                    crate::logging::check("événement « capture-done »", b.emit("capture-done", json!({ "mode": "window", "rect": rect, "transparent": true, "requestId": request_id })));
                }
                Err(error) => {
                    flow(&b, json!({ "type": "CANCEL" }));
                    crate::logging::check("événement « window-transparent-error »", b.emit("window-transparent-error", json!({ "requestId": request_id, "error": error })));
                }
            }
        });
        if queued.is_err() { a.state::<CaptureState>().transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).retire(request_id); }
    });
    if let Err(error) = worker {
        st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).retire(request_id);
        flow(&app, json!({ "type": "CANCEL" }));
        // Selection/HUD were already consumed: this is an accepted terminal
        // failure, never a pre-dispatch refusal eligible for selection retry.
        crate::logging::check("événement « window-transparent-error »", app.emit("window-transparent-error", json!({ "requestId": request_id, "error": format!("capture transparente, démarrage : {error}") })));
    }
    Ok(())
}

/// Exact owned windows, including the frame-free Timer overlay.
fn session_overlays(app: &AppHandle, session: &Session) -> Vec<tauri::WebviewWindow> {
    if session.mode == Mode::Timer {
        app.get_webview_window(&label(session.active)).into_iter().collect()
    } else {
        session.frames.iter().filter_map(|f| app.get_webview_window(&label(f.mon.index))).collect()
    }
}

/// Called only on the GUI queue: validate ownership before OS acquisition or visibility.
fn timer_complete(app: &AppHandle, generation: u64) {
    let st = app.state::<CaptureState>();
    let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let Some(s) = guard.as_ref() else { return; };
    if s.mode != Mode::Timer || s.ocr_generation != generation || !s.timer_pending { return; }
    let target = s.timer_monitor.clone();
    let mons = screen::monitors();
    if target.as_ref().is_none_or(|m| mons.get(s.active) != Some(m)) {
        drop(guard);
        crate::logging::check("minuteur : annulation", cancel_capture(app.clone(), Some(generation.to_string())));
        return;
    }
    let m = target.unwrap();
    if s.timer_window {
        // C6 : la fenêtre sous le curseur au terme du compte (menu ouvert compris), lue en direct.
        let (cx, cy) = screen::cursor();
        let area = timer_window_rect(&screen::stack(), cx, cy).and_then(|r| screen::clip_to_monitors(r, mons.iter()));
        let under = mons.iter().find(|mon| mon.contains(cx, cy)).unwrap_or(&m).clone();
        let (mode, rect) = match area { Some(r) => (Mode::Window, r), None => (Mode::Screen, Rect { x: under.x, y: under.y, w: under.w, h: under.h }) };
        let frames: Vec<Frame> = mons.iter().filter(|mon| rect.x < mon.x + mon.w && mon.x < rect.x + rect.w && rect.y < mon.y + mon.h && mon.y < rect.y + rect.h).map(Frame::grab).collect();
        let px = compose(&frames, rect);
        let session = guard.take().unwrap();
        hide_window_overlays(&session_overlays(app, &session), None);
        drop(guard);
        deliver(app, mode, rect, px, session.timings);
        return;
    }
    // Lock spans acquisition and consumption; stale callbacks never call end_session.
    let f = Frame::grab(&m);
    let zone = s.timer_rect;
    let (mode, rect, px) = match zone {
        // C6 : zone tracée puis minuteur → seuls ces pixels, lus en direct à la fin du compte.
        Some(r) => (Mode::Area, r, screen::local_origin(&m, r.x, r.y, r.w, r.h).ok_or_else(|| format!("zone hors écran : {r:?}")).and_then(|(lx, ly)| f.read(lx, ly, r.w, r.h))),
        None => (Mode::Timer, Rect { x: m.x, y: m.y, w: m.w, h: m.h }, f.read(0, 0, m.w, m.h)),
    };
    let session = guard.take().unwrap();
    hide_window_overlays(&session_overlays(app, &session), None);
    drop(guard);
    let px = match px {
        Ok(px) => px,
        Err(e) => { log::error!("capture minuteur : {e}"); return; }
    };
    deliver(app, mode, rect, px, session.timings);
}

/// Claim once before the compositor wait; old renderer IDs cannot claim a new Timer.
#[tauri::command]
pub fn timer_fire(app: AppHandle, window: tauri::WebviewWindow, session_id: Option<String>, st: State<'_, CaptureState>) -> Result<(), String> {
    let (generation, target) = {
        let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard.as_mut().ok_or("aucune capture en cours")?;
        if s.mode != Mode::Timer || s.ocr_generation == 0 || s.timer_pending { return Err("minuteur absent ou déjà transmis".into()); }
        if window.label() != label(s.active) || session_id.as_ref().is_some_and(|id| *id != s.ocr_generation.to_string()) {
            return Err("minuteur remplacé ou overlay étranger".into());
        }
        let target = s.timer_monitor.clone().ok_or("écran du minuteur absent")?;
        s.timer_pending = true;
        hide_window_overlays(&session_overlays(&app, s), None);
        (s.ocr_generation, target)
    };
    let a = app.clone();
    let worker = std::thread::Builder::new().name("capture-timer".into()).spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(150));
        let b = a.clone();
        crate::logging::check("minuteur : fin non postée sur le fil principal", a.run_on_main_thread(move || timer_complete(&b, generation)));
    });
    if let Err(error) = worker {
        let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(s) = guard.as_mut().filter(|s| s.mode == Mode::Timer && s.ocr_generation == generation) {
            s.timer_pending = false;
            show_overlay(&app, &target);
        }
        log::error!("minuteur : {error}");
        return Err("Le minuteur n’a pas pu démarrer. Relancez la capture.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_capture(app: AppHandle, session_id: Option<String>) -> Result<(), String> {
    if let Some(id) = session_id {
        let st = app.state::<CaptureState>();
        // Commands execute on the GUI thread. An old renderer cannot end a
        // replacement generation, or a request already admitted by another HUD.
        if id != st.selection_id.load(Ordering::SeqCst).to_string() { return Ok(()); }
        let mut requests = st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if requests.busy() { return Err("Capture de fenêtre encore active : patientez un instant.".into()); }
        let mut guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !guard.as_ref().is_some_and(|s| s.ocr_generation != 0 && id == s.ocr_generation.to_string()) { return Ok(()); }
        let session = guard.take().unwrap();
        drop(guard);
        let overlays = session_overlays(&app, &session);
        requests.discard_prepared();
        hide_window_overlays(&overlays, None);
        frozen::close_all();
        flow(&app, json!({ "type": "CANCEL" }));
        crate::logging::check("événement « capture-selection-cancelled »", app.emit("capture-selection-cancelled", json!({ "sessionId": id })));
        return Ok(());
    }
    if end_session(&app).is_some() { flow(&app, json!({ "type": "CANCEL" })); }
    Ok(())
}

pub fn test_hook_pub(name: &str, data: &serde_json::Value) {
    crate::test_diagnostic::callback(name, || data.bytes());
}

/// Sorties de test, actives seulement si la variable PROMPTSHOT_TEST_OUT désigne un dossier.
fn test_hook<T: TestOut + ?Sized>(_app: &AppHandle, name: &str, data: &T) {
    crate::test_diagnostic::callback(name, || data.bytes());
}
trait TestOut { fn bytes(&self) -> std::io::Result<Vec<u8>>; }
impl TestOut for serde_json::Value {
    fn bytes(&self) -> std::io::Result<Vec<u8>> {
        serde_json::to_vec_pretty(self).map_err(std::io::Error::other)
    }
}
impl TestOut for Vec<u8> { fn bytes(&self) -> std::io::Result<Vec<u8>> { Ok(self.clone()) } }

#[cfg(test)]
mod all_in_one_tests {
    #[test]
    fn timer_window_target_only_accompanies_a_zoneless_timer() {
        use super::*;
        assert_eq!(timer_target(Mode::Timer, None, None), Ok(false));
        assert_eq!(timer_target(Mode::Timer, None, Some("window")), Ok(true));
        assert!(timer_target(Mode::Timer, Some(Rect { x: 0, y: 0, w: 10, h: 10 }), Some("window")).is_err());
        assert!(timer_target(Mode::Screen, None, Some("window")).is_err());
        assert!(timer_target(Mode::Timer, None, Some("scroll")).is_err());
    }
    #[test]
    fn timer_window_takes_the_window_under_the_cursor_with_its_open_menus() {
        use super::*;
        use crate::screen::StackWin;
        let win = |pid, popup, x, y, w, h| StackWin { pid, popup, x, y, w, h };
        // Du haut vers le bas : menu ouvert de l'éditeur (déborde à droite), palette d'une autre appli, éditeur, navigateur.
        let stack = [win(7, true, 700, 100, 300, 400), win(9, true, 0, 0, 50, 50), win(7, false, 100, 50, 800, 600), win(8, false, 0, 0, 1920, 1040)];
        // Curseur dans le menu : la fenêtre principale est l'éditeur, agrandi au menu qui dépasse.
        assert_eq!(timer_window_rect(&stack, 800, 300), Some(Rect { x: 100, y: 50, w: 900, h: 600 }));
        // Curseur dans l'éditeur, hors du menu : même résultat (le menu ouvert reste visible).
        assert_eq!(timer_window_rect(&stack, 200, 200), Some(Rect { x: 100, y: 50, w: 900, h: 600 }));
        // Curseur sur le navigateur seul : la palette d'une autre application n'est jamais ajoutée.
        assert_eq!(timer_window_rect(&stack, 1500, 900), Some(Rect { x: 0, y: 0, w: 1920, h: 1040 }));
        // Aucune fenêtre principale sous le curseur (bureau) : pas de fenêtre, l'appelant prend l'écran.
        assert_eq!(timer_window_rect(&stack, 3000, 10), None);
        assert_eq!(timer_window_rect(&[win(7, true, 0, 0, 100, 100)], 10, 10), None);
    }
    #[test]
    fn timer_window_card_sits_centered_above_the_taskbar_and_leaves_the_screen_usable() {
        use super::*;
        assert_eq!(timer_card_rect((0, 0, 1920, 1040), 1.0), (766, 788, 388, 236));
        assert_eq!(timer_card_rect((-2560, -1440, 0, 0), 2.0), (-1668, -504, 776, 472));
    }
    #[test]
    fn tray_entries_open_the_all_in_one_on_scroll_or_direct_text_copy() {
        use super::*;
        let mut p = json!({});
        AioStart::Area.payload(&mut p);
        assert_eq!(p, json!({}));
        AioStart::Scroll.payload(&mut p);
        assert_eq!(p, json!({ "initialMode": "scroll" }));
        let mut p = json!({});
        AioStart::Text.payload(&mut p);
        assert_eq!(p, json!({ "initialMode": "ocr", "copyText": true }));
        // « Défilante » (menu, raccourci, --capture scroll) passe par le tout-en-un réglé sur Défilement.
        let source = include_str!("capture.rs");
        assert!(source.contains("Mode::Scroll => trigger_all_in_one_with(app, AioStart::Scroll, delay_ms)"));
        let tray = include_str!("tray.rs");
        assert!(tray.contains("\"text\" => crate::capture::trigger_all_in_one_with(app, crate::capture::AioStart::Text, 200)"));
        assert!(tray.contains("\"scroll\" => crate::capture::trigger_all_in_one_with(app, crate::capture::AioStart::Scroll, 200)"));
    }
    #[test]
    fn copy_text_prefers_french_then_english_and_counts_visible_lines() {
        use super::*;
        assert_eq!(preferred_language(&["en-US".into(), "fr-FR".into()]), Some("fr-FR"));
        assert_eq!(preferred_language(&["en-US".into()]), Some("en-US"));
        assert_eq!(preferred_language(&["de-DE".into()]), None);
        assert_eq!(text_lines("Bonjour\n\n  \nle monde\r\n"), 2);
        assert_eq!(text_lines(""), 0);
    }
    #[test]
    fn copy_text_toast_sits_centered_above_the_taskbar_at_each_scale() {
        use super::*;
        assert_eq!(toast_rect((0, 0, 1920, 1040), 1.0), (780, 944, 360, 64));
        assert_eq!(toast_rect((-2560, -1440, 0, 0), 2.0), (-1640, -192, 720, 128));
    }
    #[test]
    fn shutter_is_a_small_embedded_pcm_wave_played_asynchronously_at_effective_capture() {
        use super::*;
        assert!(SHUTTER.len() < 30 * 1024, "{} octets", SHUTTER.len());
        assert_eq!(&SHUTTER[0..4], b"RIFF");
        assert_eq!(&SHUTTER[8..12], b"WAVE");
        let source = include_str!("capture.rs");
        assert!(source.contains("SND_ASYNC | SND_MEMORY"));
        // Capture effective : livraison (zone, fenêtre, plein écran, minuteur), WGC, défilante ; jamais begin().
        let deliver = source.split("fn deliver_with_presentation").nth(1).unwrap();
        assert!(deliver[..200].contains("shutter(app);"));
        let begin = source.split("fn begin(").nth(1).unwrap().split("\nfn show_overlay").next().unwrap();
        assert!(!begin.contains("shutter("));
        assert!(include_str!("scroll_capture.rs").contains("crate::capture::shutter(&b);"));
    }
    #[test]
    fn native_message_dialogs_all_go_through_the_dialogs_module() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_some_and(|e| e == "rs") && path.file_name().unwrap() != "dialogs.rs" {
                let text = std::fs::read_to_string(&path).unwrap();
                assert!(!text.contains(concat!("rfd::", "MessageDialog")), "{}", path.display());
            }
        }
    }
    #[test]
    fn quick_access_is_not_created_at_startup_but_prewarmed_by_the_first_capture() {
        let lib = include_str!("lib.rs");
        assert!(!lib.contains(concat!("quick::", "prepare(")));
        assert!(include_str!("capture.rs").contains("crate::quick::prewarm(&app, 250);"));
        assert!(include_str!("quick.rs").contains("if let Err(e) = ensure(app)"));
    }
    #[test]
    fn configurable_shortcut_dispatches_all_in_one_without_a_second_registration() {
        let source = include_str!("settings.rs");
        assert!(source.contains("crate::capture::trigger_all_in_one(app, 0)"));
        assert_eq!(source.matches(".on_shortcut(").count(), 1);
    }
    #[test]
    fn choices_are_gated_to_an_active_all_in_one_session_and_a_frozen_monitor() {
        use super::*;
        for mode in ["window", "screen", "timer"] {
            assert!(all_in_one_choice(mode, true, true).is_ok());
            assert!(all_in_one_choice(mode, false, true).is_err());
            assert!(all_in_one_choice(mode, true, false).is_err());
        }
        for mode in ["area", "scroll", "pinned", "ocr", "unknown"] {
            assert!(all_in_one_choice(mode, true, true).is_err());
        }
    }
    #[test]
    fn timer_zone_is_timer_only_and_bounded_to_the_chosen_monitor_with_negative_origins() {
        use super::*;
        let m = Monitor { index: 1, name: "SYNTH".into(), primary: false, x: -2560, y: -1440, w: 2560, h: 1440, scale: 1.5 };
        assert_eq!(timer_zone(Mode::Timer, &m, None).unwrap(), None);
        let r = Rect { x: -2400, y: -1300, w: 640, h: 360 };
        assert_eq!(timer_zone(Mode::Timer, &m, Some(r)).unwrap(), Some(r));
        assert_eq!(timer_zone(Mode::Timer, &m, Some(Rect { x: -2560, y: -1440, w: 2560, h: 1440 })).unwrap().map(|r| r.w), Some(2560));
        assert!(timer_zone(Mode::Window, &m, Some(r)).is_err());
        assert!(timer_zone(Mode::Screen, &m, Some(r)).is_err());
        for bad in [Rect { x: -2561, y: -1300, w: 10, h: 10 }, Rect { x: -10, y: -10, w: 11, h: 5 }, Rect { x: -100, y: -100, w: 0, h: 5 }, Rect { x: 0, y: 0, w: 5, h: 5 }, Rect { x: i32::MAX, y: 0, w: 5, h: 5 }] {
            assert!(timer_zone(Mode::Timer, &m, Some(bad)).is_err(), "{bad:?}");
        }
    }
}
