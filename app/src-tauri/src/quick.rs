//! Quick Access Overlay (cahier des charges §3) : pile de cartes après chaque capture, dans un coin de
//! l'écran du curseur. Copier, enregistrer, glisser-déposer, infos, fermer / restaurer, fermeture auto.
use crate::capture::{Mode, Rect};
use crate::screen::{self, Monitor};
use serde::Serialize;
use serde_json::json;
use std::{path::PathBuf, sync::{atomic::{AtomicU64, Ordering}, Mutex}, time::{SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "quick";
/// Nombre de cartes visibles ; la plus ancienne sort de la pile au-delà (elle reste restaurable).
pub const MAX_CARDS: usize = 3;
/// Captures fermées gardées pour « Restaurer ».
const MAX_CLOSED: usize = 5;

pub struct Item {
    pub id: u64,
    pub png: Vec<u8>,
    pub thumb: Vec<u8>,
    pub w: u32,
    pub h: u32,
    pub at: SystemTime,
    pub mode: Mode,
    pub saved: Option<PathBuf>,
    pub copied: bool,
    /// Écran du curseur au moment de la capture : la pile s'y affiche.
    pub monitor: Monitor,
}

#[derive(Serialize)]
pub struct ItemInfo { id: u64, w: u32, h: u32, bytes: usize, at: u64, mode: Mode, saved: Option<String>, copied: bool }

impl Item {
    fn info(&self) -> ItemInfo {
        ItemInfo {
            id: self.id, w: self.w, h: self.h, bytes: self.png.len(),
            at: self.at.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
            mode: self.mode, saved: self.saved.as_ref().map(|p| p.to_string_lossy().into_owned()), copied: self.copied,
        }
    }
}

#[derive(Default)]
pub struct QuickState {
    items: Mutex<Vec<Item>>,
    closed: Mutex<Vec<Item>>,
    next: AtomicU64,
}

/// Fenêtre créée une fois au démarrage, cachée (même principe que les overlays de capture).
pub fn prepare(app: &AppHandle) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?w=quick".into()))
        .title("PromptShot — accès rapide")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .build()?;
    // La pile n'apparaît jamais dans les captures suivantes (ni dans l'écran figé).
    screen::exclude_from_capture(w.hwnd()?.0 as _);
    crate::capture::webview_memory(&w, true);
    Ok(())
}

/// Nouvelle capture : vignette calculée depuis les pixels BGRA (pas de décodage du PNG).
pub fn push(app: &AppHandle, mode: Mode, rect: Rect, bgra: &[u8], png: Vec<u8>) {
    let (w, h) = (rect.w as u32, rect.h as u32);
    let mut rgba = bgra.to_vec();
    for p in rgba.chunks_exact_mut(4) { p.swap(0, 2); p[3] = 255; }
    let thumb = match image::RgbaImage::from_raw(w, h, rgba) {
        Some(img) => {
            // Vignette à 2× la plus grande carte (336 px × échelle 2) : nette sur écran 200 %.
            let k = (672.0 / w as f64).min(420.0 / h as f64).min(1.0);
            let t = image::imageops::thumbnail(&img, ((w as f64 * k).round() as u32).max(1), ((h as f64 * k).round() as u32).max(1));
            let mut out = std::io::Cursor::new(Vec::new());
            let _ = t.write_to(&mut out, image::ImageFormat::Png);
            out.into_inner()
        }
        None => png.clone(),
    };
    let mons = screen::monitors();
    let (cx, cy) = screen::cursor();
    let monitor = mons.iter().find(|m| m.contains(cx, cy)).or_else(|| mons.iter().find(|m| m.primary)).cloned()
        .unwrap_or_else(|| mons[0].clone());
    let st = app.state::<QuickState>();
    let id = st.next.fetch_add(1, Ordering::SeqCst) + 1;
    {
        let mut items = st.items.lock().unwrap();
        items.push(Item { id, png, thumb, w, h, at: SystemTime::now(), mode, saved: None, copied: false, monitor });
        while items.len() > MAX_CARDS {
            let old = items.remove(0);
            remember_closed(&st, old);
        }
    }
    changed(app);
    crate::editor::prewarm(app);
}

fn remember_closed(st: &QuickState, it: Item) {
    let mut c = st.closed.lock().unwrap();
    c.push(it);
    while c.len() > MAX_CLOSED { c.remove(0); }
}

fn changed(app: &AppHandle) {
    let list = list(app);
    if list.is_empty() { hide(app); crate::editor::release_pool(app); }
    let _ = app.emit_to(LABEL, "quick-changed", &list);
}

fn list(app: &AppHandle) -> Vec<ItemInfo> {
    app.state::<QuickState>().items.lock().unwrap().iter().map(Item::info).collect()
}

fn hide(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        if let Ok(h) = w.hwnd() { screen::hide(h.0 as _); }
        crate::capture::webview_memory(&w, true);
    }
    crate::capture::test_hook_pub("quick.json", &json!({ "visible": false }));
}

