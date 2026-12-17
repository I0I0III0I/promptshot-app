//! Quick Access Overlay (cahier des charges §3) : pile de cartes après chaque capture, dans un coin de
//! l'écran du curseur. Copier, enregistrer, glisser-déposer, infos, fermer / restaurer, fermeture auto.
use crate::capture::{Mode, Rect};
use crate::screen::{self, Monitor};
use serde::Serialize;
use serde_json::json;
use std::{collections::HashMap, path::PathBuf, sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex}, time::{SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "quick";
/// Nombre de cartes visibles ; la plus ancienne sort de la pile au-delà (elle reste restaurable).
pub const MAX_CARDS: usize = 3;
/// Captures fermées gardées pour « Restaurer ».
const MAX_CLOSED: usize = 5;

pub struct Item {
    pub id: u64,
    pub png: Arc<Vec<u8>>,
    pub thumb: Arc<Vec<u8>>,
    pub w: u32,
    pub h: u32,
    pub at: SystemTime,
    pub mode: Mode,
    pub saved: Option<PathBuf>,
    pub copied: bool,
    pub presentation_shadow: Option<bool>,
    /// Écran du curseur au moment de la capture : la pile s'y affiche.
    pub monitor: Monitor,
    /// C3 : coin haut-gauche ABSOLU (physique) de la capture ; la flottante s'y ouvre à 100 %.
    pub origin: Option<(i32, i32)>,
}

#[derive(Clone, Serialize)]
pub struct ItemInfo { id: u64, w: u32, h: u32, bytes: usize, at: u64, mode: Mode, saved: Option<String>, copied: bool,
    #[serde(rename = "presentationShadow", skip_serializing_if = "Option::is_none")]
    presentation_shadow: Option<bool>,
}

impl Item {
    fn info(&self) -> ItemInfo {
        ItemInfo {
            id: self.id, w: self.w, h: self.h, bytes: self.png.len(),
            at: self.at.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
            mode: self.mode, saved: self.saved.as_ref().map(|p| p.to_string_lossy().into_owned()), copied: self.copied,
            presentation_shadow: self.presentation_shadow,
        }
    }
}

#[derive(Default)]
pub struct QuickState {
    items: Mutex<Vec<Item>>,
    closed: Mutex<Vec<Item>>,
    /// Sources immuables détenues par les fenêtres, indépendantes de l'historique borné.
    editors: Mutex<HashMap<String, Arc<EditorSnapshot>>>,
    next: AtomicU64,
}

pub(crate) struct EditorSnapshot {
    pub(crate) png: Arc<Vec<u8>>,
    thumb: Arc<Vec<u8>>,
    info: ItemInfo,
    origin: Option<(i32, i32)>,
}

impl EditorSnapshot {
    pub(crate) fn id(&self) -> u64 { self.info.id }
    /// Taille de l'original en pixels physiques.
    pub(crate) fn size(&self) -> (u32, u32) { (self.info.w, self.info.h) }
    pub(crate) fn origin(&self) -> Option<(i32, i32)> { self.origin }
    pub(crate) fn captured_at(&self) -> SystemTime { UNIX_EPOCH + std::time::Duration::from_millis(self.info.at) }
}

impl QuickState {
    /// Épingler n'admet que les cartes Quick actuelles, jamais un ID d'une autre fenêtre.
    pub(crate) fn active_snapshot(&self, id: u64) -> Option<Arc<EditorSnapshot>> {
        let items = self.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let it = items.iter().find(|i| i.id == id)?;
        Some(Arc::new(EditorSnapshot { png: it.png.clone(), thumb: it.thumb.clone(), info: it.info(), origin: it.origin }))
    }
    pub(crate) fn editor_original(&self,label:&str)->Option<Vec<u8>>{
        self.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(label).map(|s|s.png.as_ref().clone())
    }
    pub(crate) fn editor_snapshot(&self, id: u64) -> Option<Arc<EditorSnapshot>> {
        // Même ordre que push : items -> closed. Aucun appel de fenêtre sous ces verrous.
        let items = self.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let closed = self.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let editors = self.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(snapshot) = editors.values().find(|s| s.info.id == id) {
            return Some(Arc::clone(snapshot));
        }
        let it = items.iter().chain(closed.iter()).find(|i| i.id == id)?;
        Some(Arc::new(EditorSnapshot { png: it.png.clone(), thumb: it.thumb.clone(), info: it.info(), origin: it.origin }))
    }

    pub(crate) fn pin_editor(&self, label: &str, snapshot: Arc<EditorSnapshot>) {
        self.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(label.to_owned(), snapshot);
    }

    pub(crate) fn forget_editor(&self, label: &str) {
        self.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(label);
    }

    fn image(&self, id: u64, full: bool) -> Option<Vec<u8>> {
        let pick = |i: &Item| if full { i.png.as_ref().clone() } else { i.thumb.as_ref().clone() };
        let items = self.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let closed = self.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        items.iter().chain(closed.iter()).find(|i| i.id == id).map(pick).or_else(|| {
            self.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).values().find(|s| s.info.id == id)
                .map(|s| if full { s.png.as_ref().clone() } else { s.thumb.as_ref().clone() })
        })
    }

    fn info(&self, id: u64) -> Option<ItemInfo> {
        let items = self.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let closed = self.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        items.iter().chain(closed.iter()).find(|i| i.id == id).map(Item::info).or_else(|| {
            self.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).values().find(|s| s.info.id == id).map(|s| s.info.clone())
        })
    }
}

