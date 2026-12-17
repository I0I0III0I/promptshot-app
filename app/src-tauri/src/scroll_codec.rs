//! Final admission before any Quick/history publication. No global limit changes.
use super::scroll_stitch::{checked_len, Raster};
use std::io::{self, Write};
pub const MAX_PNG: usize = 8 * 1024 * 1024;
#[derive(Default)]
pub struct CappedPng(Vec<u8>);
impl CappedPng {
    pub fn len(&self) -> usize {
        self.0.len()
    }
}
impl Write for CappedPng {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_PNG.saturating_sub(self.0.len()) {
            return Err(io::Error::other(
                "PNG supérieur à 8 Mio : aucune publication",
            ));
        }
        self.0
            .try_reserve_exact(bytes.len())
            .map_err(io::Error::other)?;
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
/// Prepare both final immutable PNGs on the worker, not in Quick's GUI callback.
pub fn encode_delivery(r: Raster) -> Result<(Vec<u8>, Vec<u8>), String> {
    let (width, height) = (r.width, r.height);
    let (bgra, png) = encode(r)?;
    let k = (672.0 / width as f64).min(420.0 / height as f64).min(1.0);
    let w = ((width as f64 * k).round() as usize).max(1);
    let h = ((height as f64 * k).round() as usize).max(1);
    let len = checked_len(w, h).map_err(|_| "Vignette trop grande")?;
    let mut rgb = Vec::new();
    rgb.try_reserve_exact(len)
        .map_err(|_| "Mémoire insuffisante")?;
    for y in 0..h {
        for x in 0..w {
            let p = ((y * height / h) * width + x * width / w) * 4;
            rgb.extend_from_slice(&[bgra[p + 2], bgra[p + 1], bgra[p]]);
        }
    }
    let (_, thumb) = encode(Raster {
        width: w,
        height: h,
        rgb,
    })?;
    if thumb.len() > 1024 * 1024 {
        return Err("Vignette supérieure à 1 Mio : aucune publication".into());
    }
    Ok((png, thumb))
}
pub fn encode(r: Raster) -> Result<(Vec<u8>, Vec<u8>), String> {
    let len = checked_len(r.width, r.height)
        .map_err(|_| "Image trop grande (8192 px par côté, 16 Mpx)")?;
    if r.rgb.len() != len {
        return Err("Pixels invalides".into());
    }
    let mut out = CappedPng::default();
    {
        let mut e = png::Encoder::new(&mut out, r.width as u32, r.height as u32);
        e.set_color(png::ColorType::Rgb);
        e.set_depth(png::BitDepth::Eight);
        let mut writer = e.write_header().map_err(|e| e.to_string())?;
        writer
            .write_image_data(&r.rgb)
            .map_err(|e| format!("PNG refusé : {e}"))?;
        writer.finish().map_err(|e| format!("PNG refusé : {e}"))?;
    }
    let pixels = len
        .checked_div(3)
        .and_then(|p| p.checked_mul(4))
        .ok_or("Pixels invalides")?;
    let mut bgra = Vec::new();
    bgra.try_reserve_exact(pixels)
        .map_err(|_| "Mémoire insuffisante")?;
    for p in r.rgb.chunks_exact(3) {
        bgra.extend_from_slice(&[p[2], p[1], p[0], 255]);
    }
    Ok((bgra, out.0))
}