fn with_item<T>(st: &QuickState, id: u64, f: impl FnOnce(&mut Item) -> T) -> Result<T, String> {
    let mut items = st.items.lock().unwrap();
    let it = items.iter_mut().find(|i| i.id == id).ok_or("capture introuvable")?;
    Ok(f(it))
}

/// Images servies par le protocole « quick » : http://quick.localhost/<id> (vignette),
/// http://quick.localhost/<id>/full (PNG d'origine, pour l'éditeur). Les captures fermées restent lisibles.
pub fn thumb(app: &AppHandle, path: &str) -> Option<Vec<u8>> {
    let mut parts = path.trim_start_matches('/').split(['/', '?']);
    let id: u64 = parts.next()?.parse().ok()?;
    let full = parts.next() == Some("full");
    let st = app.state::<QuickState>();
    let pick = |i: &Item| if full { i.png.clone() } else { i.thumb.clone() };
    if let Some(v) = st.items.lock().unwrap().iter().find(|i| i.id == id).map(pick) { return Some(v); }
    let r = st.closed.lock().unwrap().iter().find(|i| i.id == id).map(pick);
    r
}

/// Dimensions et date d'une capture (ouverte ou fermée), pour l'éditeur.
#[tauri::command]
pub fn quick_info(id: u64, st: State<'_, QuickState>) -> Option<ItemInfo> {
    if let Some(i) = st.items.lock().unwrap().iter().find(|i| i.id == id) { return Some(i.info()); }
    let r = st.closed.lock().unwrap().iter().find(|i| i.id == id).map(Item::info);
    r
}

#[tauri::command]
pub fn quick_list(app: AppHandle) -> Vec<ItemInfo> { list(&app) }

/// Copie l'image dans le presse-papiers (formats image Windows + PNG, via arboard).
#[tauri::command]
pub fn quick_copy(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<(), String> {
    let png = with_item(&st, id, |i| i.png.clone())?;
    let img = image::load_from_memory(&png).map_err(|e| e.to_string())?.to_rgba8();
    let (w, h) = img.dimensions();
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_image(arboard::ImageData { width: w as usize, height: h as usize, bytes: img.into_raw().into() }))
        .map_err(|e| format!("presse-papiers : {e}"))?;
    with_item(&st, id, |i| i.copied = true)?;
    changed(&app);
    Ok(())
}

/// Nom de fichier horodaté, en heure locale : « PromptShot 2026-10-29 à 12.03.45.png ».
fn file_name(at: SystemTime, ext: &str) -> String {
    use windows_sys::Win32::{Foundation::{FILETIME, SYSTEMTIME}, System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime}};
    let t = at.duration_since(UNIX_EPOCH).unwrap_or_default();
    let ft100 = (t.as_nanos() / 100) as u64 + 116_444_736_000_000_000;
    let ft = FILETIME { dwLowDateTime: ft100 as u32, dwHighDateTime: (ft100 >> 32) as u32 };
    let (mut utc, mut loc): (SYSTEMTIME, SYSTEMTIME) = unsafe { (std::mem::zeroed(), std::mem::zeroed()) };
    unsafe { FileTimeToSystemTime(&ft, &mut utc); SystemTimeToTzSpecificLocalTime(std::ptr::null(), &utc, &mut loc); }
    format!("PromptShot {:04}-{:02}-{:02} à {:02}.{:02}.{:02}.{ext}", loc.wYear, loc.wMonth, loc.wDay, loc.wHour, loc.wMinute, loc.wSecond)
}

