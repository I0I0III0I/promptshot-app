//! OCR IPC accepts ONLY final flattened/cropped RGBA, never paths or capture IDs.
//! Alpha policy: reject every non-opaque pixel, including partial alpha. No
//! unpremultiplication or forced opacity can reveal hidden confidential RGB.
use crate::ocr::{self, OcrError, OcrLanguage};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

#[derive(Debug, Serialize)]
pub struct CommandError {
    code: &'static str,
    message: &'static str,
}
fn error(code: &'static str, message: &'static str) -> CommandError {
    CommandError { code, message }
}
fn map_error(value: OcrError) -> CommandError {
    match value {
        OcrError::Busy => error("busy", "Reconnaissance déjà en cours. Réessayez après sa fin."),
        OcrError::LanguageUnavailable(_) => error("language_unavailable", "La langue demandée n’est pas disponible sur cet ordinateur. Aucune installation automatique."),
        OcrError::NonOpaqueInput => error("non_opaque", "L’OCR nécessite une image finale entièrement opaque. La transparence n’est pas modifiée."),
        OcrError::InvalidDimensions | OcrError::InvalidByteLength {..} => error("invalid_pixels", "Pixels OCR invalides (4096 px par côté et 16 Mpx maximum)."),
        _ => error("ocr_failed", "La reconnaissance locale a échoué. Réessayez."),
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OcrRequest {
    w: u32,
    h: u32,
    rgba: String,
    language: String,
}
#[derive(Serialize)]
pub struct Recognition {
    language: &'static str,
    text: String,
    lines: Vec<String>,
    /// Boîtes des lignes (x, y, largeur, hauteur), pixels de l'image reconnue.
    boxes: Vec<[f32; 4]>,
}
#[derive(Serialize)]
pub struct Capabilities {
    available_languages: Vec<String>,
    max_dimension: u32,
    max_pixels: u64,
}
impl Recognition {
    /// Texte reconnu (S3 « Copier du texte »).
    pub(crate) fn text(&self) -> &str { &self.text }
}
impl Capabilities {
    pub(crate) fn languages(&self) -> &[String] { &self.available_languages }
}
#[derive(Default)]
struct Admission(Arc<AtomicBool>);
#[derive(Debug)]
struct Permit(Arc<AtomicBool>);
impl Admission {
    fn enter(&self) -> Result<Permit, CommandError> {
        self.0
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| map_error(OcrError::Busy))?;
        Ok(Permit(self.0.clone()))
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}
fn prepare(request: OcrRequest) -> Result<(Vec<u8>, OcrLanguage), CommandError> {
    use base64::Engine;
    let language = match request.language.as_str() {
        "en-US" => OcrLanguage::EnglishUs,
        "fr-FR" => OcrLanguage::FrenchFr,
        _ => {
            return Err(error(
                "invalid_language",
                "Choisissez anglais (en-US) ou français (fr-FR).",
            ))
        }
    };
    let count = u64::from(request.w) * u64::from(request.h);
    if request.w == 0
        || request.h == 0
        || request.w > ocr::MAX_DIMENSION
        || request.h > ocr::MAX_DIMENSION
        || count > ocr::MAX_PIXELS
        || request.rgba.len() as u64 != (count * 4).div_ceil(3) * 4
    {
        return Err(map_error(OcrError::InvalidDimensions));
    }
    let mut pixels = base64::prelude::BASE64_STANDARD
        .decode(&request.rgba)
        .map_err(|_| error("invalid_pixels", "Encodage des pixels OCR invalide."))?;
    ocr::validate_input(request.w, request.h, &pixels, ocr::MAX_DIMENSION).map_err(map_error)?;
    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }
    Ok((pixels, language))
}
fn authorize(label: &str) -> Result<(), CommandError> {
    if label.starts_with("editor-") {
        Ok(())
    } else {
        Err(error("forbidden", "L’OCR est réservé à l’éditeur."))
    }
}
// One admission shared by both commands, acquired BEFORE scheduling blocking work.
// Permit lives in the blocking closure even if the frontend drops its future.
static ADMISSION: std::sync::LazyLock<Admission> = std::sync::LazyLock::new(Admission::default);
pub(crate) async fn local_capabilities() -> Result<Capabilities, CommandError> {
    let permit = ADMISSION.enter()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        let caps = ocr::capabilities().map_err(map_error)?;
        Ok(Capabilities {
            available_languages: caps.available_languages.into_iter().filter(|s| s == "en-US" || s == "fr-FR").collect(),
            max_dimension: caps.max_dimension.min(ocr::MAX_DIMENSION),
            max_pixels: ocr::MAX_PIXELS,
        })
    }).await.map_err(|_| map_error(OcrError::WorkerPanicked))?
}
/// Detached bounded final RGB crop, from the opaque frozen GDI path only.
/// Reuses the same admission, validation and Windows provider as editor OCR.
pub(crate) async fn recognize_frozen(w: u32, h: u32, mut pixels: Vec<u8>, language: String) -> Result<Recognition, CommandError> {
    let permit = ADMISSION.enter()?;
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let _permit = permit;
        if pixels.len() as u64 != u64::from(w)*u64::from(h)*4 {return Err(map_error(OcrError::InvalidDimensions));}
        // GDI BI_RGB's fourth byte is undefined, not source alpha. This is the
        // existing opaque V1 RGB contract, never a transparency fallback.
        for pixel in pixels.chunks_exact_mut(4) {pixel.swap(0,2);}
        recognize_request(OcrRequest {w,h,rgba:base64::prelude::BASE64_STANDARD.encode(pixels),language})
    }).await.map_err(|_| map_error(OcrError::WorkerPanicked))?
}

