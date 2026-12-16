//! Pure admission for a bounded final raster from one frozen physical monitor.
pub fn authorize(caller: &str, index: usize, session: &str, generation: u64, aio: bool) -> bool {
    generation > 0
        && aio
        && caller == format!("overlay-{index}")
        && session == generation.to_string()
}
/// i64 intermediates reject hostile IPC extremes before the GDI read/allocation.
pub fn local_rect(m: [i32; 4], r: [i32; 4]) -> Result<[i32; 4], &'static str> {
    let [mx, my, mw, mh] = m.map(i64::from);
    let [x, y, w, h] = r.map(i64::from);
    let (lx, ly) = (x - mx, y - my);
    if w < 1
        || h < 1
        || w > 4096
        || h > 4096
        || w * h > 16_000_000
        || lx < 0
        || ly < 0
        || lx + w > mw
        || ly + h > mh
    {
        return Err("zone OCR physique hors écran ou trop grande");
    }
    Ok([lx as i32, ly as i32, w as i32, h as i32])
}
/// Read only after admission, detach the exact crop, then canonicalize the
/// undefined GDI X byte to the established opaque RGB capture contract.
pub fn final_crop(
    m: [i32; 4],
    r: [i32; 4],
    mut read: impl FnMut(i32, i32, i32, i32) -> Vec<u8>,
) -> Result<Vec<u8>, &'static str> {
    let [x, y, w, h] = local_rect(m, r)?;
    let mut pixels = read(x, y, w, h);
    if pixels.len() != w as usize * h as usize * 4 {
        return Err("pixels OCR incomplets");
    }
    for pixel in pixels.chunks_exact_mut(4) {
        pixel[3] = 255;
    }
    Ok(pixels)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounds_are_absolute_physical_checked_before_reading() {
        assert_eq!(
            local_rect([-2560, -1440, 2560, 1440], [-1921, -1080, 1280, 720]),
            Ok([639, 360, 1280, 720])
        );
        for r in [
            [-2561, -1440, 1, 1],
            [-2560, -1441, 1, 1],
            [-2560, -1440, 0, 1],
            [-2560, -1440, 1, -1],
            [-1, -1, 2, 2],
            [i32::MAX, i32::MIN, 1, 1],
            [-2560, -1440, 4097, 1],
        ] {
            assert!(local_rect([-2560, -1440, 2560, 1440], r).is_err());
        }
        assert!(local_rect([0, 0, 8192, 8192], [0, 0, 4096, 4096]).is_err());
    }
    #[test]
    fn final_raster_reads_only_selected_pixels_and_matches_opaque_v1_rgb() {
        let mut reads = vec![];
        let pixels = final_crop([-100, -200, 4, 3], [-99, -199, 2, 1], |x, y, w, h| {
            reads.push([x, y, w, h]);
            // Synthetic GDI BGRX; fourth byte is deliberately not alpha.
            vec![11, 22, 33, 0, 44, 55, 66, 99]
        })
        .unwrap();
        assert_eq!(reads, vec![[1, 1, 2, 1]]);
        assert_eq!(pixels, vec![11, 22, 33, 255, 44, 55, 66, 255]);
        assert!(final_crop([0, 0, 4, 3], [-1, 0, 1, 1], |_, _, _, _| panic!(
            "invalid crop reached reader"
        ))
        .is_err());
        assert!(final_crop([0, 0, 4, 3], [0, 0, 2, 1], |_, _, _, _| vec![0; 4]).is_err());
    }
    #[test]
    fn caller_generation_and_aio_are_required() {
        assert!(!authorize("overlay-1", 1, "0", 0, true)); // New frames not published yet.
        assert!(authorize("overlay-1", 1, "101", 101, true));
        for (caller, index, id, generation, aio) in [
            ("editor-1", 1, "101", 101, true),
            ("overlay-0", 1, "101", 101, true),
            ("overlay-1", 1, "0101", 101, true),
            ("overlay-1", 1, "101", 102, true),
            ("overlay-1", 1, "101", 101, false),
        ] {
            assert!(!authorize(caller, index, id, generation, aio));
        }
    }
}
