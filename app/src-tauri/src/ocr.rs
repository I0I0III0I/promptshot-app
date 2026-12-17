//! Local Windows OCR; deliberately not wired into application commands yet.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OcrError {
    InvalidDimensions,
    InvalidByteLength {
        expected: usize,
        actual: usize,
    },
    NonOpaqueInput,
    LanguageUnavailable(String),
    #[cfg(not(windows))]
    UnsupportedPlatform,
    Runtime {
        stage: &'static str,
        hresult: i32,
    },
    WorkerSpawn {
        kind: std::io::ErrorKind,
        os_code: Option<i32>,
    },
    /// Admission capacity is exhausted; no worker was created. Caller may retry later.
    Busy,
    WorkerPanicked,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OcrLanguage {
    EnglishUs,
    FrenchFr,
}
impl OcrLanguage {
    pub fn tag(self) -> &'static str {
        match self {
            Self::EnglishUs => "en-US",
            Self::FrenchFr => "fr-FR",
        }
    }
}
#[derive(Debug)]
pub struct OcrCapabilities {
    pub available_languages: Vec<String>,
    pub max_dimension: u32,
}
#[derive(Debug)]
pub struct OcrOutput {
    pub language: &'static str,
    pub text: String,
    pub lines: Vec<String>,
    /// E15 : boîte englobante de chaque ligne (x, y, largeur, hauteur) en pixels de
    /// l'image reconnue, union des boîtes de ses mots ; même ordre que `lines`.
    pub boxes: Vec<[f32; 4]>,
}

/// Runs WinRT on an owned MTA thread; does not depend on the caller's apartment.
/// Blocking API: future UI integration must call it off the UI thread. No timeout
/// or cancellation guarantee is made for the OS RecognizeAsync operation.
/// Both entry points share admission for at most 16 live workers (including
/// recognition waiters). Saturated calls return Busy before creating a thread;
/// the caller owns retry/backoff policy. Admission itself never blocks.
pub fn capabilities() -> Result<OcrCapabilities, OcrError> {
    platform::run(platform::capabilities)
}

/// Input is tightly packed, top-down, opaque BGRA8, already flattened by caller.
/// No file reads, network client, language installation, implicit language fallback,
/// resizing, capture, or clipboard access. Borrowed input is never persisted.
pub fn recognize_bgra(
    width: u32,
    height: u32,
    bgra: &[u8],
    language: OcrLanguage,
) -> Result<OcrOutput, OcrError> {
    validate_input(width, height, bgra, MAX_DIMENSION)?;
    platform::run(|| platform::recognize(width, height, bgra, language))
}

pub fn require_language(tag: &str, available: &[String]) -> Result<(), OcrError> {
    if available.iter().any(|value| value == tag) {
        Ok(())
    } else {
        Err(OcrError::LanguageUnavailable(tag.to_owned()))
    }
}

#[cfg(windows)]
pub(crate) mod workers {
    use super::OcrError;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::thread::{Scope, ScopedJoinHandle};