/// S14 : la fenêtre n'existe plus au démarrage (mémoire au repos < 150 Mo). Elle est créée à la
/// première capture : préchauffée pendant la sélection (`prewarm`), sinon au dépôt de la première
/// carte (`ensure`). Ensuite elle reste créée, cachée entre deux captures (comme les overlays).
static PREPARING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Crée la fenêtre si besoin, sans jamais la doubler. Hors des rappels IPC synchrones (WebView2
/// ne crée pas de vue pendant qu'il en sert une) : fil principal de la boucle, ou tâche asynchrone.
pub fn ensure(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    let built = match app.get_webview_window(LABEL) { Some(w) => Ok(w), None => build(app) };
    PREPARING.store(false, Ordering::SeqCst);
    built
}

/// Préchauffe la fenêtre en tâche de fond (file du fil principal), dès qu'une capture commence :
/// la première carte apparaît alors aussi vite qu'avant. Sans effet si elle existe ou se prépare.
pub fn prewarm(app: &AppHandle, delay_ms: u64) {
    if app.get_webview_window(LABEL).is_some() || PREPARING.swap(true, Ordering::SeqCst) { return; }
    let a = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
        let b = a.clone();
        let queued = a.run_on_main_thread(move || {
            if let Err(e) = ensure(&b) { log::warn!("accès rapide : {e}"); }
        });
        if queued.is_err() { PREPARING.store(false, Ordering::SeqCst); }
    });
}

fn build(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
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
    Ok(w)
}

/// Motif synthétique des bancs de test seulement ; la capture passe par `prepare` (fil de travail)
/// puis `push_encoded_with_presentation` (fil principal).
#[cfg(any(test, feature = "qa"))]
pub fn push(app: &AppHandle, mode: Mode, rect: Rect, bgra: &[u8], png: Vec<u8>) {
    let thumb = thumbnail(rect.w as u32, rect.h as u32, bgra.to_vec(), &png);
    push_encoded_with_presentation(app, mode, rect, png, thumb, None);
}

/// Préparation pure d'une capture BGRA : PNG d'origine puis vignette. Aucun accès à l'application
/// ni aux fenêtres : appelée depuis le fil de livraison, jamais depuis le fil principal (axe 6).
/// Le tampon est consommé : la vignette le convertit sur place, sans copie supplémentaire.
pub(crate) fn prepare(rect: Rect, bgra: Vec<u8>) -> Result<(Vec<u8>, Vec<u8>), String> {
    let (w, h) = (rect.w as u32, rect.h as u32);
    let png = screen::png(w, h, &bgra)?;
    let thumb = thumbnail(w, h, bgra, &png);
    Ok((png, thumb))
}

/// Vignette calculée depuis les pixels BGRA (pas de décodage du PNG), convertis en RGBA sur place.
fn thumbnail(w: u32, h: u32, mut bgra: Vec<u8>, png: &[u8]) -> Vec<u8> {
    for p in bgra.chunks_exact_mut(4) { p.swap(0, 2); p[3] = 255; }
    match image::RgbaImage::from_raw(w, h, bgra) {
        Some(img) => {
            // Vignette à 2× la plus grande carte (336 px × échelle 2) : nette sur écran 200 %.
            let k = (672.0 / w as f64).min(420.0 / h as f64).min(1.0);
            let t = image::imageops::thumbnail(&img, ((w as f64 * k).round() as u32).max(1), ((h as f64 * k).round() as u32).max(1));
            let mut out = std::io::Cursor::new(Vec::new());
            if let Err(e) = t.write_to(&mut out, image::ImageFormat::Png) { log::warn!("accès rapide : vignette : {e}"); }
            out.into_inner()
        }
        None => png.to_vec(),
    }
}

/// Encoded originals are immutable. Transparent WGC uses the straight-RGBA
/// encoder/thumbnail seam, never the V1 BGRA conversion that forces alpha=255.
pub(crate) fn push_encoded_with_presentation(app: &AppHandle, mode: Mode, rect: Rect, png: Vec<u8>, thumb: Vec<u8>, presentation_shadow: Option<bool>) {
    let at = SystemTime::now();
    let (w, h) = (rect.w as u32, rect.h as u32);
    let mons = screen::monitors();
    let (cx, cy) = screen::cursor();
    let monitor = mons.iter().find(|m| m.contains(cx, cy)).or_else(|| mons.iter().find(|m| m.primary))
        .or_else(|| mons.first()).cloned()
        // Aucun écran énuméré (changement de configuration en cours) : la carte reprend le rectangle capturé.
        .unwrap_or_else(|| {
            log::warn!("accès rapide : aucun écran énuméré, carte placée sur la zone capturée");
            Monitor { index: 0, name: String::new(), primary: true, x: rect.x, y: rect.y, w: rect.w.max(1), h: rect.h.max(1), scale: 1.0 }
        });
    // S14 : première capture sans préchauffage (plein écran immédiat) : la fenêtre naît ici ; sa page
    // relit la pile au chargement (quick_list), aucune carte n'est perdue.
    if let Err(e) = ensure(app) { log::warn!("accès rapide : {e}"); }
    let st = app.state::<QuickState>();
    let id = st.next.fetch_add(1, Ordering::SeqCst) + 1;
    // Arc<Vec> moves each existing buffer without reallocating/copying payload
    // (unlike converting Vec into Arc<[u8]>). Quick/pins and the bounded actor
    // retain the same immutable bytes. Restore adapters never call push.
    let (png, thumb) = (Arc::new(png), Arc::new(thumb));
    crate::history_adapter::capture(app, id, at, mode, &png, &thumb);
    {
        let mut items = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        items.push(Item { id, png, thumb, w, h, at, mode, saved: None, copied: false, monitor, presentation_shadow, origin: Some((rect.x, rect.y)) });
        while items.len() > MAX_CARDS {
            let old = items.remove(0);
            remember_closed(&st, old);
        }
    }
    changed(app);
    crate::editor::prewarm(app,id);
}