fn unique(dir: &std::path::Path, name: &str) -> PathBuf {
    let p = dir.join(name);
    if !p.exists() { return p; }
    let (stem, ext) = name.rsplit_once('.').unwrap_or((name, ""));
    (2..).map(|n| dir.join(format!("{stem} ({n}).{ext}"))).find(|p| !p.exists()).unwrap()
}

/// Encode au format demandé (PNG sans perte, ou JPG qualité 90).
fn encode(png: &[u8], jpg: bool) -> Result<Vec<u8>, String> {
    if !jpg { return Ok(png.to_vec()); }
    let img = image::load_from_memory(png).map_err(|e| e.to_string())?.to_rgb8();
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90).encode_image(&img).map_err(|e| e.to_string())?;
    Ok(out)
}

/// Enregistre dans le dossier et au format des réglages ; renvoie le chemin.
#[tauri::command]
pub fn quick_save(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<String, String> {
    let s = crate::settings::get_settings(app.clone())?;
    let jpg = s.image_format == "jpg";
    let (png, at) = with_item(&st, id, |i| (i.png.clone(), i.at))?;
    let dir = PathBuf::from(&s.save_directory);
    std::fs::create_dir_all(&dir).map_err(|e| format!("dossier {} : {e}", dir.display()))?;
    let path = unique(&dir, &file_name(at, if jpg { "jpg" } else { "png" }));
    std::fs::write(&path, encode(&png, jpg)?).map_err(|e| format!("écriture : {e}"))?;
    with_item(&st, id, |i| i.saved = Some(path.clone()))?;
    changed(&app);
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn quick_close(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<(), String> {
    let it = {
        let mut items = st.items.lock().unwrap();
        let k = items.iter().position(|i| i.id == id).ok_or("capture introuvable")?;
        items.remove(k)
    };
    remember_closed(&st, it);
    changed(&app);
    Ok(())
}

/// Ramène la dernière capture fermée (sur l'écran du curseur actuel).
pub fn restore(app: &AppHandle) {
    let st = app.state::<QuickState>();
    let Some(mut it) = st.closed.lock().unwrap().pop() else { return };
    let mons = screen::monitors();
    let (cx, cy) = screen::cursor();
    if let Some(m) = mons.iter().find(|m| m.contains(cx, cy)) { it.monitor = m.clone(); }
    {
        let mut items = st.items.lock().unwrap();
        items.push(it);
        while items.len() > MAX_CARDS { let old = items.remove(0); remember_closed(&st, old); }
    }
    changed(app);
}

#[tauri::command]
pub fn quick_restore(app: AppHandle) { restore(&app); }

pub fn annotate_last(app: &AppHandle) {
    let id = app.state::<QuickState>().items.lock().unwrap().last().map(|i| i.id);
    if let Some(id) = id { let _ = quick_annotate(app.clone(), id); }
}

/// Glisser-déposer vers une autre application : un vrai fichier PNG (dossier temporaire, ou le fichier
/// déjà enregistré), avec la vignette comme image de glisser. Appelé pendant que le bouton est enfoncé.
#[tauri::command]
pub fn quick_drag(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<(), String> {
    let (png, thumb, at, saved) = with_item(&st, id, |i| (i.png.clone(), i.thumb.clone(), i.at, i.saved.clone()))?;
    let path = match saved {
        Some(p) if p.exists() => p,
        _ => {
            let dir = std::env::temp_dir().join("PromptShot");
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let p = dir.join(file_name(at, "png"));
            std::fs::write(&p, &png).map_err(|e| e.to_string())?;
            p
        }
    };
    let a = app.clone();
    app.run_on_main_thread(move || {
        let Some(w) = a.get_webview_window(LABEL) else { return };
        let b = a.clone();
        let r = drag::start_drag(&w, drag::DragItem::Files(vec![path]), drag::Image::Raw(thumb), move |res, _| {
            crate::capture::test_hook_pub("drag.json", &json!({ "id": id, "dropped": matches!(res, drag::DragResult::Dropped) }));
            let _ = b.emit_to(LABEL, "quick-drag-end", id);
        }, drag::Options::default());
        if let Err(e) = r { eprintln!("glisser : {e}"); }
    }).map_err(|e| e.to_string())
}

/// Annoter : ouvre l'éditeur sur cette capture ; la carte quitte la pile (elle reste restaurable).
#[tauri::command]
pub fn quick_annotate(app: AppHandle, id: u64) -> Result<(), String> {
    crate::flow(&app, json!({ "type": "OPEN", "scene": "editor" }));
    crate::editor::open(&app, id)?;
    let st = app.state::<QuickState>();
    let it = { let mut items = st.items.lock().unwrap(); items.iter().position(|i| i.id == id).map(|k| items.remove(k)) };
    if let Some(it) = it { remember_closed(&st, it); changed(&app); }
    Ok(())
}

/// La page mesure sa pile (px CSS) ; la fenêtre est placée dans le coin choisi de la zone de travail de
/// l'écran de la dernière capture, à 24 px du bord (design), sans prendre le focus.
#[tauri::command]
pub fn quick_layout(app: AppHandle, w: f64, h: f64, rects: Option<serde_json::Value>, st: State<'_, QuickState>) -> Result<(), String> {
    let Some(mon) = st.items.lock().unwrap().last().map(|i| i.monitor.clone()) else { hide(&app); return Ok(()) };
    if w <= 0.0 || h <= 0.0 { return Ok(()); }
    let right = crate::settings::get_settings(app.clone()).map(|s| s.quick_access_position == "bottom-right").unwrap_or(false);
    let (wl, wt, wr, wb) = screen::work_area(&mon);
    let k = mon.scale;
    let (pw, ph, margin) = ((w * k).round() as i32, (h * k).round() as i32, (24.0 * k).round() as i32);
    let x = if right { wr - margin - pw } else { wl + margin };
    let y = (wb - margin - ph).max(wt);
    let win = app.get_webview_window(LABEL).ok_or("fenêtre absente")?;
    crate::capture::webview_memory(&win, false);
    let hwnd = win.hwnd().map_err(|e| e.to_string())?.0 as _;
    screen::place_rect(hwnd, x, y, pw, ph, true);
    // Sorties de test : rectangles des boutons en pixels physiques absolus.
    let abs = rects.map(|r| abs_rects(&r, x, y, k)).unwrap_or(json!(null));
    crate::capture::test_hook_pub("quick.json", &json!({
        "visible": true, "window": [x, y, pw, ph], "monitor": mon, "work_area": [wl, wt, wr, wb],
        "position": if right { "bottom-right" } else { "bottom-left" }, "items": list(&app), "rects": abs,
    }));
    Ok(())
}

fn abs_rects(v: &serde_json::Value, x: i32, y: i32, k: f64) -> serde_json::Value {
    match v {
        serde_json::Value::Object(m) => serde_json::Value::Object(m.iter().map(|(n, v)| (n.clone(), abs_rects(v, x, y, k))).collect()),
        serde_json::Value::Array(a) if a.len() == 4 && a.iter().all(|n| n.is_number()) => {
            let f = |i: usize| a[i].as_f64().unwrap_or(0.0) * k;
            json!([(x as f64 + f(0)).round(), (y as f64 + f(1)).round(), f(2).round(), f(3).round()])
        }
        other => other.clone(),
    }
}
