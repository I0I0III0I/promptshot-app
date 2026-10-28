// Prototype jetable — étape 0 : capture de zone exacte (multi-écrans, DPI, coordonnées négatives).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod gdi;

use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Mutex, time::Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindowBuilder};

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct MonitorInfo { index: usize, name: String, x: i32, y: i32, w: i32, h: i32, scale: f64 }

#[derive(Clone, Copy, Serialize, Deserialize, Debug)]
pub struct Rect { x: i32, y: i32, w: i32, h: i32 }

#[derive(Serialize, Clone, Debug, Default)]
struct OverlayReport {
    index: usize,
    dpr: f64,
    inner_css: (f64, f64),
    /// Rectangle réel de la fenêtre overlay (GetWindowRect, pixels physiques).
    window_rect: (i32, i32, i32, i32),
    /// L'overlay couvre-t-il exactement le moniteur ?
    covers_monitor: bool,
    ready_ms: u128,
}

struct Frozen { mon: MonitorInfo, bgra: Vec<u8> }

#[derive(Default)]
struct Session {
    t0: Option<Instant>,
    frozen: Vec<Frozen>,
    reports: Vec<OverlayReport>,
    freeze_ms: u128,
}

struct AppState { session: Mutex<Session>, out_dir: PathBuf, cli: bool }

#[tauri::command]
fn list_monitors() -> Vec<MonitorInfo> { gdi::monitors() }

#[tauri::command]
async fn start_capture(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    begin_capture(&app, &state)
}

fn begin_capture(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let t0 = Instant::now();
    let mons = gdi::monitors();
    // 1. Gel : copie GDI de chaque moniteur, en pixels physiques.
    let frozen: Vec<Frozen> = mons.iter().map(|m| Frozen { mon: m.clone(), bgra: gdi::grab(m.x, m.y, m.w, m.h) }).collect();
    {
        let mut s = state.session.lock().unwrap();
        *s = Session { t0: Some(t0), frozen, reports: vec![], freeze_ms: t0.elapsed().as_millis() };
    }
    // 2. Un overlay par moniteur, placé en coordonnées physiques.
    for m in &mons {
        let label = format!("overlay-{}", m.index);
        if let Some(w) = app.get_webview_window(&label) { let _ = w.close(); }
        let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(format!("index.html?overlay={}", m.index).into()))
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?;
        win.set_position(PhysicalPosition::new(m.x, m.y)).map_err(|e| e.to_string())?;
        win.set_size(PhysicalSize::new(m.w as u32, m.h as u32)).map_err(|e| e.to_string())?;
        // Filet de sécurité contre le redimensionnement WM_DPICHANGED : on impose le rectangle physique.
        if let Ok(h) = win.hwnd() { gdi::place(h.0 as _, m.x, m.y, m.w, m.h); }
        win.show().map_err(|e| e.to_string())?;
        if let Ok(h) = win.hwnd() { gdi::place(h.0 as _, m.x, m.y, m.w, m.h); }
    }
    Ok(())
}

#[tauri::command]
fn overlay_info(index: usize, state: State<'_, AppState>) -> Result<MonitorInfo, String> {
    let s = state.session.lock().unwrap();
    s.frozen.get(index).map(|f| f.mon.clone()).ok_or("moniteur inconnu".into())
}

#[tauri::command]
fn overlay_ready(app: AppHandle, index: usize, dpr: f64, inner_w: f64, inner_h: f64, state: State<'_, AppState>) {
    let label = format!("overlay-{index}");
    let mut s = state.session.lock().unwrap();
    let mon = s.frozen[index].mon.clone();
    let wr = app.get_webview_window(&label).and_then(|w| w.hwnd().ok()).map(|h| gdi::window_rect(h.0 as _)).unwrap_or_default();
    let covers = wr == (mon.x, mon.y, mon.w, mon.h)
        && (inner_w * dpr).round() as i32 == mon.w && (inner_h * dpr).round() as i32 == mon.h;
    let ready_ms = s.t0.map(|t| t.elapsed().as_millis()).unwrap_or(0);
    s.reports.push(OverlayReport { index, dpr, inner_css: (inner_w, inner_h), window_rect: wr, covers_monitor: covers, ready_ms });
    if let Some(w) = app.get_webview_window(&label) { if index == 0 { let _ = w.set_focus(); } }
    if state.cli && s.reports.len() == s.frozen.len() {
        let _ = std::fs::write(state.out_dir.join("ready.json"), serde_json::to_string_pretty(&s.reports).unwrap());
    }
}

#[derive(Serialize, Clone)]
struct CaptureResult { path: String, rect: Rect }