// Memory-only restore: validated store snapshot, original date, no saved/project path.
pub(crate) fn restore_history_snapshot(st: &QuickState, entry: crate::history_store::Entry, mons: &[Monitor], (cx,cy): (i32,i32)) -> Result<u64, String> {
    let mode = Mode::parse(&entry.record.mode).ok_or("mode historique invalide")?;
    let millis = u64::try_from(entry.record.captured_at).map_err(|_| "date historique invalide")?;
    let at = UNIX_EPOCH.checked_add(std::time::Duration::from_millis(millis)).ok_or("date historique invalide")?;
    let monitor = mons.iter().find(|m| m.contains(cx,cy)).or_else(|| mons.iter().find(|m|m.primary)).or_else(||mons.first()).cloned().ok_or("aucun écran disponible pour restaurer la capture")?;
    let id = st.next.fetch_add(1, Ordering::SeqCst) + 1;
    let mut items = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    items.push(Item { id, png: Arc::new(entry.original), thumb: Arc::new(entry.thumbnail), w: entry.record.width, h: entry.record.height, at, mode, saved: None, copied: false, monitor, presentation_shadow: None, origin: None });
    while items.len() > MAX_CARDS { remember_closed(st, items.remove(0)); }
    Ok(id)
}
pub(crate) fn restore_history(app: &AppHandle, entry: crate::history_store::Entry) -> Result<u64, String> {
    // Fil principal via run_on_main_thread (history_adapter), jamais un rappel IPC synchrone.
    ensure(app).map_err(|e| e.to_string())?;
    let id = restore_history_snapshot(&app.state::<QuickState>(), entry, &screen::monitors(), screen::cursor())?;
    changed(app);
    Ok(id)
}

fn remember_closed(st: &QuickState, it: Item) {
    let mut c = st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    c.push(it);
    while c.len() > MAX_CLOSED { c.remove(0); }
}

fn changed(app: &AppHandle) {
    let list = list(app);
    if list.is_empty() { hide(app); crate::editor::release_pool(app); }
    crate::logging::check("événement « quick-changed »", app.emit_to(LABEL, "quick-changed", &list));
}

fn list(app: &AppHandle) -> Vec<ItemInfo> {
    app.state::<QuickState>().items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().map(Item::info).collect()
}

fn hide(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        if let Ok(h) = w.hwnd() { screen::hide(h.0 as _); }
        crate::capture::webview_memory(&w, true);
    }
    crate::capture::test_hook_pub("quick.json", &json!({ "visible": false }));
}

fn with_item<T>(st: &QuickState, id: u64, f: impl FnOnce(&mut Item) -> T) -> Result<T, String> {
    let mut items = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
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
    st.image(id, full)
}

/// Dimensions et date d'une capture (ouverte ou fermée), pour l'éditeur.
#[tauri::command]
pub fn quick_info(id: u64, st: State<'_, QuickState>) -> Option<ItemInfo> {
    st.info(id)
}

#[tauri::command]
pub fn quick_list(app: AppHandle) -> Vec<ItemInfo> { list(&app) }

/// Copie l'image dans le presse-papiers (formats image Windows + PNG, via arboard).
#[tauri::command]
pub fn quick_copy(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<(), String> {
    let png = with_item(&st, id, |i| i.png.clone())?;
    copy_png(&png)?;
    with_item(&st, id, |i| i.copied = true)?;
    changed(&app);
    Ok(())
}

/// Presse-papiers partagé par l'accès rapide et les flottantes (C4).
pub(crate) fn copy_png(png: &[u8]) -> Result<(), String> {
    let img = image::load_from_memory(png).map_err(|e| e.to_string())?.to_rgba8();
    let (w, h) = img.dimensions();
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_image(arboard::ImageData { width: w as usize, height: h as usize, bytes: img.into_raw().into() }))
        .map_err(|e| {
            log::warn!("presse-papiers : {e}");
            "Le presse-papiers est utilisé par une autre application. Réessayez dans un instant.".to_string()
        })
}

use crate::editor::output_names::{file_name, write_unique};

/// Encode au format demandé (PNG sans perte, ou JPG qualité 90).
fn encode(png: &[u8], jpg: bool) -> Result<Vec<u8>, String> {
    if !jpg { return Ok(png.to_vec()); }
    let img = image::load_from_memory(png).map_err(|e| e.to_string())?.to_rgb8();
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90).encode_image(&img).map_err(|e| e.to_string())?;
    Ok(out)
}

