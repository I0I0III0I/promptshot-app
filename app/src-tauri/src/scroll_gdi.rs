//! Acquisition GDI d'un rectangle physique, sur le thread de travail de la capture défilante.
//! Chaque handle GDI est créé, utilisé et libéré sur le thread appelant (aucun partage), ce qui
//! libère le thread GUI : l'interface reste fluide même à ~60 acquisitions par seconde.
use std::{ffi::c_void, mem::zeroed, ptr::null_mut};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::UI::HiDpi::{
    SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
/// Coordonnées physiques garanties sur ce thread (Per-Monitor v2), restaurées à la sortie.
struct Dpi(DPI_AWARENESS_CONTEXT);
impl Drop for Dpi {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { SetThreadDpiAwarenessContext(self.0) };
        }
    }
}
struct Resources {
    screen: HDC,
    dc: HDC,
    dib: HBITMAP,
    old: HGDIOBJ,
}
impl Drop for Resources {
    fn drop(&mut self) {
        unsafe {
            if !self.old.is_null() && self.old as isize != -1 {
                SelectObject(self.dc, self.old);
            }
            if !self.dc.is_null() {
                DeleteDC(self.dc);
            }
            if !self.dib.is_null() {
                DeleteObject(self.dib);
            }
            if !self.screen.is_null() {
                ReleaseDC(null_mut::<std::ffi::c_void>() as HWND, self.screen);
            }
        }
    }
}
/// Pixels RGB (3 octets par pixel, lignes de haut en bas) du rectangle physique `r`.
pub fn grab(r: [i32; 4]) -> Result<Vec<u8>, String> {
    let [x, y, w, h] = r;
    if w <= 0 || h <= 0 || x.checked_add(w).is_none() || y.checked_add(h).is_none() {
        return Err("Zone invalide".into());
    }
    let len = super::scroll_stitch::checked_len(w as usize, h as usize)
        .map_err(|_| "Zone trop grande")?;
    let mut rgb = Vec::new();
    rgb.try_reserve_exact(len).map_err(|_| "Mémoire insuffisante")?;
    unsafe {
        let _dpi = Dpi(SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2));
        let mut g = Resources {
            screen: GetDC(null_mut()),
            dc: null_mut(),
            dib: null_mut(),
            old: null_mut(),
        };
        if g.screen.is_null() {
            return Err("GDI GetDC refusé".into());
        }
        g.dc = CreateCompatibleDC(g.screen);
        if g.dc.is_null() {
            return Err("GDI DC indisponible".into());
        }
        let mut bi: BITMAPINFO = zeroed();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = w;
        bi.bmiHeader.biHeight = -h;
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB;
        let mut bits: *mut c_void = null_mut();
        g.dib = CreateDIBSection(g.screen, &bi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if g.dib.is_null() || bits.is_null() {
            return Err("GDI bitmap indisponible".into());
        }
        g.old = SelectObject(g.dc, g.dib);
        if g.old.is_null() || g.old as isize == -1 {
            return Err("GDI sélection bitmap refusée".into());
        }
        if BitBlt(g.dc, 0, 0, w, h, g.screen, x, y, SRCCOPY | CAPTUREBLT) == 0 || GdiFlush() == 0 {
            return Err("Acquisition écran invalide : aucun assemblage".into());
        }
        // Conversion BGRA → RGB pendant la copie : une seule passe, aucun tampon intermédiaire.
        let bgra = std::slice::from_raw_parts(bits as *const u8, len / 3 * 4);
        for p in bgra.as_chunks::<4>().0 {
            rgb.extend_from_slice(&[p[2], p[1], p[0]]);
        }
    }
    Ok(rgb)
}
