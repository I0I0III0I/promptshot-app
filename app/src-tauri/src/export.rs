//! Flattened editor output. No capture IDs, project JSON, source paths or originals.
//! Axe 7 de l'audit : les pixels arrivent en corps binaire brut (InvokeBody::Raw), jamais en base64.

/// Pixels « canoniques » : dimensions et longueur validées, RVB remis à zéro sous un alpha nul.
/// Copier les reçoit tels quels ; Enregistrer / Glisser les encodent en PNG (sans perte : mêmes pixels).
fn canonical_pixels(w: u32, h: u32, mut rgba: Vec<u8>) -> Result<Vec<u8>, String> {
    if w == 0
        || h == 0
        || w > 16384
        || h > 16384
        || u64::from(w) * u64::from(h) > 67108864
        || rgba.len() as u64 != u64::from(w) * u64::from(h) * 4
    {
        return Err("Image trop grande pour l’export (64 mégapixels au maximum).".into());
    }
    for p in rgba.chunks_exact_mut(4) {
        if p[3] == 0 {
            p[..3].fill(0);
        }
    }
    Ok(rgba)
}
/// PNG neuf (IHDR, IDAT, IEND seulement) à partir de pixels déjà canoniques.
fn encode_png(w: u32, h: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut e = png::Encoder::new(&mut out, w, h);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        let mut writer = e.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out)
}
#[cfg(test)]
fn canonical_png(w: u32, h: u32, rgba: Vec<u8>) -> Result<Vec<u8>, String> {
    encode_png(w, h, &canonical_pixels(w, h, rgba)?)
}
use std::{
    collections::HashSet,
    io::Write,
    path::Path,
    sync::{Arc, Mutex},
};
use tauri::Manager;
#[derive(Default)]
pub struct ExportState(Arc<Mutex<HashSet<String>>>);
pub(crate) struct OperationGuard {
    owners: Arc<Mutex<HashSet<String>>>,
    label: String,
}
impl Drop for OperationGuard {
    fn drop(&mut self) {
        self.owners.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&self.label);
    }
}
impl ExportState {
    pub(crate) fn enter_drag(&self) -> Result<OperationGuard, String> {
        self.enter("@ole-drag")
    }
    fn enter(&self, label: &str) -> Result<OperationGuard, String> {
        if !self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(label.to_owned()) {
            return Err("Un export est déjà en cours. Patientez un instant.".into());
        }
        Ok(OperationGuard {
            owners: self.0.clone(),
            label: label.into(),
        })
    }
}
fn drag_allowed(pressed: bool, owner_foreground: bool) -> bool {
    pressed && owner_foreground
}
/// Métadonnées de la sortie, portées par les en-têtes `x-export-*` (le corps ne contient que les pixels).
struct ExportMeta {
    action: OutputAction,
    w: u32,
    h: u32,
}
fn read_meta(headers: &tauri::http::HeaderMap) -> Result<ExportMeta, String> {
    let header = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or("Image illisible : l’export a été annulé.")
    };
    let size = |name: &str| -> Result<u32, String> {
        let v = header(name)?;
        // Décimal strict : ni signe, ni espace, ni zéro de tête.
        if v.is_empty() || v.len() > 5 || !v.bytes().all(|b| b.is_ascii_digit()) || (v.len() > 1 && v.starts_with('0')) {
            return Err("Image illisible : l’export a été annulé.".into());
        }
        v.parse().map_err(|_| "Image illisible : l’export a été annulé.".into())
    };
    let action = match header("x-export-action")? {
        "copy" => OutputAction::Copy,
        "save" => OutputAction::Save,
        "drag" => OutputAction::Drag,
        _ => return Err("Image illisible : l’export a été annulé.".into()),
    };
    Ok(ExportMeta { action, w: size("x-export-w")?, h: size("x-export-h")? })
}
/// Corps brut uniquement (jamais du JSON ni du base64), longueur exacte vérifiée AVANT toute copie.
fn raw_pixels(w: u32, h: u32, body: &tauri::ipc::InvokeBody) -> Result<Vec<u8>, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = body else {
        return Err("Image illisible : l’export a été annulé.".into());
    };
    let count = u64::from(w) * u64::from(h) * 4;
    if w == 0 || h == 0 || w > 16384 || h > 16384 || count > 67108864 * 4 || bytes.len() as u64 != count {
        return Err("Image illisible : l’export a été annulé.".into());
    }
    Ok(bytes.clone())
}
fn write_png(path: &Path, png: &[u8]) -> Result<(), String> {
    if !path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("png"))
    {
        return Err("Choisissez un nom de fichier qui se termine par .png.".into());
    }
    let parent = path.parent().ok_or("Choisissez un dossier valide.")?;
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|e| user("Impossible d’enregistrer l’image à cet emplacement.", e))?;
    file.write_all(png).map_err(|e| user("Impossible d’enregistrer l’image à cet emplacement.", e))?;
    file.as_file().sync_all().map_err(|e| user("Impossible d’enregistrer l’image à cet emplacement.", e))?;
    file.persist(path).map_err(|e| user("Impossible d’enregistrer l’image à cet emplacement.", e))?;
    // Plus de relecture complète : write_all + sync_all + renommage atomique garantissent le contenu.
    // Seule la taille est recontrôlée (métadonnées, sans relire les octets) contre une troncature.
    if std::fs::metadata(path).map_err(|e| user("Impossible d’enregistrer l’image à cet emplacement.", e))?.len() != png.len() as u64 {
        return Err("L’image enregistrée ne correspond pas à l’original : réessayez.".into());
    }
    Ok(())
}
/// Fichier = PNG final ; vignette = ces mêmes pixels finaux (aucun redécodage du PNG).
fn prepare_drag(png: &[u8], image: &image::RgbaImage, dir: &Path) -> Result<(std::path::PathBuf, Vec<u8>), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Never enlarge tiny exports; preserve their exact flattened pixels
    // when already below the thumbnail size.
    let k = (336.0 / image.width() as f64)
        .min(210.0 / image.height() as f64)
        .min(1.0);
    let thumb = image::imageops::thumbnail(
        image,
        ((image.width() as f64 * k).round() as u32).max(1),
        ((image.height() as f64 * k).round() as u32).max(1),
    );
    let mut out = std::io::Cursor::new(Vec::new());
    thumb
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    let path = crate::editor::output_names::write_unique(dir,
        &crate::editor::output_names::file_name(std::time::SystemTime::now(), "png")?, png)?;
    Ok((path, out.into_inner()))
}
pub enum OutputAction {
    Copy,
    Save,
    Drag,
}
#[derive(serde::Serialize)]
pub struct OutputResult {
    status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
}
impl OutputResult {
    fn status(status: &'static str) -> Self {
        Self { status, path: None }
    }
}
/// Only the final RGBA raster crosses this boundary, as a raw binary body (no JSON, no base64).
/// All destinations receive the same canonical pixels / their new PNG; source lookup is impossible here.
#[tauri::command]
pub async fn editor_export(
    window: tauri::WebviewWindow,
    request: tauri::ipc::Request<'_>,
) -> Result<OutputResult, String> {
    if !window.label().starts_with("editor-") {
        return Err("Action non autorisée depuis cette fenêtre.".into());
    }
    let ExportMeta { action, w, h } = read_meta(request.headers())?;
    let guard = window.state::<ExportState>().enter(window.label())?;
    let drag_guard = if matches!(action, OutputAction::Drag) {
        Some(window.state::<ExportState>().enter_drag()?)
    } else {
        None
    };
    // Longueur validée avant la seule copie du corps (le tampon IPC reste emprunté par Tauri).
    let pixels = raw_pixels(w, h, request.body())?;
    let pixels = tauri::async_runtime::spawn_blocking(move || canonical_pixels(w, h, pixels))
        .await
        .map_err(|e| user("L’export a été interrompu. Réessayez.", e))??;
    match action {
        // Pixels → presse-papiers directement : ni encodage PNG, ni redécodage.
        OutputAction::Copy => tauri::async_runtime::spawn_blocking(move || {
            let _guard = guard;
            arboard::Clipboard::new()
                .and_then(|mut c| {
                    c.set_image(arboard::ImageData {
                        width: w as usize,
                        height: h as usize,
                        bytes: pixels.into(),
                    })
                })
                .map_err(|e| user("Le presse-papiers est occupé par une autre application. Réessayez.", e))?;
            Ok(OutputResult::status("copied"))
        })
        .await
        .map_err(|e| user("L’export a été interrompu. Réessayez.", e))?,
        OutputAction::Save => tauri::async_runtime::spawn_blocking(move || {
            let _guard = guard;
            let Some(path) = rfd::FileDialog::new()
                .set_parent(&window)
                .set_title("Enregistrer en PNG — image aplatie")
                .add_filter("Image PNG", &["png"])
                .set_file_name(crate::editor::output_names::file_name(std::time::SystemTime::now(), "png")?)
                .save_file()
            else {
                return Ok(OutputResult::status("cancelled"));
            };
            write_png(&path, &encode_png(w, h, &pixels)?)?;
            Ok(OutputResult {
                status: "saved",
                path: Some(path.to_string_lossy().into_owned()),
            })
        })
        .await
        .map_err(|e| user("L’export a été interrompu. Réessayez.", e))?,
        OutputAction::Drag => {
            // Prepare the actual file and thumbnail before entering OLE's reentrant loop.
            let (path, thumb) = tauri::async_runtime::spawn_blocking(move || {
                let png = encode_png(w, h, &pixels)?;
                let image = image::RgbaImage::from_raw(w, h, pixels)
                    .ok_or("L’export a été interrompu. Réessayez.")?;
                let dir = std::env::temp_dir().join("PromptShot").join("flattened");
                prepare_drag(&png, &image, &dir)
            })
            .await
            .map_err(|e| user("L’export a été interrompu. Réessayez.", e))??;
            let (send, receive) = std::sync::mpsc::channel();
            let app = window.app_handle().clone();
            app.run_on_main_thread(move || {
                let _guard = guard;
                let _drag_guard = drag_guard;
                use windows_sys::Win32::UI::{
                    Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON},
                    WindowsAndMessaging::GetForegroundWindow,
                };
                let result = (|| {
                    let hwnd = window.hwnd().map_err(|e| user("L’export a été interrompu. Réessayez.", e))?.0 as _;
                    if !drag_allowed(unsafe { GetAsyncKeyState(VK_LBUTTON as i32) < 0 }, unsafe {
                        GetForegroundWindow() == hwnd
                    }) {
                        let _ = std::fs::remove_file(&path);
                        return Ok(OutputResult::status("cancelled"));
                    }
                    // Guard remains held while DoDragDrop pumps callbacks and nested invokes.
                    let outcome = Arc::new(Mutex::new(false));
                    let end = outcome.clone();
                    drag::start_drag(
                        &window,
                        drag::DragItem::Files(vec![path]),
                        drag::Image::Raw(thumb),
                        move |res, _| {
                            *end.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = matches!(res, drag::DragResult::Dropped);
                        },
                        drag::Options::default(),
                    )
                    .map_err(|e| user("Glisser impossible pour le moment.", e))?;
                    let dropped = *outcome.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                    Ok(OutputResult::status(if dropped {
                        "dropped"
                    } else {
                        "cancelled"
                    }))
                })();
                let _ = send.send(result);
            })
            .map_err(|e| user("L’export a été interrompu. Réessayez.", e))?;
            tauri::async_runtime::spawn_blocking(move || {
                receive.recv().map_err(|e| user("L’export a été interrompu. Réessayez.", e))?
            })
            .await
            .map_err(|e| user("L’export a été interrompu. Réessayez.", e))?
        }
    }
}
/// Message lisible pour l'éditeur ; le détail technique reste dans le journal.
fn user(message: &str, e: impl std::fmt::Display) -> String {
    log::error!("sortie : {message} ({e})");
    message.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires explicit SYNTH fixture generated by render-export-fixture.ts"]
    fn generated_fixture_roundtrips_real_flattened_png() {
        let dir = std::path::PathBuf::from(
            crate::qa::var("PROMPTSHOT_EXPORT_FIXTURE_DIR")
                .expect("explicit synthetic fixture directory required"),
        );
        let dims: serde_json::Value =
            serde_json::from_slice(&std::fs::read(dir.join("dimensions.json")).unwrap()).unwrap();
        let w = dims["w"].as_u64().unwrap() as u32;
        let h = dims["h"].as_u64().unwrap() as u32;
        let rgba = std::fs::read(dir.join("final.rgba")).unwrap();
        let png = canonical_png(w, h, rgba.clone()).unwrap();
        let image = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_eq!(image.as_raw(), &rgba);
        let oracle: serde_json::Value =
            serde_json::from_slice(&std::fs::read(dir.join("oracle.json")).unwrap()).unwrap();
        assert_eq!(serde_json::json!([w, h]), oracle["size"]);
        for sample in oracle["samples"].as_array().unwrap() {
            let point = &sample["point"];
            let actual = image
                .get_pixel(
                    point[0].as_u64().unwrap() as u32,
                    point[1].as_u64().unwrap() as u32,
                )
                .0;
            let expected: Vec<u8> = sample["rgba"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_u64().unwrap() as u8)
                .collect();
            assert_eq!(
                actual.as_slice(),
                expected.as_slice(),
                "independent fixture sample {point}"
            );
        }
        write_png(&dir.join("final-rust.png"), &png).unwrap();
    }
    #[test]
    fn drag_file_and_thumbnail_derive_only_from_final_png() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/export-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let temp = tempfile::tempdir_in(dir).unwrap();
        let pixels = canonical_pixels(2, 1, vec![0, 255, 0, 255, 0, 255, 0, 255]).unwrap();
        let png = encode_png(2, 1, &pixels).unwrap();
        let image = image::RgbaImage::from_raw(2, 1, pixels).unwrap();
        let (path, thumb) = prepare_drag(&png, &image, temp.path()).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), png);
        let thumbnail = image::load_from_memory(&thumb).unwrap().to_rgba8();
        assert!(thumbnail.width() <= 336 && thumbnail.height() <= 210);
        assert!(thumbnail.pixels().all(|p| p.0 == [0, 255, 0, 255]));
        assert_eq!(path.extension().unwrap(), "png");
    }
    #[test]
    fn saves_exact_new_png_atomically_and_rejects_wrong_extensions() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/export-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let temp = tempfile::tempdir_in(dir).unwrap();
        let path = temp.path().join("été SYNTH.png");
        std::fs::write(&path, b"old source and private metadata").unwrap();
        let png = canonical_png(1, 1, vec![1, 2, 3, 255]).unwrap();
        write_png(&path, &png).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), png);
        assert!(write_png(&temp.path().join("secret.pshot"), &png).is_err());
        assert!(write_png(&temp.path().join("absent/SYNTH.png"), &png).is_err());
    }
    #[test]
    fn drag_guard_survives_reentrance_and_resets_on_drop() {
        let state = ExportState::default();
        let drag = state.enter_drag().unwrap();
        assert!(
            state.enter_drag().is_err(),
            "OLE loop must be global, even across editors"
        );
        drop(drag);
        assert!(state.enter_drag().is_ok());
        let first = state.enter("editor-1").unwrap();
        assert!(state.enter("editor-1").is_err());
        assert!(state.enter("editor-2").is_ok());
        drop(first);
        assert!(state.enter("editor-1").is_ok());
        assert!(!drag_allowed(false, true));
        assert!(!drag_allowed(true, false));
        assert!(drag_allowed(true, true));
    }
    fn headers(pairs: &[(&'static str, &str)]) -> tauri::http::HeaderMap {
        let mut map = tauri::http::HeaderMap::new();
        for (k, v) in pairs {
            map.insert(*k, v.parse().unwrap());
        }
        map
    }
    #[test]
    fn metadata_comes_from_strict_headers_only() {
        let meta = read_meta(&headers(&[("x-export-action", "save"), ("x-export-w", "1920"), ("x-export-h", "1080")])).unwrap();
        assert!(matches!(meta.action, OutputAction::Save));
        assert_eq!((meta.w, meta.h), (1920, 1080));
        for (action, w, h) in [
            ("SAVE", "1", "1"),
            ("delete", "1", "1"),
            ("copy", "-1", "1"),
            ("copy", "+1", "1"),
            ("copy", "01", "1"),
            ("copy", " 1", "1"),
            ("copy", "1", "123456"),
            ("copy", "1", ""),
            ("copy", "1.5", "1"),
        ] {
            assert!(read_meta(&headers(&[("x-export-action", action), ("x-export-w", w), ("x-export-h", h)])).is_err(), "{action} {w} {h}");
        }
        assert!(read_meta(&headers(&[("x-export-action", "copy"), ("x-export-w", "1")])).is_err());
        assert!(read_meta(&tauri::http::HeaderMap::new()).is_err());
    }
    #[test]
    fn payload_is_a_bounded_raw_body_never_json_or_base64() {
        use base64::Engine;
        use tauri::ipc::InvokeBody;
        assert_eq!(raw_pixels(1, 1, &InvokeBody::Raw(vec![1, 2, 3, 4])).unwrap(), vec![1, 2, 3, 4]);
        // Longueur exacte w × h × 4 exigée, dimensions bornées.
        assert!(raw_pixels(2, 1, &InvokeBody::Raw(vec![1, 2, 3, 4])).is_err());
        assert!(raw_pixels(1, 1, &InvokeBody::Raw(vec![1, 2, 3, 4, 5])).is_err());
        assert!(raw_pixels(0, 1, &InvokeBody::Raw(vec![])).is_err());
        assert!(raw_pixels(16385, 1, &InvokeBody::Raw(vec![0; 16385 * 4])).is_err());
        // L'ancien transport (JSON avec chaîne base64) est refusé, même de la bonne longueur.
        let encoded = base64::prelude::BASE64_STANDARD.encode([1, 2, 3, 4]);
        assert!(raw_pixels(1, 1, &InvokeBody::Json(serde_json::json!({ "rgba": encoded }))).is_err());
        assert!(raw_pixels(2, 2, &InvokeBody::Raw(format!("{encoded}{encoded}").into_bytes())).is_ok_and(|p| p.len() == 16));
    }
    #[test]
    fn copied_pixels_equal_the_saved_png_pixels() {
        // Copier saute le PNG : ses pixels doivent être exactement ceux qu'Enregistrer encode.
        let raw = vec![123, 45, 67, 0, 10, 20, 30, 255, 1, 2, 3, 128, 9, 9, 9, 0];
        let pixels = canonical_pixels(2, 2, raw).unwrap();
        assert_eq!(pixels, vec![0, 0, 0, 0, 10, 20, 30, 255, 1, 2, 3, 128, 0, 0, 0, 0]);
        let decoded = image::load_from_memory(&encode_png(2, 2, &pixels).unwrap()).unwrap().to_rgba8();
        assert_eq!(decoded.into_raw(), pixels);
    }
    #[test]
    fn save_checks_the_written_length_from_metadata() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/export-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let temp = tempfile::tempdir_in(dir).unwrap();
        let png = canonical_png(3, 2, vec![7; 24]).unwrap();
        let path = temp.path().join("SYNTH.png");
        write_png(&path, &png).unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().len(), png.len() as u64);
    }
    #[test]
    fn canonical_png_contains_only_new_pixels_and_no_private_chunks() {
        let out = canonical_png(2, 1, vec![123, 45, 67, 0, 10, 20, 30, 255]).unwrap();
        let decoded = image::load_from_memory(&out).unwrap().to_rgba8();
        assert_eq!(decoded.dimensions(), (2, 1));
        assert_eq!(decoded.into_raw(), vec![0, 0, 0, 0, 10, 20, 30, 255]);
        let mut pos = 8;
        let mut chunks = Vec::new();
        while pos < out.len() {
            let n = u32::from_be_bytes(out[pos..pos + 4].try_into().unwrap()) as usize;
            chunks.push(&out[pos + 4..pos + 8]);
            pos += 12 + n;
        }
        assert!(chunks
            .iter()
            .all(|c| [b"IHDR".as_slice(), b"IDAT", b"IEND"].contains(c)));
        assert_eq!(pos, out.len());
    }
    #[test]
    fn rejects_bad_sizes_and_lengths_before_allocating() {
        for (w, h, bytes) in [
            (0, 1, vec![]),
            (16385, 1, vec![]),
            (16384, 16384, vec![]),
            (2, 1, vec![0; 7]),
        ] {
            assert!(canonical_png(w, h, bytes).is_err());
        }
    }
}
