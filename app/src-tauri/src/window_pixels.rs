//! WGC BGRA8 premultiplied bytes -> bounded straight RGBA. No capture fallback.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PixelError {
    Dimensions,
    Buffer,
    Pitch,
    Allocation,
    OpaqueSource,
    Encode,
}
#[derive(Debug, PartialEq, Eq)]
pub struct StraightRgba {
    pub w: u32,
    pub h: u32,
    pub rgba: Vec<u8>,
}
pub fn from_wgc_bgra(
    w: u32,
    h: u32,
    pitch: usize,
    bytes: &[u8],
) -> Result<StraightRgba, PixelError> {
    let len = byte_len(w, h)?;
    let row = w as usize * 4;
    if pitch < row || pitch > 131072 {
        return Err(PixelError::Pitch);
    }
    let required = pitch
        .checked_mul(h as usize - 1)
        .and_then(|n| n.checked_add(row))
        .ok_or(PixelError::Buffer)?;
    if bytes.len() < required {
        return Err(PixelError::Buffer);
    }
    let mut rgba = Vec::new();
    rgba.try_reserve_exact(len)
        .map_err(|_| PixelError::Allocation)?;
    for y in 0..h as usize {
        for p in bytes[y * pitch..y * pitch + row].chunks_exact(4) {
            let a = u32::from(p[3]);
            if a == 0 {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
                continue;
            }
            // Undo association in the encoded UNORM byte domain. This is not
            // an sRGB transfer-function conversion or linear-light compositing.
            let straight = |c: u8| ((u32::from(c) * 255 + a / 2) / a).min(255) as u8;
            rgba.extend_from_slice(&[straight(p[2]), straight(p[1]), straight(p[0]), p[3]]);
        }
    }
    Ok(StraightRgba { w, h, rgba })
}
pub fn byte_len(w: u32, h: u32) -> Result<usize, PixelError> {
    let area = u64::from(w) * u64::from(h);
    if w == 0 || h == 0 || w > 16384 || h > 16384 || area > 67_108_864 {
        return Err(PixelError::Dimensions);
    }
    usize::try_from(area * 4).map_err(|_| PixelError::Dimensions)
}
pub fn transparent_png(image: &StraightRgba) -> Result<Vec<u8>, PixelError> {
    validate(image)?;
    if image.rgba.chunks_exact(4).all(|p| p[3] == 255) {
        return Err(PixelError::OpaqueSource);
    }
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, image.w, image.h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|_| PixelError::Encode)?;
        writer
            .write_image_data(&image.rgba)
            .map_err(|_| PixelError::Encode)?;
        writer.finish().map_err(|_| PixelError::Encode)?;
    }
    Ok(out)
}
fn validate(image: &StraightRgba) -> Result<(), PixelError> {
    if image.rgba.len() != byte_len(image.w, image.h)? {
        return Err(PixelError::Buffer);
    }
    Ok(())
}
pub fn thumbnail_png(raster: &StraightRgba) -> Result<Vec<u8>, PixelError> {
    validate(raster)?;
    let img = image::RgbaImage::from_raw(raster.w, raster.h, raster.rgba.clone())
        .ok_or(PixelError::Buffer)?;
    let k = (672.0 / raster.w as f64)
        .min(420.0 / raster.h as f64)
        .min(1.0);
    let mut thumb = image::imageops::thumbnail(
        &img,
        ((raster.w as f64 * k).round() as u32).max(1),
        ((raster.h as f64 * k).round() as u32).max(1),
    );
    for p in thumb.pixels_mut() {
        if p[3] == 0 {
            p.0 = [0; 4];
        }
    }
    let mut out = std::io::Cursor::new(Vec::new());
    thumb
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|_| PixelError::Encode)?;
    Ok(out.into_inner())
}
#[cfg(test)]
mod tests {
    #[test]
    fn transparent_chain_encodes_and_decodes_original_and_quick_thumbnail() {
        use super::*;
        let raw = [
            99, 88, 77, 0, 20, 60, 100, 128, 50, 25, 10, 64, 24, 80, 200, 255,
        ];
        let r = from_wgc_bgra(4, 1, 16, &raw).unwrap();
        let png = transparent_png(&r).unwrap();
        assert_eq!(
            image::load_from_memory(&png).unwrap().to_rgba8().as_raw(),
            &r.rgba
        );
        let thumb = thumbnail_png(&r).unwrap();
        assert_eq!(
            image::load_from_memory(&thumb).unwrap().to_rgba8().as_raw(),
            &r.rgba
        );
        if let Some(out) = crate::qa::var_os("WGC_SYNTH_OUT") {
            std::fs::write(std::path::Path::new(&out).join("original.png"), png).unwrap();
            std::fs::write(std::path::Path::new(&out).join("thumbnail.png"), thumb).unwrap();
        }
        let opaque = StraightRgba {
            w: 1,
            h: 1,
            rgba: vec![1, 2, 3, 255],
        };
        assert_eq!(transparent_png(&opaque), Err(PixelError::OpaqueSource));
    }

    #[test]
    fn all_alpha_values_have_bounded_integer_unassociation_and_canonical_zero() {
        for alpha in 0..=255u8 {
            for channel in 0..=255u8 {
                let pixel = from_wgc_bgra(1, 1, 4, &[channel, channel, channel, alpha]).unwrap();
                let expected = if alpha == 0 {
                    0
                } else {
                    ((channel as f64 * 255.0 / alpha as f64).round().min(255.0)) as u8
                };
                assert_eq!(pixel.rgba, [expected, expected, expected, alpha]);
            }
        }
    }
    #[test]
    fn malformed_buffer_dimensions_and_pitch_are_rejected_before_allocation() {
        for (w, h, pitch, bytes) in [
            (0, 1, 4, &[0u8; 4][..]),
            (16385, 1, 65540, &[][..]),
            (8193, 8193, 32772, &[][..]),
            (1, 1, 3, &[0; 4][..]),
            (1, 1, usize::MAX, &[0; 4][..]),
            (1, 2, 4, &[0; 7][..]),
        ] {
            assert!(from_wgc_bgra(w, h, pitch, bytes).is_err());
        }
    }
    #[test]
    fn zero_alpha_source_and_scaled_thumbnail_do_not_become_opaque() {
        let r = from_wgc_bgra(1, 1, 4, &[99, 88, 77, 0]).unwrap();
        assert_eq!(
            image::load_from_memory(&transparent_png(&r).unwrap())
                .unwrap()
                .to_rgba8()
                .as_raw(),
            &[0, 0, 0, 0]
        );
        let r = StraightRgba {
            w: 1000,
            h: 1,
            rgba: [0, 0, 0, 0].repeat(1000),
        };
        let thumb = image::load_from_memory(&thumbnail_png(&r).unwrap())
            .unwrap()
            .to_rgba8();
        assert_eq!(thumb.dimensions(), (672, 1));
        assert!(thumb.as_raw().iter().all(|v| *v == 0));
    }
    use super::*;
    #[test]
    fn padded_premultiplied_bgra_becomes_straight_rgba_without_dividing_zero() {
        let raw = [
            99, 88, 77, 0, 20, 60, 100, 128, 9, 9, 9, 9, 50, 25, 10, 64, 24, 80, 200, 255, 8, 8, 8,
            8,
        ];
        let r = from_wgc_bgra(2, 2, 12, &raw).unwrap();
        assert_eq!(
            r.rgba,
            [0, 0, 0, 0, 199, 120, 40, 128, 40, 100, 199, 64, 200, 80, 24, 255]
        );
    }
}