    pub(crate) struct Admission {
        active: AtomicUsize,
        limit: usize,
    }
    impl Admission {
        pub(crate) const fn new(limit: usize) -> Self {
            Self {
                active: AtomicUsize::new(0),
                limit,
            }
        }
        fn acquire(&self) -> Result<Permit<'_>, OcrError> {
            let mut active = self.active.load(Ordering::Acquire);
            loop {
                if active >= self.limit {
                    return Err(OcrError::Busy);
                }
                match self.active.compare_exchange_weak(
                    active,
                    active + 1,
                    Ordering::AcqRel,
                    Ordering::Acquire,
                ) {
                    Ok(_) => return Ok(Permit(self)),
                    Err(observed) => active = observed,
                }
            }
        }
    }
    struct Permit<'a>(&'a Admission);
    impl Drop for Permit<'_> {
        fn drop(&mut self) {
            self.0.active.fetch_sub(1, Ordering::Release);
        }
    }

    // A single nongeneric pool shared by capabilities and recognition. At most
    // 16 workers total, including those waiting for the recognition mutex.
    // Saturation never waits: reentrant calls return Busy rather than deadlock.
    pub(crate) static ADMISSION: Admission = Admission::new(16);

    // Injection is local to each invocation: no global failure switch or OS exhaustion.
    pub(crate) trait Spawner {
        fn spawn<'scope, 'env, T, F>(
            &self,
            scope: &'scope Scope<'scope, 'env>,
            work: F,
        ) -> std::io::Result<ScopedJoinHandle<'scope, T>>
        where
            F: FnOnce() -> T + Send + 'scope,
            T: Send + 'scope;
    }

    pub(crate) struct ThreadSpawner;
    impl Spawner for ThreadSpawner {
        fn spawn<'scope, 'env, T, F>(
            &self,
            scope: &'scope Scope<'scope, 'env>,
            work: F,
        ) -> std::io::Result<ScopedJoinHandle<'scope, T>>
        where
            F: FnOnce() -> T + Send + 'scope,
            T: Send + 'scope,
        {
            std::thread::Builder::new().spawn_scoped(scope, work)
        }
    }

    pub(crate) fn run<T: Send>(
        admission: &Admission,
        spawner: &impl Spawner,
        work: impl FnOnce() -> Result<T, OcrError> + Send,
    ) -> Result<T, OcrError> {
        // Held in the caller through join (also on spawn errors / worker panic).
        // No admission wait, no mutex guard transferred to a worker.
        let _permit = admission.acquire()?;
        std::thread::scope(|scope| {
            spawner
                .spawn(scope, work)
                .map_err(|error| OcrError::WorkerSpawn {
                    kind: error.kind(),
                    os_code: error.raw_os_error(),
                })?
                .join()
                .map_err(|_| OcrError::WorkerPanicked)?
        })
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use windows::{
        core::HSTRING,
        Globalization::Language,
        Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Storage::Streams::DataWriter,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };

    fn win<T>(stage: &'static str, value: windows::core::Result<T>) -> Result<T, OcrError> {
        value.map_err(|error| OcrError::Runtime {
            stage,
            hresult: error.code().0,
        })
    }
    pub fn run<T: Send>(work: impl FnOnce() -> Result<T, OcrError> + Send) -> Result<T, OcrError> {
        // windows-rs caches agile activation factories process-wide. Keep one
        // process-lifetime MTA usage lease so last-worker RoUninitialize cannot
        // tear down those cached factories between requests. No worker retained.
        static MTA: std::sync::OnceLock<Result<usize, OcrError>> = std::sync::OnceLock::new();
        MTA.get_or_init(|| {
            win("CoIncrementMTAUsage", unsafe {
                windows::Win32::System::Com::CoIncrementMTAUsage()
            })
            .map(|cookie| cookie.0 as usize)
        })
        .as_ref()
        .map_err(Clone::clone)?;
        workers::run(&workers::ADMISSION, &workers::ThreadSpawner, move || {
            // Fresh worker thread owns one successful RoInitialize/Uninitialize pair.
            win("RoInitialize", unsafe {
                RoInitialize(RO_INIT_MULTITHREADED)
            })?;
            struct Apartment;
            impl Drop for Apartment {
                fn drop(&mut self) {
                    unsafe { RoUninitialize() }
                }
            }
            let _apartment = Apartment;
            work()
        })
    }
    pub fn capabilities() -> Result<OcrCapabilities, OcrError> {
        let languages = win(
            "AvailableRecognizerLanguages",
            OcrEngine::AvailableRecognizerLanguages(),
        )?;
        let mut available_languages = Vec::new();
        for i in 0..win("Languages.Size", languages.Size())? {
            let language = win("Languages.GetAt", languages.GetAt(i))?;
            available_languages.push(win("LanguageTag", language.LanguageTag())?.to_string());
        }
        Ok(OcrCapabilities {
            available_languages,
            max_dimension: win("MaxImageDimension", OcrEngine::MaxImageDimension())?,
        })
    }
    pub fn recognize(
        width: u32,
        height: u32,
        bgra: &[u8],
        language: OcrLanguage,
    ) -> Result<OcrOutput, OcrError> {
        // Serialize bitmap allocation/recognition across callers, bounding owned
        // raster copies to one request (input itself remains caller-owned).
        static RECOGNITION: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _recognition = RECOGNITION.lock().map_err(|_| OcrError::WorkerPanicked)?;
        let caps = capabilities()?;
        validate_input(width, height, bgra, caps.max_dimension)?;
        require_language(language.tag(), &caps.available_languages)?;
        let requested = win(
            "CreateLanguage",
            Language::CreateLanguage(&HSTRING::from(language.tag())),
        )?;
        let engine = win(
            "TryCreateFromLanguage",
            OcrEngine::TryCreateFromLanguage(&requested),
        )?;
        let actual = win("RecognizerLanguage", engine.RecognizerLanguage())?;
        let actual_tag = win("RecognizerLanguage.LanguageTag", actual.LanguageTag())?.to_string();
        if actual_tag != language.tag() {
            return Err(OcrError::LanguageUnavailable(language.tag().to_owned()));
        }
        let bitmap = win(
            "SoftwareBitmap.Create",
            SoftwareBitmap::Create(BitmapPixelFormat::Bgra8, width as i32, height as i32),
        )?;
        let result = (|| {
            let writer = win("DataWriter", DataWriter::new())?;
            win("WriteBytes", writer.WriteBytes(bgra))?;
            let buffer = win("DetachBuffer", writer.DetachBuffer())?;
            win("CopyFromBuffer", bitmap.CopyFromBuffer(&buffer))?;
            let operation = win("RecognizeAsync", engine.RecognizeAsync(&bitmap))?;
            let recognized = win("RecognizeAsync.join", operation.join())?;
            let text = win("OcrResult.Text", recognized.Text())?.to_string();
            let native_lines = win("OcrResult.Lines", recognized.Lines())?;
            let mut lines = Vec::new();
            let mut boxes = Vec::new();
            for i in 0..win("Lines.Size", native_lines.Size())? {
                let line = win("Lines.GetAt", native_lines.GetAt(i))?;
                lines.push(win("Line.Text", line.Text())?.to_string());
                let words = win("Line.Words", line.Words())?;
                let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
                for j in 0..win("Words.Size", words.Size())? {
                    let r = win("Word.BoundingRect", win("Words.GetAt", words.GetAt(j))?.BoundingRect())?;
                    x0 = x0.min(r.X);
                    y0 = y0.min(r.Y);
                    x1 = x1.max(r.X + r.Width);
                    y1 = y1.max(r.Y + r.Height);
                }
                boxes.push(if x1 >= x0 && y1 >= y0 { [x0, y0, x1 - x0, y1 - y0] } else { [0.0; 4] });
            }
            Ok(OcrOutput {
                language: language.tag(),
                text,
                lines,
                boxes,
            })
        })();
        let close = win("SoftwareBitmap.Close", bitmap.Close());
        let value = result?;
        close?;
        Ok(value)
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;
    pub fn run<T>(_: impl FnOnce() -> Result<T, OcrError>) -> Result<T, OcrError> {
        Err(OcrError::UnsupportedPlatform)
    }
    pub fn capabilities() -> Result<OcrCapabilities, OcrError> {
        Err(OcrError::UnsupportedPlatform)
    }
    pub fn recognize(_: u32, _: u32, _: &[u8], _: OcrLanguage) -> Result<OcrOutput, OcrError> {
        Err(OcrError::UnsupportedPlatform)
    }
}

pub const MAX_PIXELS: u64 = 16_000_000;
pub const MAX_DIMENSION: u32 = 4096;

pub fn validate_input(
    width: u32,
    height: u32,
    bgra: &[u8],
    engine_max: u32,
) -> Result<(), OcrError> {
    let max = engine_max.min(MAX_DIMENSION);
    let pixels = u64::from(width) * u64::from(height);
    if width == 0 || height == 0 || width > max || height > max || pixels > MAX_PIXELS {
        return Err(OcrError::InvalidDimensions);
    }
    let expected = (pixels * 4) as usize;
    if bgra.len() != expected {
        return Err(OcrError::InvalidByteLength {
            expected,
            actual: bgra.len(),
        });
    }
    if bgra.iter().skip(3).step_by(4).any(|alpha| *alpha != 255) {
        return Err(OcrError::NonOpaqueInput);
    }
    Ok(())
}