pub(crate) fn save_capture(s: &crate::settings::Settings, png: &[u8], at: SystemTime) -> Result<PathBuf, String> {
    s.validate()?;
    let jpg = s.image_format == "jpg";
    let dir = PathBuf::from(&s.save_directory);
    std::fs::create_dir_all(&dir).map_err(|e| {
        // Le chemin et le code système restent dans le journal ; l'écran reçoit une phrase.
        log::warn!("dossier {} : {e}", dir.display());
        match (e.kind(), e.raw_os_error()) {
            (std::io::ErrorKind::PermissionDenied, _) => "Accès refusé au dossier d’enregistrement. Choisissez un autre dossier dans les Réglages.".to_string(),
            (_, Some(39 | 112)) => "Le disque est plein : libérez de l’espace puis réessayez.".to_string(),
            _ => "Le dossier d’enregistrement est inaccessible. Choisissez un autre dossier dans les Réglages.".to_string(),
        }
    })?;
    write_unique(&dir, &file_name(at, if jpg { "jpg" } else { "png" })?, &encode(png, jpg)?)
}

/// Enregistre dans le dossier et au format des réglages ; renvoie le chemin.
#[tauri::command]
pub fn quick_save(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<String, String> {
    let s = crate::settings::get_settings(app.clone())?;
    let (png, at) = with_item(&st, id, |i| (i.png.clone(), i.at))?;
    let path = save_capture(&s, &png, at)?;
    with_item(&st, id, |i| i.saved = Some(path.clone()))?;
    changed(&app);
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn quick_close(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<(), String> {
    let it = {
        let mut items = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let k = items.iter().position(|i| i.id == id).ok_or("capture introuvable")?;
        items.remove(k)
    };
    remember_closed(&st, it);
    changed(&app);
    Ok(())
}

// Frontière injectable : aucun accès à l'affichage dans la restauration de l'état.
fn restore_closed(st: &QuickState, mons: &[Monitor], (cx, cy): (i32, i32)) -> Result<bool, String> {
    // Même ordre que push/editor_snapshot. Résoudre avant de retirer la capture :
    // une topologie vide doit laisser une restauration ultérieure possible.
    let mut items = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut closed = st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let Some(last) = closed.last() else { return Ok(false) };
    // szDevice (Monitor.name), pas l'index d'énumération ni les coordonnées :
    // reprendre la géométrie et le DPI actuels même après réorganisation.
    // Origine absente : curseur, puis principal, puis premier écran disponible
    // si l'énumération ne marque aucun principal. Jamais d'ancienne géométrie.
    let monitor = mons.iter().find(|m| !last.monitor.name.is_empty() && m.name == last.monitor.name)
        .or_else(|| mons.iter().find(|m| m.contains(cx, cy)))
        .or_else(|| mons.iter().find(|m| m.primary))
        .or_else(|| mons.first())
        .cloned().ok_or("aucun écran disponible pour restaurer la capture")?;
    let Some(mut it) = closed.pop() else { return Ok(false) };
    // Écran déplacé ou remplacé : l'ancienne origine absolue ne désigne plus le même endroit (C3).
    if it.monitor != monitor { it.origin = None; }
    it.monitor = monitor;
    items.push(it);
    while items.len() > MAX_CARDS { closed.push(items.remove(0)); }
    while closed.len() > MAX_CLOSED { closed.remove(0); }
    Ok(true)
}

fn try_restore(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<QuickState>();
    if restore_closed(&st, &screen::monitors(), screen::cursor())? {
        // Peut venir d'une commande synchrone : création différée, la page relit la pile.
        prewarm(app, 0);
        changed(app);
    }
    Ok(())
}

/// Ramène la dernière capture fermée.
pub fn restore(app: &AppHandle) {
    if let Err(e) = try_restore(app) { log::warn!("restaurer : {e}"); }
}

#[tauri::command]
pub fn quick_restore(app: AppHandle) -> Result<(), String> { try_restore(&app) }

pub fn annotate_last(app: &AppHandle) {
    let id = app.state::<QuickState>().items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).last().map(|i| i.id);
    if let Some(id) = id { let app=app.clone();tauri::async_runtime::spawn(async move {if let Err(e)=quick_annotate(app,id).await{log::warn!("annoter : {e}");}}); }
}

fn write_drag_png(dir: &std::path::Path, png: &[u8], at: SystemTime) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    write_unique(dir, &file_name(at, "png")?, png)
}

/// Drag always gets a fresh PNG, independent of a saved JPG or externally modified file.
/// Files remain available for delayed OLE readers. Called while the mouse button is held.
#[tauri::command]
pub fn quick_drag(app: AppHandle, id: u64, st: State<'_, QuickState>) -> Result<(), String> {
    let drag_guard=app.state::<crate::export::ExportState>().enter_drag()?;
    let (png, thumb, at) = with_item(&st, id, |i| (i.png.clone(), i.thumb.clone(), i.at))?;
    let path = write_drag_png(&std::env::temp_dir().join("PromptShot"), &png, at)?;
    let a = app.clone();
    app.run_on_main_thread(move || {
        let _drag_guard=drag_guard;
        let Some(w) = a.get_webview_window(LABEL) else { return };
        let b = a.clone();
        let r = drag::start_drag(&w, drag::DragItem::Files(vec![path]), drag::Image::Raw(thumb.as_ref().clone()), move |res, _| {
            crate::capture::test_hook_pub("drag.json", &json!({ "id": id, "dropped": matches!(res, drag::DragResult::Dropped) }));
            crate::logging::check("événement « quick-drag-end »", b.emit_to(LABEL, "quick-drag-end", id));
        }, drag::Options::default());
        if let Err(e) = r { log::warn!("glisser : {e}"); }
    }).map_err(|e| e.to_string())
}

/// Annoter : ouvre l'éditeur sur cette capture ; la carte quitte la pile (elle reste restaurable).
#[tauri::command]
pub async fn quick_annotate(app: AppHandle, id: u64) -> Result<(), String> {
    let trace=crate::editor::phase::Trace::new(Some(id));
    trace.phase("annotate.ipc_entered",None);
    crate::flow(&app, json!({ "type": "OPEN", "scene": "editor" }));
    // Await real attribution; a queued request is not yet a successful opening.
    trace.phase("annotate.open_entered",None);
    let opened=crate::editor::open_traced(&app, id,&trace).await;
    trace.phase("annotate.open_returned",Some(opened.is_ok()));
    if let Err(error)=&opened { trace.error("annotate.error",error); }
    opened?;
    annotated(&app,id);
    trace.phase("annotate.completed",Some(true));
    Ok(())
}

fn annotated(app:&AppHandle,id:u64){
    let st=app.state::<QuickState>();
    let it={let mut items=st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);items.iter().position(|i|i.id==id).map(|k|items.remove(k))};
    if let Some(it)=it{remember_closed(&st,it);changed(app);}
}

