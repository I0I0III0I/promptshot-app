//! Editable projects: bounded IO, atomic replacement and launch routing.
use std::path::{Path, PathBuf};
const MAX_BYTES: u64 = 96 * 1024 * 1024;
include!("project_background.rs");
fn validate_json(json: &str) -> Result<(), String> {
    use base64::Engine;
    if json.len() as u64 > MAX_BYTES {
        return Err("Projet limité à 96 Mo".into());
    }
    let f: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    if f["format"] != "pshot" || f["version"] != 1 {
        return Err(format!(
            "Format/version .pshot non pris en charge : {}",
            f["version"]
        ));
    }
    fn dims(w: u64, h: u64) -> Result<(), String> {
        if w == 0 || h == 0 || w > 16384 || h > 16384 || w * h > 67108864 {
            Err("Dimensions limitées à 16384 px / 64 Mpx".into())
        } else {
            Ok(())
        }
    }
    dims(
        f["document"]["w"].as_u64().unwrap_or(0),
        f["document"]["h"].as_u64().unwrap_or(0),
    )?;
    if let Some(ws)=f["document"].get("workspace") {
        let object=ws.as_object().ok_or("Invalid workspace")?;
        if object.len()!=2 || ws["version"]!=1 || !object.contains_key("imageOrder") {return Err("Invalid workspace fields/version".into());}
        let order=ws["imageOrder"].as_array().ok_or("Invalid workspace imageOrder")?;
        let count=1+f["document"]["sources"].as_array().map_or(0,Vec::len);
        let mut seen=std::collections::HashSet::new();
        if order.len()!=count || order.iter().any(|v|v.as_u64().map_or(true,|i|i>=count as u64||!seen.insert(i))) {return Err("Invalid workspace imageOrder".into());}
        let c=&f["document"]["crop"];
        if !c.is_null() {
            let r=c.as_object().ok_or("Invalid world crop")?;
            if r.len()!=4 || ["x","y","w","h"].iter().any(|k|c[*k].as_f64().map_or(true,|v|!v.is_finite())) || c["w"].as_f64().unwrap()<=0.0 || c["h"].as_f64().unwrap()<=0.0 {return Err("Invalid world crop".into());}
        }
    }
    validate_background_document(&f["document"])?;
    let mut pixels = 0u64;
    let mut raster =
        |encoded: &str, w: u64, h: u64, format: image::ImageFormat| -> Result<(), String> {
            dims(w, h)?;
            pixels += w * h;
            if pixels > 134217728 {
                return Err("Sources limitées à 128 Mpx au total".into());
            }
            let bytes = base64::prelude::BASE64_STANDARD
                .decode(encoded)
                .map_err(|e| e.to_string())?;
            // Animated containers multiply decoder memory beyond the pixel budget.
            let mut offset = if format == image::ImageFormat::Png {
                8
            } else if format == image::ImageFormat::WebP {
                12
            } else {
                bytes.len()
            };
            while offset + 8 <= bytes.len() {
                let (kind, length, overhead) = if format == image::ImageFormat::Png {
                    (
                        &bytes[offset + 4..offset + 8],
                        u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap()) as usize,
                        12,
                    )
                } else {
                    (
                        &bytes[offset..offset + 4],
                        u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().unwrap())
                            as usize,
                        8,
                    )
                };
                if kind == b"acTL" || kind == b"ANIM" || kind == b"ANMF" {
                    return Err("Sources animées non prises en charge".into());
                }
                let padded = length
                    + if format == image::ImageFormat::WebP {
                        length % 2
                    } else {
                        0
                    };
                offset = offset
                    .checked_add(overhead + padded)
                    .ok_or("Raster invalide")?;
            }
            use image::{metadata::Orientation, ImageDecoder};
            let reader = image::ImageReader::with_format(std::io::Cursor::new(bytes), format);
            let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
            let mut actual = decoder.dimensions();
            if matches!(
                decoder.orientation().map_err(|e| e.to_string())?,
                Orientation::Rotate90
                    | Orientation::Rotate270
                    | Orientation::Rotate90FlipH
                    | Orientation::Rotate270FlipH
            ) {
                actual = (actual.1, actual.0);
            }
            if actual != (w as u32, h as u32) {
                return Err("Dimensions source incohérentes".into());
            }
            Ok(())
        };
    raster(
        f["image"]["png"].as_str().ok_or("PNG absent")?,
        f["image"]["w"].as_u64().unwrap_or(0),
        f["image"]["h"].as_u64().unwrap_or(0),
        image::ImageFormat::Png,
    )?;
    if let Some(sources) = f["document"]["sources"].as_array() {
        if sources.len() > 256 {
            return Err("256 sources maximum".into());
        }
        for s in sources {
            let r = s["ref"].as_str().ok_or("Source absente")?;
            let (mime, data) = r
                .split_once(";base64,")
                .ok_or("Source embarquée attendue")?;
            let format = match mime {
                "data:image/png" => image::ImageFormat::Png,
                "data:image/jpeg" => image::ImageFormat::Jpeg,
                "data:image/webp" => image::ImageFormat::WebP,
                _ => return Err("Raster local attendu".into()),
            };
            raster(
                data,
                s["w"].as_u64().unwrap_or(0),
                s["h"].as_u64().unwrap_or(0),
                format,
            )?;
        }
    }
    if f["document"]["background"]["fill"]["type"] == "image" {
        let bg = &f["document"]["background"]["fill"];
        raster(bg["ref"].as_str().unwrap().strip_prefix("data:image/png;base64,").unwrap(), bg["w"].as_u64().unwrap(), bg["h"].as_u64().unwrap(), image::ImageFormat::Png)?;
    }
    Ok(())
}
fn read_project(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    if f.metadata().map_err(|e| e.to_string())?.len() > MAX_BYTES {
        return Err("Projet limité à 96 Mo".into());
    }
    let mut bytes = Vec::new();
    f.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Projet limité à 96 Mo".into());
    }
    let json = String::from_utf8(bytes).map_err(|e| e.to_string())?;
    validate_json(&json)?;
    Ok(json)
}
fn atomic_write(path: &Path, json: &str) -> Result<(), String> {
    use std::io::Write;
    validate_json(json)?;
    // Never replace an unsupported/corrupt target, even through Save As.
    if path.exists() {
        read_project(path)?;
    }
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or("Dossier absent")?)
        .map_err(|e| e.to_string())?;
    tmp.write_all(json.as_bytes())
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}
fn launch_paths(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter_map(|arg| {
            let s = arg
                .strip_prefix('"')
                .and_then(|v| v.strip_suffix('"'))
                .unwrap_or(arg);
            let p = PathBuf::from(s);
            if p.extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("pshot"))
            {
                Some(if p.is_absolute() { p } else { cwd.join(p) })
            } else {
                None
            }
        })
        .collect()
}

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
#[derive(Clone, serde::Serialize)]
pub struct Assignment {
    pub json: String,
    pub path: String,
}
struct Project {
    assignment: Assignment,
    accepted: bool,
}
#[derive(Default)]
pub struct ProjectState {
    windows: Mutex<HashMap<String, Project>>,
    rejected: Mutex<HashSet<PathBuf>>,
}
pub fn pending(app: &AppHandle, label: &str) -> Option<serde_json::Value> {
    app.state::<ProjectState>()
        .windows
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(label)
        .map(|p| serde_json::to_value(&p.assignment).unwrap())
}
pub fn forget(app: &AppHandle, label: &str) {
    app.state::<ProjectState>()
        .windows
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .remove(label);
}
fn open_path(app: &AppHandle, path: &Path) -> Result<(), String> {
    let json = read_project(path)?;
    let assignment = Assignment {
        json,
        path: path.to_string_lossy().into_owned(),
    };
    crate::editor::create(app, |label| {
        // In-memory only, serialized with generation invalidation in forget.
        // pending() must never expose a document before ready can show it.
        crate::editor::prepare_project(app, label);
        app.state::<ProjectState>().windows.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(
            label.into(),
            Project { assignment: assignment.clone(), accepted: false },
        );
    }, |label| app.emit_to(label, "editor-load", assignment.clone()).map_err(|e|e.to_string()))?;
    Ok(())
}
/// Both Windows launch paths consume project arguments, including refused files.
/// Never fall through to a fresh capture when opening failed.
pub fn handle_launch(app: &AppHandle, args: &[String], cwd: &Path) -> bool {
    let paths = launch_paths(args, cwd);
    if paths.is_empty() {
        return false;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        for path in paths {
            if let Err(e) = open_path(&app, &path) {
                log::error!("projet {} : {e}", path.display());
                let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                crate::dialogs::error(
                    "Impossible d’ouvrir ce projet",
                    &format!("« {name} » est illisible ou a été créé par une version plus récente de PromptShot."),
                );
            }
        }
    });
    true
}
#[tauri::command]
pub async fn project_open(app: AppHandle) -> Result<bool, String> {
    let path = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Ouvrir un projet éditable")
            .add_filter("Projet PromptShot", &["pshot"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(path) = path else { return Ok(false) };
    open_path(&app, &path)?;
    Ok(true)
}
#[tauri::command]
pub fn project_accept(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    let st = app.state::<ProjectState>();
    let mut windows = st.windows.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    windows
        .get_mut(window.label())
        .ok_or("Projet absent")?
        .accepted = true;
    Ok(())
}
#[tauri::command]
pub fn project_reject(app: AppHandle, window: tauri::WebviewWindow) {
    let st = app.state::<ProjectState>();
    if let Some(p) = st.windows.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(window.label()) {
        st.rejected
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(PathBuf::from(p.assignment.path));
    };
}
#[tauri::command]
pub fn project_original(app: AppHandle, window: tauri::WebviewWindow) -> Result<String, String> {
    use base64::Engine;
    let bytes = app
        .state::<crate::quick::QuickState>()
        .editor_original(window.label())
        .ok_or("Source originale absente")?;
    Ok(base64::prelude::BASE64_STANDARD.encode(bytes))
}
#[tauri::command]
pub async fn project_save(
    app: AppHandle,
    window: tauri::WebviewWindow,
    json: String,
    save_as: bool,
) -> Result<Option<String>, String> {
    let label = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        validate_json(&json)?;
        let st = app.state::<ProjectState>();
        let current = st
            .windows
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .get(&label)
            .filter(|p| p.accepted)
            .map(|p| p.assignment.clone());
        let path = if !save_as {
            current.as_ref().map(|p| PathBuf::from(&p.path))
        } else {
            None
        };
        let path = match path {
            Some(path) => Some(path),
            None => {
            let default_name = crate::editor::output_names::file_name(std::time::SystemTime::now(), "pshot")?;
            rfd::FileDialog::new()
                .set_title("Enregistrer le projet éditable (sources incluses)")
                .add_filter("Projet PromptShot", &["pshot"])
                .set_file_name(&default_name)
                .save_file()
            }
        };
        let Some(path) = path else { return Ok(None) };
        if !path
            .extension()
            .is_some_and(|x| x.eq_ignore_ascii_case("pshot"))
        {
            return Err("Choisissez un nom portant l’extension .pshot".into());
        }
        if st.rejected.lock().unwrap_or_else(std::sync::PoisonError::into_inner).contains(&path) {
            return Err("Ce projet a été refusé ; choisissez un autre fichier".into());
        }
        if let Some(p) = current.as_ref().filter(|p| Path::new(&p.path) == path) {
            if read_project(&path)? != p.json {
                return Err(
                    "Le fichier a changé sur disque ; enregistrez sous un autre nom".into(),
                );
            }
        }
        atomic_write(&path, &json)?;
        if read_project(&path)? != json {
            return Err("Vérification de l’écriture échouée".into());
        }
        let path = path.to_string_lossy().into_owned();
        st.windows.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(
            label,
            Project {
                assignment: Assignment {
                    json,
                    path: path.clone(),
                },
                accepted: true,
            },
        );
        Ok(Some(path))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn project_confirm_close(window: tauri::WebviewWindow) -> Result<String, String> {
    // S10 : modal à l'éditeur qui demande, centré sur lui.
    let parent = crate::dialogs::Parent::of(&window);
    tauri::async_runtime::spawn_blocking(move ||{
        close_choice(crate::dialogs::choose(
            parent,
            crate::dialogs::Level::Warning,
            "Enregistrer les modifications du projet ?",
            "Sans enregistrement, les annotations ajoutées depuis la dernière sauvegarde seront perdues.",
            &["Enregistrer", "Ne pas enregistrer", "Annuler"],
            2,
        )).to_owned()
    }).await.map_err(|e|e.to_string())
}

fn close_choice(index: usize) -> &'static str {
    match index {
        0 => "save",
        1 => "discard",
        _ => "cancel",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn close_dialog_buttons_map_to_editor_choices() {
        assert_eq!((close_choice(0), close_choice(1), close_choice(2), close_choice(9)), ("save", "discard", "cancel", "cancel"));
    }
    fn dir() -> PathBuf {
        let d = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target/project-tests")
            .join(format!(
                "{}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn fixture() -> String {
        r#"{"format":"pshot","version":1,"image":{"w":1,"h":1,"png":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAarVyFEAAAAASUVORK5CYII="},"document":{"w":1,"h":1,"image":{"w":1,"h":1,"ref":"capture:1","transform":[1,0,0,1,0,0]},"crop":null,"annotations":[]}}"#.into()
    }
    #[test]
    fn roundtrip_exact_bytes_atomic_and_future_never_overwritten() {
        let d = dir();
        let p = d.join("été projet.pshot");
        let json = fixture();
        atomic_write(&p, &json).unwrap();
        assert_eq!(read_project(&p).unwrap(), json);
        let future = json.replace("\"version\":1", "\"version\":2");
        std::fs::write(&p, &future).unwrap();
        assert!(read_project(&p).unwrap_err().contains("version"));
        assert!(atomic_write(&p, &json).is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), future);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn argv_spaces_unicode_quotes_and_relative_cwd() {
        let cwd = Path::new("C:/isolated tests");
        assert_eq!(
            launch_paths(&["app.exe".into(), "\"été capture.pshot\"".into()], cwd),
            vec![cwd.join("été capture.pshot")]
        );
        assert!(
            launch_paths(&["app.exe".into(), "--capture".into(), "area".into()], cwd).is_empty()
        );
    }
    #[test]
    fn source_headers_must_match_declared_dimensions_before_decode() {
        use base64::Engine;
        for format in [
            image::ImageFormat::Png,
            image::ImageFormat::Jpeg,
            image::ImageFormat::WebP,
        ] {
            let mut raw = std::io::Cursor::new(Vec::new());
            image::DynamicImage::new_rgb8(3, 2)
                .write_to(&mut raw, format)
                .unwrap();
            let mime = match format {
                image::ImageFormat::Png => "png",
                image::ImageFormat::Jpeg => "jpeg",
                _ => "webp",
            };
            let mut f: serde_json::Value = serde_json::from_str(&fixture()).unwrap();
            f["document"]["sources"] = serde_json::json!([{"w":1,"h":1,"ref":format!("data:image/{mime};base64,{}",base64::prelude::BASE64_STANDARD.encode(raw.into_inner())),"transform":[1,0,0,1,0,0]}]);
            assert!(validate_json(&f.to_string())
                .unwrap_err()
                .contains("Dimensions"));
            f["document"]["sources"][0]["w"] = 3.into();
            f["document"]["sources"][0]["h"] = 2.into();
            assert!(validate_json(&f.to_string()).is_ok());
        }
    }
    #[test]
    fn jpeg_exif_orientation_uses_browser_display_dimensions_without_reencoding() {
        use base64::Engine;
        let mut raw = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(3, 2)
            .write_to(&mut raw, image::ImageFormat::Jpeg)
            .unwrap();
        let raw = raw.into_inner();
        let exif = b"Exif\0\0II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        let mut jpeg = raw[..2].to_vec();
        jpeg.extend([0xff, 0xe1]);
        jpeg.extend(((exif.len() + 2) as u16).to_be_bytes());
        jpeg.extend(exif);
        jpeg.extend(&raw[2..]);
        let mut f: serde_json::Value = serde_json::from_str(&fixture()).unwrap();
        f["document"]["sources"] = serde_json::json!([{"w":2,"h":3,"ref":format!("data:image/jpeg;base64,{}",base64::prelude::BASE64_STANDARD.encode(jpeg)),"transform":[1,0,0,1,0,0]}]);
        assert!(validate_json(&f.to_string()).is_ok());
    }
    #[test]
    fn failed_write_preserves_previous_bytes_and_removes_temporary_file() {
        let d = dir();
        let p = d.join("existing.pshot");
        let old = fixture();
        atomic_write(&p, &old).unwrap();
        assert!(atomic_write(&p, "invalid").is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), old);
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 1);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn readonly_target_failure_leaves_original_and_no_temporary_files() {
        let d = dir();
        let p = d.join("readonly.pshot");
        let old = fixture();
        atomic_write(&p, &old).unwrap();
        let mut permissions = std::fs::metadata(&p).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&p, permissions.clone()).unwrap();
        let result = atomic_write(&p, &old.replace("capture:1", "capture:2"));
        permissions.set_readonly(false);
        std::fs::set_permissions(&p, permissions).unwrap();
        assert!(result.is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), old);
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 1);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn refuses_animated_png_before_browser_decode() {
        use base64::Engine;
        let mut f: serde_json::Value = serde_json::from_str(&fixture()).unwrap();
        let mut bytes = base64::prelude::BASE64_STANDARD
            .decode(f["image"]["png"].as_str().unwrap())
            .unwrap();
        // Valid acTL: two frames, infinite loop, inserted after IHDR.
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, 1, 1);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_animated(2, 0).unwrap();
            let mut w = enc.write_header().unwrap();
            w.write_image_data(&[0, 0, 0, 255]).unwrap();
            w.write_image_data(&[255, 0, 0, 255]).unwrap();
        }
        bytes.clear();
        bytes.extend(out);
        f["image"]["png"] = base64::prelude::BASE64_STANDARD.encode(bytes).into();
        assert!(validate_json(&f.to_string()).unwrap_err().contains("anim"));
    }
    #[test]
    fn rejects_oversized_files_before_allocating() {
        let d = dir();
        let p = d.join("big.pshot");
        let f = std::fs::File::create(&p).unwrap();
        f.set_len(MAX_BYTES + 1).unwrap();
        assert!(read_project(&p).unwrap_err().contains("96"));
        drop(f);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn premium_background_radius_angle_and_shadow_style_are_bounded() {
        let solid = r##""fill":{"type":"solid","color":"#123456"}"##;
        let doc = |extra_bg: &str, extra_doc: &str| -> serde_json::Value {
            serde_json::from_str(&format!(
                r#"{{"w":1,"h":1,"presentationShadow":true{extra_doc},"background":{{"version":1,"padding":8,"ratio":"auto","alignment":"center",{solid}{extra_bg}}}}}"#
            ))
            .unwrap()
        };
        // Legacy documents (no new fields) stay valid.
        assert!(validate_background_document(&doc("", "")).is_ok());
        assert!(validate_background_document(&doc(r#","radius":16,"angle":90"#, "")).is_ok());
        assert!(validate_background_document(&doc(r#","radius":256,"angle":0"#, "")).is_ok());
        assert!(validate_background_document(&doc(
            "",
            r#","presentationShadowStyle":{"opacity":0.4,"blur":10,"offset":12}"#
        ))
        .is_ok());
        for bad_bg in [
            r#","radius":257"#,
            r#","radius":-1"#,
            r#","radius":2.5"#,
            r#","angle":360"#,
            r#","angle":"90""#,
        ] {
            assert!(validate_background_document(&doc(bad_bg, "")).is_err(), "{bad_bg}");
        }
        for bad_style in [
            r#"{"opacity":1.5,"blur":10,"offset":12}"#,
            r#"{"opacity":0.4,"blur":0,"offset":12}"#,
            r#"{"opacity":0.4,"blur":18,"offset":12}"#,
            r#"{"opacity":0.4,"blur":10,"offset":31}"#,
            r#"{"opacity":0.4,"blur":10}"#,
            r#"{"opacity":0.4,"blur":10,"offset":12,"color":"red"}"#,
        ] {
            let extra = format!(r#","presentationShadowStyle":{bad_style}"#);
            assert!(validate_background_document(&doc("", &extra)).is_err(), "{bad_style}");
        }
    }
}