#[tauri::command]
pub async fn editor_ocr_capabilities(
    window: tauri::WebviewWindow,
) -> Result<Capabilities, CommandError> {
    authorize(window.label())?;
    local_capabilities().await
}
#[tauri::command]
pub async fn editor_ocr(
    window: tauri::WebviewWindow,
    request: OcrRequest,
) -> Result<Recognition, CommandError> {
    authorize(window.label())?;
    let permit = ADMISSION.enter()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        recognize_request(request)
    })
    .await
    .map_err(|_| map_error(OcrError::WorkerPanicked))?
}

fn recognize_request(request: OcrRequest) -> Result<Recognition, CommandError> {
    let (w, h) = (request.w, request.h);
    let (pixels, language) = prepare(request)?;
    let result = ocr::recognize_bgra(w, h, &pixels, language).map_err(map_error)?;
    Ok(Recognition {
        language: result.language,
        text: result.text,
        lines: result.lines,
        boxes: result.boxes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    fn request(w: u32, h: u32, pixels: &[u8]) -> OcrRequest {
        OcrRequest {
            w,
            h,
            rgba: base64::prelude::BASE64_STANDARD.encode(pixels),
            language: "fr-FR".into(),
        }
    }
    #[test]
    fn ipc_accepts_only_bounded_opaque_final_rgba_and_converts_channels() {
        let (pixels, language) = prepare(request(1, 1, &[11, 22, 33, 255])).unwrap();
        assert_eq!(pixels, [33, 22, 11, 255]);
        assert_eq!(language, crate::ocr::OcrLanguage::FrenchFr);
        for r in [
            request(0, 1, &[]),
            request(4097, 1, &[]),
            request(4096, 4096, &[]),
            request(u32::MAX, u32::MAX, &[]),
            request(1, 1, &[1, 2, 3]),
            request(1, 1, &[99, 88, 77, 0]),
            request(1, 1, &[99, 88, 77, 254]),
        ] {
            assert!(prepare(r).is_err());
        }
        let mut r = request(1, 1, &[0, 0, 0, 255]);
        r.rgba = "!!!!".into();
        assert!(prepare(r).is_err());
    }
    #[test]
    fn ipc_has_no_original_path_or_implicit_language_fallback() {
        assert!(serde_json::from_value::<OcrRequest>(
            serde_json::json!({"w":1,"h":1,"rgba":"AAAA/w==","language":"en-US","path":"private"})
        )
        .is_err());
        for tag in ["fr", "en", "FR-fr", "", "de-DE"] {
            let mut r = request(1, 1, &[0, 0, 0, 255]);
            r.language = tag.into();
            assert!(prepare(r).is_err());
        }
        let mut r = request(1, 1, &[0, 0, 0, 255]);
        r.language = "en-US".into();
        assert_eq!(prepare(r).unwrap().1, crate::ocr::OcrLanguage::EnglishUs);
    }
    #[test]
    fn busy_is_nonblocking_and_permit_recovers_on_drop() {
        let state = Admission::default();
        let permit = state.enter().unwrap();
        assert_eq!(state.enter().unwrap_err().code, "busy");
        drop(permit);
        assert!(state.enter().is_ok());
    }
    #[test]
    #[ignore = "requires SYNTH fixtures in tests/out/v2-ocr, generated by tests/native-ocr/collect-evidence.py"]
    fn real_request_adapter_recognizes_both_languages_exactly() {
        for (tag, expected) in [
            ("en-US", "SYNTH English local OCR"),
            ("fr-FR", "SYNTH été français déjà Noël"),
        ] {
            let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../tests/out/v2-ocr/fixtures")
                .join(format!("{tag}.bgra"));
            let mut rgba = std::fs::read(path).unwrap();
            for p in rgba.chunks_exact_mut(4) {
                p.swap(0, 2);
            }
            let mut r = request(1400, 160, &rgba);
            r.language = tag.into();
            let result = recognize_request(r).unwrap();
            assert_eq!(result.language, tag);
            assert_eq!(result.text.trim(), expected);
            assert_eq!(result.lines.join(" "), expected);
        }
    }
    #[test]
    fn rejects_non_editor_and_releases_admission_after_unwind() {
        for label in ["hub", "quick", "overlay-0", ""] {
            assert!(authorize(label).is_err());
        }
        assert!(authorize("editor-1").is_ok());
        let state = Admission::default();
        let _ = std::panic::catch_unwind(|| {
            let _permit = state.enter().unwrap();
            panic!("SYNTH");
        });
        assert!(state.enter().is_ok());
    }
    #[test]
    fn errors_are_controlled_french_without_native_details() {
        for e in [
            crate::ocr::OcrError::Busy,
            crate::ocr::OcrError::LanguageUnavailable("fr-FR".into()),
            crate::ocr::OcrError::Runtime {
                stage: "SECRET",
                hresult: -1,
            },
            crate::ocr::OcrError::WorkerPanicked,
        ] {
            let mapped = map_error(e);
            assert!(!mapped.message.contains("SECRET"));
            assert!(!mapped.message.is_empty());
        }
        assert_eq!(
            map_error(crate::ocr::OcrError::LanguageUnavailable("fr-FR".into())).code,
            "language_unavailable"
        );
    }
}
