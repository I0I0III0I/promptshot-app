//! Synthetic fixture entry for explicitly opted-in native test sessions only.
//! No file reads, screen reconfiguration or user image data.
use tauri::AppHandle;

fn requested(test_mode: bool, args: &[String]) -> bool {
    test_mode && args.iter().any(|arg| arg == "--test-image-4k")
}

fn coordinate_grid(width: u32, height: u32) -> Vec<u8> {
    let mut bgra = vec![0; width as usize * height as usize * 4];
    for y in 0..height {
        for x in 0..width {
            let i = (y as usize * width as usize + x as usize) * 4;
            bgra[i] = (((x >> 8) & 15) | (((y >> 8) & 15) << 4)) as u8;
            bgra[i + 1] = (y & 255) as u8;
            bgra[i + 2] = (x & 255) as u8;
            bgra[i + 3] = 255;
        }
    }
    bgra
}

/// Inject only when the RUNNING application owns an enabled test output session.
/// Source creation is outside editor timing; opening still uses the normal card/snapshot/protocol.
pub fn inject_if_requested(app: &AppHandle, args: &[String]) -> bool {
    if !requested(crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_some(), args) {
        return false;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let (w, h) = (3840, 2160);
        let bgra = coordinate_grid(w, h);
        let png = crate::screen::png(w, h, &bgra).expect("encodage PNG du motif de test");
        let png_bytes = png.len();
        let main = app.clone();
        let _ = app.run_on_main_thread(move || {
            crate::quick::push(
                &main,
                crate::capture::Mode::Screen,
                crate::capture::Rect {
                    x: 0,
                    y: 0,
                    w: w as i32,
                    h: h as i32,
                },
                &bgra,
                png,
            );
            crate::capture::test_hook_pub(
                "fixture.json",
                &serde_json::json!({
                    "source":"synthetic_coordinate_grid","w":w,"h":h,"png_bytes":png_bytes
                }),
            );
        });
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixture_requires_explicit_test_session_and_flag() {
        let args = vec!["promptshot.exe".to_owned(), "--test-image-4k".to_owned()];
        assert!(!requested(false, &args));
        assert!(requested(true, &args));
        assert!(!requested(true, &[]));
        assert!(!requested(true, &["--test-image-4k-other".to_owned()]));
    }
    #[test]
    fn fixture_bytes_encode_coordinates_across_byte_boundaries() {
        let p = coordinate_grid(513, 257);
        let index = (256 * 513 + 257) * 4;
        assert_eq!(&p[index..index + 4], &[0x11, 0, 1, 255]);
        assert!(p.chunks_exact(4).all(|p| p[3] == 255));
    }
    #[test]
    fn fixture_png_and_bgra_are_the_same_source() {
        let bgra = coordinate_grid(48, 32);
        let png = crate::screen::png(48, 32, &bgra).unwrap();
        let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_eq!(decoded.dimensions(), (48, 32));
        for (rgba, bgra) in decoded.as_raw().chunks_exact(4).zip(bgra.chunks_exact(4)) {
            assert_eq!(rgba, &[bgra[2], bgra[1], bgra[0], 255]);
        }
    }
}