#[tauri::command]
fn finish_capture(app: AppHandle, index: usize, rect: Rect, pointer: serde_json::Value, state: State<'_, AppState>) -> Result<CaptureResult, String> {
    let s = state.session.lock().unwrap();
    let f = s.frozen.get(index).ok_or("moniteur inconnu")?;
    let m = &f.mon;
    // Rectangle absolu (bureau virtuel) -> local au moniteur, puis découpe dans l'image figée.
    let (lx, ly) = (rect.x - m.x, rect.y - m.y);
    if lx < 0 || ly < 0 || rect.w <= 0 || rect.h <= 0 || lx + rect.w > m.w || ly + rect.h > m.h {
        return Err(format!("zone hors moniteur : {rect:?}"));
    }
    let mut rgb = Vec::with_capacity((rect.w * rect.h * 3) as usize);
    for row in ly..ly + rect.h {
        let start = ((row * m.w + lx) * 4) as usize;
        for px in f.bgra[start..start + (rect.w * 4) as usize].chunks_exact(4) { rgb.extend_from_slice(&[px[2], px[1], px[0]]); }
    }
    let path = state.out_dir.join("capture.png");
    gdi::write_png(&path, rect.w as u32, rect.h as u32, &rgb).map_err(|e| e.to_string())?;
    let res = CaptureResult { path: path.display().to_string(), rect };
    let report = serde_json::json!({
        "rect": rect, "monitor": m, "monitors": s.frozen.iter().map(|f| &f.mon).collect::<Vec<_>>(),
        "overlays": s.reports, "pointer": pointer, "freeze_ms": s.freeze_ms,
        "dpi_awareness": gdi::dpi_awareness(), "path": res.path,
    });
    std::fs::write(state.out_dir.join("result.json"), serde_json::to_string_pretty(&report).unwrap()).map_err(|e| e.to_string())?;
    drop(s);
    close_overlays(&app);
    if state.cli { app.exit(0); } else {
        let _ = app.emit("capture-done", res.clone());
        if let Some(w) = app.get_webview_window("main") { let _ = w.show(); }
    }
    Ok(res)
}

#[tauri::command]
fn log_event(line: String, state: State<'_, AppState>) {
    use std::io::Write;
    let (cx, cy) = gdi::cursor();
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(state.out_dir.join("events.log")) {
        let _ = writeln!(f, "{line} | GetCursorPos=({cx},{cy})");
    }
}

#[tauri::command]
fn cancel_capture(app: AppHandle, state: State<'_, AppState>) {
    close_overlays(&app);
    if state.cli { app.exit(1); } else if let Some(w) = app.get_webview_window("main") { let _ = w.show(); }
}

fn close_overlays(app: &AppHandle) {
    for (label, w) in app.webview_windows() { if label.starts_with("overlay-") { let _ = w.close(); } }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cli = args.iter().any(|a| a == "--capture");
    let out_dir = args.iter().position(|a| a == "--out").and_then(|i| args.get(i + 1)).map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("promptshot-etape0"));
    std::fs::create_dir_all(&out_dir).expect("dossier de sortie");

    tauri::Builder::default()
        .manage(AppState { session: Mutex::new(Session::default()), out_dir, cli })
        .register_uri_scheme_protocol("frozen", |ctx, req| {
            // http://frozen.localhost/<index> -> image figée du moniteur, en BMP (pas d'encodage coûteux).
            let state = ctx.app_handle().state::<AppState>();
            let idx: usize = req.uri().path().trim_start_matches('/').parse().unwrap_or(usize::MAX);
            let s = state.session.lock().unwrap();
            match s.frozen.get(idx) {
                Some(f) => tauri::http::Response::builder()
                    .header("Content-Type", "image/bmp")
                    .header("Access-Control-Allow-Origin", "*")
                    .body(gdi::bmp(f.mon.w, f.mon.h, &f.bgra)).unwrap(),
                None => tauri::http::Response::builder().status(404).body(vec![]).unwrap(),
            }
        })
        .invoke_handler(tauri::generate_handler![list_monitors, start_capture, overlay_info, overlay_ready, finish_capture, cancel_capture, log_event])
        .setup(move |app| {
            let h = app.handle().clone();
            if cli {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(300));
                    let h2 = h.clone();
                    let _ = h.run_on_main_thread(move || {
                        let st = h2.state::<AppState>();
                        if let Err(e) = begin_capture(&h2, &st) { eprintln!("{e}"); h2.exit(2); }
                    });
                });
            } else if let Some(w) = app.get_webview_window("main") { w.show()?; }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur Tauri");
}
