#[path = "../../src-tauri/src/ocr.rs"]
mod ocr;
#[cfg(windows)]
mod worker_tests;

#[test]
fn concurrent_bilingual_requests_start_together_and_repeat() {
    let start = std::sync::Barrier::new(4);
    std::thread::scope(|scope| {
        let mut callers = Vec::new();
        for index in 0..4 {
            let start = &start;
            callers.push(scope.spawn(move || {
                start.wait();
                for round in 0..3 {
                    let language = if (index + round) % 2 == 0 {
                        ocr::OcrLanguage::EnglishUs
                    } else {
                        ocr::OcrLanguage::FrenchFr
                    };
                    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                        .join("../out/v2-ocr/fixtures");
                    let pixels =
                        std::fs::read(dir.join(format!("{}.bgra", language.tag()))).unwrap();
                    let expected =
                        std::fs::read_to_string(dir.join(format!("{}.txt", language.tag())))
                            .unwrap();
                    let result = ocr::recognize_bgra(1400, 160, &pixels, language).unwrap();
                    assert_eq!(result.language, language.tag());
                    assert_eq!(result.text.trim(), expected);
                    assert_eq!(result.lines.join(" "), expected);
                    println!(
                        "CONCURRENT caller={index} round={round} {} {:?}",
                        result.language, result.text
                    );
                }
            }));
        }
        for caller in callers {
            caller.join().unwrap();
        }
    });
}

#[test]
fn real_bilingual_synth_ocr() {
    let caps = ocr::capabilities().expect("Windows OCR capability query");
    println!(
        "CAPABILITIES {:?}, engine max {}",
        caps.available_languages, caps.max_dimension
    );
    for language in [ocr::OcrLanguage::EnglishUs, ocr::OcrLanguage::FrenchFr] {
        assert!(caps
            .available_languages
            .iter()
            .any(|tag| tag == language.tag()));
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../out/v2-ocr/fixtures");
        let pixels = std::fs::read(dir.join(format!("{}.bgra", language.tag()))).unwrap();
        let expected = match language {
            ocr::OcrLanguage::EnglishUs => "SYNTH English local OCR",
            ocr::OcrLanguage::FrenchFr => "SYNTH été français déjà Noël",
        };
        assert_eq!(
            std::fs::read_to_string(dir.join(format!("{}.txt", language.tag()))).unwrap(),
            expected
        );
        let result =
            ocr::recognize_bgra(1400, 160, &pixels, language).expect("real Windows RecognizeAsync");
        println!(
            "RECOGNIZED {} {:?}; lines {:?}",
            result.language, result.text, result.lines
        );
        assert_eq!(result.language, language.tag());
        assert_eq!(result.text.trim(), expected);
        assert_eq!(result.lines.join(" "), expected);
    }
}

#[test]
fn rejects_dimension_overflow_and_engine_limit_before_bytes() {
    for (width, height, max) in [
        (1, 0, 4096),
        (u32::MAX, u32::MAX, 4096),
        (4097, 1, 10000),
        (4096, 4096, 10000),
        (101, 1, 100),
        (1, 1, 0),
    ] {
        assert_eq!(
            ocr::validate_input(width, height, &[], max),
            Err(ocr::OcrError::InvalidDimensions)
        );
    }
    assert_eq!(
        ocr::validate_input(4096, 1, &vec![255; 4096 * 4], 10000),
        Ok(())
    );
    assert_eq!(
        ocr::validate_input(4000, 4000, &[], 10000),
        Err(ocr::OcrError::InvalidByteLength {
            expected: 64_000_000,
            actual: 0
        })
    );
    assert_eq!(
        ocr::validate_input(1, 1, &[255; 5], 4096),
        Err(ocr::OcrError::InvalidByteLength {
            expected: 4,
            actual: 5
        })
    );
    assert_eq!(
        ocr::recognize_bgra(0, 1, &[], ocr::OcrLanguage::EnglishUs).unwrap_err(),
        ocr::OcrError::InvalidDimensions
    );
}

#[test]
fn language_selection_is_explicit_and_never_falls_back() {
    assert_eq!(ocr::OcrLanguage::EnglishUs.tag(), "en-US");
    assert_eq!(ocr::OcrLanguage::FrenchFr.tag(), "fr-FR");
    let english_only = vec!["en-US".to_owned()];
    assert_eq!(ocr::require_language("en-US", &english_only), Ok(()));
    for (tag, available) in [
        ("fr-FR", &english_only[..]),
        ("en", &english_only[..]),
        ("en-US", &[][..]),
    ] {
        assert_eq!(
            ocr::require_language(tag, available),
            Err(ocr::OcrError::LanguageUnavailable(tag.to_owned()))
        );
    }
}

#[test]
fn repeated_and_concurrent_capabilities_survive_worker_teardown() {
    for _ in 0..4 {
        assert!(ocr::capabilities().unwrap().max_dimension > 0);
    }
    std::thread::scope(|scope| {
        let workers: Vec<_> = (0..4).map(|_| scope.spawn(ocr::capabilities)).collect();
        for worker in workers {
            assert!(worker.join().unwrap().unwrap().max_dimension > 0);
        }
    });
}

#[test]
fn blank_image_returns_empty_text_not_unavailable() {
    let result = ocr::recognize_bgra(
        300,
        100,
        &vec![255; 300 * 100 * 4],
        ocr::OcrLanguage::EnglishUs,
    )
    .unwrap();
    assert_eq!(result.text, "");
    assert!(result.lines.is_empty());
}

#[test]
fn validates_exact_opaque_bgra_input() {
    assert_eq!(
        ocr::validate_input(0, 1, &[], 4096),
        Err(ocr::OcrError::InvalidDimensions)
    );
    assert_eq!(
        ocr::validate_input(1, 1, &[0; 3], 4096),
        Err(ocr::OcrError::InvalidByteLength {
            expected: 4,
            actual: 3
        })
    );
    assert_eq!(
        ocr::validate_input(1, 1, &[0, 0, 0, 0], 4096),
        Err(ocr::OcrError::NonOpaqueInput)
    );
    assert_eq!(ocr::validate_input(1, 1, &[255; 4], 4096), Ok(()));
}