/// La page mesure sa pile (px CSS) ; la fenêtre est placée dans le coin choisi de la zone de travail de
/// l'écran de la dernière capture, à 24 px du bord (design), sans prendre le focus.
#[tauri::command]
pub fn quick_layout(app: AppHandle, w: f64, h: f64, rects: Option<serde_json::Value>, st: State<'_, QuickState>) -> Result<(), String> {
    let Some(mon) = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).last().map(|i| i.monitor.clone()) else { hide(&app); return Ok(()) };
    let settings = crate::settings::snapshot(&app);
    let right = settings.quick_access_position == "bottom-right";
    let (wl, wt, wr, wb) = screen::work_area(&mon);
    let k = mon.scale;
    let Some((x,y,pw,ph)) = layout_rect((wl,wt,wr,wb), k, w, h, &settings) else { return Ok(()) };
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

fn layout_rect((wl,wt,wr,wb): (i32,i32,i32,i32), k: f64, w: f64, h: f64, settings: &crate::settings::Settings) -> Option<(i32,i32,i32,i32)> {
    if !w.is_finite() || !h.is_finite() || w <= 0.0 || h <= 0.0 { return None; }
    // La pile a 12 px de marge transparente (ombres des cartes) : les cartes restent à 24 px du bord.
    let (pw, ph, margin) = ((w * k).round() as i32, (h * k).round() as i32, (12.0 * k).round() as i32);
    let x = if settings.quick_access_position == "bottom-right" { wr - margin - pw } else { wl + margin };
    Some((x, (wb - margin - ph).max(wt), pw, ph))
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

#[cfg(test)]
#[path = "quick_history_tests.rs"]
mod history_tests;

#[cfg(test)]
mod editor_lifetime_tests {
    use super::*;

    #[test]
    fn pinned_original_is_window_owned_and_outlives_quick_eviction() {
        let st = QuickState::default();
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(item(1));
        let pins = crate::pinned::PinnedState::default();
        let snapshot = st.active_snapshot(1).unwrap();
        let weak = Arc::downgrade(&snapshot);
        let a = pins.retain(snapshot);
        let b = pins.retain(st.active_snapshot(1).unwrap());
        let payload = Arc::downgrade(&pins.original(&a).unwrap());
        let it = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(0); remember_closed(&st, it);
        for id in 2..=12 { remember_closed(&st, item(id)); }
        assert!(st.active_snapshot(1).is_none());
        assert!(st.image(1, true).is_none(), "pins must not leak into global ID lookup");
        assert_eq!(&*pins.original(&a).unwrap(), &vec![1; 12]);
        assert!(pins.original("quick").is_none());
        assert!(pins.original("pinned-unknown").is_none());
        pins.forget(&a); pins.forget(&a);
        assert!(weak.upgrade().is_none());
        assert!(payload.upgrade().is_some(), "second window still owns the same original bytes");
        assert_eq!(&*pins.original(&b).unwrap(), &vec![1; 12]);
        pins.forget(&b);
        assert!(payload.upgrade().is_none(), "last owner must release the original buffer");
        assert!(pins.original(&b).is_none());
        assert_eq!(st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len(), MAX_CLOSED);
    }

    #[test]
    fn failed_pinned_creation_releases_reservation_without_consuming_source() {
        let st = QuickState::default(); st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(item(1));
        let pins = crate::pinned::PinnedState::default();
        let snapshot = st.active_snapshot(1).unwrap();
        let weak = Arc::downgrade(&snapshot);
        let label = pins.retain(snapshot);
        pins.forget(&label); // same rollback used by build failure
        assert!(weak.upgrade().is_none());
        assert!(pins.original(&label).is_none());
        assert_eq!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len(), 1);
        assert_eq!(st.image(1, true), Some(vec![1; 12]));
        assert!(st.active_snapshot(999).is_none());
    }

    #[test]
    fn pin_admission_rejects_other_callers_and_editor_only_ids() {
        let st = QuickState::default(); st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(item(1));
        assert!(crate::pinned::admit("quick", &st, 1).is_ok());
        for caller in ["hub", "editor-1", "pinned-1", "quick-extra"] {
            assert!(crate::pinned::admit(caller, &st, 1).is_err());
        }
        st.pin_editor("editor-1", st.editor_snapshot(1).unwrap());
        let it = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(0); remember_closed(&st, it);
        assert!(crate::pinned::admit("quick", &st, 1).is_err());
        assert!(st.editor_original("editor-1").is_some());
    }

    #[test]
    fn restore_keeps_origin_when_cursor_is_on_another_monitor() {
        let st = QuickState::default();
        let original = item(1).monitor.clone();
        let other = Monitor { index: 1, name: "other".into(), primary: false,
            x: 4, ..original.clone() };
        remember_closed(&st, item(1));
        assert_eq!(restore_closed(&st, &[original.clone(), other], (5, 1)), Ok(true));
        assert_eq!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).last().unwrap().monitor, original);
        assert!(st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_empty());
    }

    #[test]
    fn restore_refreshes_origin_geometry_scale_and_index_after_topology_change() {
        let st = QuickState::default();
        let original = item(1).monitor.clone();
        let moved = Monitor { index: 7, x: -1920, y: -100, w: 1920, h: 1080,
            scale: 2.0, primary: false, ..original.clone() };
        // Même ancien index et ancien rectangle, mais autre appareil.
        let replacement = Monitor { name: "replacement".into(), ..original };
        remember_closed(&st, Item { origin: Some((1, 1)), ..item(1) });
        assert_eq!(restore_closed(&st, &[replacement, moved.clone()], (1, 1)), Ok(true));
        let items = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        assert_eq!(items[0].monitor, moved);
        let settings = crate::settings::Settings::default();
        assert_eq!(layout_rect((-1920, -100, 0, 980), items[0].monitor.scale,
            272.0, 200.0, &settings), Some((-1896, 556, 544, 400)));
        // C3 : l'origine de capture n'est plus valable sur la nouvelle topologie.
        assert_eq!(items[0].origin, None);
    }

    #[test]
    fn restore_disconnected_origin_uses_current_cursor_monitor() {
        let st = QuickState::default();
        let primary = Monitor { name: "primary".into(), ..item(1).monitor };
        let cursor = Monitor { name: "cursor".into(), index: 1, primary: false,
            x: -100, y: -20, w: 100, h: 100, scale: 1.5 };
        remember_closed(&st, item(1));
        assert_eq!(restore_closed(&st, &[primary, cursor.clone()], (-50, 0)), Ok(true));
        assert_eq!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner)[0].monitor, cursor);
    }

    #[test]
    fn restore_disconnected_origin_and_cursor_outside_uses_primary() {
        let st = QuickState::default();
        let first = Monitor { name: "first".into(), primary: false, ..item(1).monitor };
        let primary = Monitor { name: "primary".into(), index: 1, x: 4,
            ..item(1).monitor };
        remember_closed(&st, item(1));
        assert_eq!(restore_closed(&st, &[first, primary.clone()], (999, 999)), Ok(true));
        assert_eq!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner)[0].monitor, primary);
    }

    #[test]
    fn restore_without_monitors_errors_without_consuming_closed_capture() {
        let st = QuickState::default();
        remember_closed(&st, item(1));
        assert_eq!(restore_closed(&st, &[], (1, 1)),
            Err("aucun écran disponible pour restaurer la capture".into()));
        assert!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_empty());
        let closed = st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        assert_eq!(closed.len(), 1);
        assert_eq!(closed[0].id, 1);
        assert_eq!(closed[0].monitor, item(1).monitor);
    }

    #[test]
    fn restore_missing_primary_flag_uses_first_existing_monitor() {
        let st = QuickState::default();
        let available = Monitor { name: "available".into(), primary: false, ..item(1).monitor };
        remember_closed(&st, item(1));
        assert_eq!(restore_closed(&st, &[available.clone()], (999, 999)), Ok(true));
        assert_eq!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner)[0].monitor, available);
    }

    #[test]
    fn restore_empty_history_is_noop_even_without_monitors() {
        let st = QuickState::default();
        assert_eq!(restore_closed(&st, &[], (0, 0)), Ok(false));
        assert!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_empty());
    }

    #[test]
    fn restore_preserves_lifo_payload_and_bounded_stacks() {
        let st = QuickState::default();
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).extend((1..=3).map(item));
        for id in 4..=8 { remember_closed(&st, item(id)); }
        let before = serde_json::to_value(st.info(8).unwrap()).unwrap();
        let png = st.image(8, true);
        let thumb = st.image(8, false);
        assert_eq!(restore_closed(&st, &[item(1).monitor], (0, 0)), Ok(true));
        assert_eq!(st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().map(|i| i.id).collect::<Vec<_>>(), vec![2, 3, 8]);
        assert_eq!(st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().map(|i| i.id).collect::<Vec<_>>(), vec![4, 5, 6, 7, 1]);
        assert_eq!(serde_json::to_value(st.info(8).unwrap()).unwrap(), before);
        assert_eq!(st.image(8, true), png);
        assert_eq!(st.image(8, false), thumb);
    }

    #[test]
    fn quick_formats_are_real_codecs_and_drag_is_always_fresh_png() {
        let dir = tempfile::tempdir().unwrap();
        let image = image::RgbImage::from_pixel(8, 5, image::Rgb([220, 30, 80]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let png = bytes.into_inner();
        assert_eq!(encode(&png, false).unwrap(), png);
        let jpg = encode(&png, true).unwrap();
        assert_eq!(image::guess_format(&jpg).unwrap(), image::ImageFormat::Jpeg);
        let decoded = image::load_from_memory(&jpg).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (8,5));
        std::fs::write(dir.path().join("saved.jpg"), &jpg).unwrap();
        let drag = write_drag_png(dir.path(), &png, UNIX_EPOCH).unwrap();
        assert_eq!(drag.extension().unwrap(), "png");
        assert_eq!(std::fs::read(drag).unwrap(), png);
    }

    #[test]
    fn capture_preparation_is_pure_and_runs_off_the_ui_thread() {
        // Axe 6 : PNG + vignette calculés sans AppHandle, depuis un fil de travail quelconque.
        let (w, h) = (1344usize, 210usize);
        let mut bgra = Vec::with_capacity(w * h * 4);
        for _ in 0..w * h { bgra.extend_from_slice(&[10, 20, 200, 0]); } // B, G, R, alpha nul
        let rect = Rect { x: -5, y: 7, w: w as i32, h: h as i32 };
        let (png, thumb) = std::thread::spawn(move || prepare(rect, bgra)).join().unwrap().unwrap();
        let full = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_eq!(full.dimensions(), (w as u32, h as u32));
        assert_eq!(full.get_pixel(3, 3).0, [200, 20, 10, 255]);
        let small = image::load_from_memory(&thumb).unwrap().to_rgba8();
        // Plus grande carte à 2× : 672 × 420 au maximum, proportions gardées, opaque.
        assert_eq!(small.dimensions(), (672, 105));
        assert_eq!(small.get_pixel(0, 0).0, [200, 20, 10, 255]);
        // Petite capture : pas d'agrandissement.
        let tiny = prepare(Rect { x: 0, y: 0, w: 2, h: 1 }, vec![1, 2, 3, 4, 5, 6, 7, 8]).unwrap().1;
        assert_eq!(image::load_from_memory(&tiny).unwrap().to_rgba8().into_raw(), vec![3, 2, 1, 255, 7, 6, 5, 255]);
        // Tampon incohérent : erreur rendue à l'appelant, jamais de panique.
        assert!(prepare(Rect { x: 0, y: 0, w: 4, h: 4 }, vec![0; 8]).is_err());
    }

    #[test]
    fn capture_delivery_prepares_before_posting_to_the_main_thread() {
        let source = include_str!("capture.rs");
        let deliver = source.split("fn deliver_with_presentation").nth(1).unwrap().split("\n#[tauri::command]").next().unwrap();
        let (worker, gui) = deliver.split_once("run_on_main_thread").unwrap();
        assert!(worker.contains("crate::quick::prepare(rect, pixels)"));
        assert!(gui.contains("push_encoded_with_presentation(&a, mode, rect, png, thumb, presentation_shadow)"));
        for heavy in ["prepare(", "screen::png", "thumbnail", "to_vec()"] { assert!(!gui.contains(heavy), "{heavy}"); }
    }

    #[test]
    fn quick_save_consumes_directory_and_codec_without_overwriting() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = crate::settings::Settings::default();
        s.save_directory = dir.path().join("chosen").to_string_lossy().into_owned();
        let image = image::RgbImage::from_pixel(7, 4, image::Rgb([120, 80, 60]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let png = bytes.into_inner();
        for (format, codec) in [("png", image::ImageFormat::Png), ("jpg", image::ImageFormat::Jpeg)] {
            s.image_format = format.into();
            let path = save_capture(&s, &png, UNIX_EPOCH).unwrap();
            assert_eq!(path.parent().unwrap(), std::path::Path::new(&s.save_directory));
            assert_eq!(path.extension().unwrap(), format);
            let bytes = std::fs::read(&path).unwrap();
            assert_eq!(image::guess_format(&bytes).unwrap(), codec);
            let decoded = image::load_from_memory(&bytes).unwrap();
            assert_eq!((decoded.width(), decoded.height()), (7,4));
            let again = save_capture(&s, &png, UNIX_EPOCH).unwrap();
            assert_ne!(path, again); assert_eq!(std::fs::read(path).unwrap(), bytes);
        }
    }

    #[test]
    fn quick_layout_consumes_position_on_negative_scaled_monitor() {
        let mut s = crate::settings::Settings::default();
        let area = (-1920, -100, 0, 980);
        let (x,y,w,h) = layout_rect(area, 1.5, 272.0, 200.0, &s).unwrap();
        // C15 : marge native 12 px (+ 12 px de marge transparente dans la pile) au lieu de 24 px.
        assert_eq!((x,y,w,h), (-1920+18, 980-18-300, 408, 300));
        s.quick_access_position = "bottom-right".into();
        assert_eq!(layout_rect(area, 1.5, 272.0, 200.0, &s).unwrap(), (-18-408, y, w, h));
        assert!(layout_rect(area, 1.5, f64::NAN, 200.0, &s).is_none());
    }

    #[test]
    fn window_alpha_original_survives_quick_pin_close_png_save_and_editor_original() {
        let raster=crate::window_pixels::from_wgc_bgra(4,1,16,&[99,88,77,0,20,60,100,128,50,25,10,64,24,80,200,255]).unwrap();
        let png=crate::window_pixels::transparent_png(&raster).unwrap();
        let thumb=crate::window_pixels::thumbnail_png(&raster).unwrap();
        let mut i=item(1);i.w=4;i.h=1;i.png=Arc::new(png.clone());i.thumb=Arc::new(thumb.clone());i.mode=Mode::Window;
        let st=QuickState::default();st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(i);
        st.pin_editor("SYNTH-alpha-editor",st.editor_snapshot(1).unwrap());
        let i=st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(0);remember_closed(&st,i);
        assert_eq!(st.image(1,true).unwrap(),png);assert_eq!(st.image(1,false).unwrap(),thumb);
        let bytes=encode(&st.image(1,true).unwrap(),false).unwrap();
        assert_eq!(image::load_from_memory(&bytes).unwrap().to_rgba8().as_raw(),&raster.rgba);
        let dir=tempfile::tempdir().unwrap();
        let mut settings=crate::settings::Settings::default();settings.image_format="png".into();settings.save_directory=dir.path().to_string_lossy().into_owned();
        let saved=save_capture(&settings,&bytes,UNIX_EPOCH).unwrap();assert_eq!(std::fs::read(saved).unwrap(),png);
        st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();assert_eq!(st.editor_original("SYNTH-alpha-editor").unwrap(),png);
    }

    #[test]
    fn destroyed_window_releases_only_its_own_assets() {
        let st = QuickState::default();
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).extend([item(1), item(2)]);
        st.pin_editor("editor-1", st.editor_snapshot(1).unwrap());
        st.pin_editor("editor-2", st.editor_snapshot(2).unwrap());
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
        st.forget_editor("editor-pool");
        st.forget_editor("editor-1");
        assert!(st.image(1, true).is_none());
        assert!(st.image(1, false).is_none());
        assert!(st.info(1).is_none());
        assert!(st.editor_snapshot(1).is_none());
        assert_eq!(st.image(2, true), Some(vec![2; 12]));
        st.forget_editor("editor-2");
        assert!(st.info(2).is_none());
    }

    #[test]
    fn late_destroy_of_old_owner_does_not_release_reopened_capture() {
        let st = QuickState::default();
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(item(1));
        let snapshot = st.editor_snapshot(1).unwrap();
        let weak = Arc::downgrade(&snapshot);
        st.pin_editor("editor-old", snapshot);
        let reopened = st.editor_snapshot(1).unwrap();
        assert!(Arc::ptr_eq(&weak.upgrade().unwrap(), &reopened));
        st.pin_editor("editor-new", reopened);
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
        st.forget_editor("editor-old");
        st.forget_editor("editor-old");
        assert_eq!(st.image(1, true), Some(vec![1; 12]));
        st.forget_editor("editor-new");
        assert!(weak.upgrade().is_none(), "last owner must free the snapshot");
        assert!(st.info(1).is_none());
    }

    #[test]
    fn failed_open_preparation_does_not_pin_or_remove_history() {
        let st = QuickState::default();
        remember_closed(&st, item(1));
        let prepared = st.editor_snapshot(1).unwrap();
        let weak = Arc::downgrade(&prepared);
        drop(prepared); // create() failed, before a window could own it.
        assert!(weak.upgrade().is_none());
        assert!(st.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_empty());
        assert_eq!(st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len(), 1);
        assert!(st.editor_snapshot(999).is_none());
        st.pin_editor("editor-retry", st.editor_snapshot(1).unwrap());
        st.forget_editor("editor-retry");
        assert!(st.info(1).is_some(), "closing an editor must not erase restore history");
        st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
        assert!(st.image(1, true).is_none());
    }

    #[test]
    fn multiple_open_captures_outlive_history_and_release_independently() {
        let st = QuickState::default();
        for id in 1..=8 {
            st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(item(id));
            st.pin_editor(&format!("editor-{id}"), st.editor_snapshot(id).unwrap());
            let it = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(0);
            remember_closed(&st, it);
        }
        for id in 9..=16 { remember_closed(&st, item(id)); }
        assert_eq!(st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len(), MAX_CLOSED);
        for id in 1..=8 {
            assert_eq!(st.image(id, true), Some(vec![id as u8; 12]));
            assert_eq!(st.image(id, false), Some(vec![id as u8; 3]));
            assert_eq!(st.info(id).unwrap().id, id);
            st.forget_editor(&format!("editor-{id}"));
            assert!(st.image(id, true).is_none());
            assert!(st.info(id).is_none());
        }
        assert!(st.editors.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_empty());
    }

    fn item(id: u64) -> Item {
        Item {
            id, png: Arc::new(vec![id as u8; 12]), thumb: Arc::new(vec![id as u8; 3]),
            w: 4, h: 3, at: UNIX_EPOCH + std::time::Duration::from_secs(id),
            mode: Mode::Area, saved: Some(PathBuf::from("capture.png")), copied: true, presentation_shadow: None, origin: None,
            monitor: Monitor { index: 0, name: "test".into(), primary: true,
                x: 0, y: 0, w: 4, h: 3, scale: 1.0 },
        }
    }

    #[test]
    fn editor_assets_survive_bounded_history_eviction() {
        let st = QuickState::default();
        st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(item(1));
        let snapshot = st.editor_snapshot(1).unwrap();
        st.pin_editor("editor-1", snapshot);
        let it = st.items.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(0);
        remember_closed(&st, it);
        for id in 2..=12 { remember_closed(&st, item(id)); }
        assert_eq!(st.closed.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len(), MAX_CLOSED);
        assert_eq!(st.image(1, true), Some(vec![1; 12]));
        assert_eq!(st.image(1, false), Some(vec![1; 3]));
        assert_eq!(serde_json::to_value(st.info(1).unwrap()).unwrap(), json!({
            "id": 1, "w": 4, "h": 3, "bytes": 12, "at": 1000,
            "mode": "area", "saved": "capture.png", "copied": true,
        }));
    }
}
