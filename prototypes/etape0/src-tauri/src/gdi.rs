//! Accès Win32 bruts : moniteurs (pixels physiques), copie d'écran GDI, placement de fenêtre.
use crate::MonitorInfo;
use std::{ffi::c_void, mem::zeroed, path::Path, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{BOOL, HWND, LPARAM, RECT},
    Graphics::Gdi::*,
    UI::{HiDpi::*, WindowsAndMessaging::*},
};

pub fn monitors() -> Vec<MonitorInfo> {
    unsafe extern "system" fn cb(h: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        let v = &mut *(data as *mut Vec<MonitorInfo>);
        let mut mi: MONITORINFOEXW = zeroed();
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        GetMonitorInfoW(h, &mut mi as *mut _ as *mut MONITORINFO);
        let r = mi.monitorInfo.rcMonitor;
        let (mut dx, mut dy) = (96u32, 96u32);
        GetDpiForMonitor(h, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
        let name = String::from_utf16_lossy(&mi.szDevice).trim_end_matches('\0').to_string();
        let primary = mi.monitorInfo.dwFlags & MONITORINFOF_PRIMARY != 0;
        v.push(MonitorInfo {
            index: v.len(),
            name: if primary { format!("{name} (principal)") } else { name },
            x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top,
            scale: dx as f64 / 96.0,
        });
        1
    }
    let mut v: Vec<MonitorInfo> = vec![];
    unsafe { EnumDisplayMonitors(null_mut(), null_mut(), Some(cb), &mut v as *mut _ as LPARAM) };
    v
}

/// Copie GDI d'un rectangle du bureau virtuel (pixels physiques) -> BGRA, ligne 0 en haut.
pub fn grab(x: i32, y: i32, w: i32, h: i32) -> Vec<u8> {
    let mut buf = vec![0u8; (w * h * 4) as usize];
    unsafe {
        let screen = GetDC(null_mut());
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp);
        BitBlt(mem, 0, 0, w, h, screen, x, y, SRCCOPY | CAPTUREBLT);
        let mut bi: BITMAPINFO = zeroed();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = w;
        bi.bmiHeader.biHeight = -h;
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB;
        GetDIBits(mem, bmp, 0, h as u32, buf.as_mut_ptr() as *mut c_void, &mut bi, DIB_RGB_COLORS);
        SelectObject(mem, old);
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(null_mut(), screen);
    }
    buf
}

pub fn place(hwnd: HWND, x: i32, y: i32, w: i32, h: i32) {
    unsafe { SetWindowPos(hwnd, HWND_TOPMOST, x, y, w, h, SWP_NOACTIVATE) };
}

pub fn cursor() -> (i32, i32) {
    let mut p = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
    unsafe { GetCursorPos(&mut p) };
    (p.x, p.y)
}

pub fn window_rect(hwnd: HWND) -> (i32, i32, i32, i32) {
    let mut r: RECT = unsafe { zeroed() };
    unsafe { GetWindowRect(hwnd, &mut r) };
    (r.left, r.top, r.right - r.left, r.bottom - r.top)
}

pub fn dpi_awareness() -> &'static str {
    unsafe {
        let ctx = GetThreadDpiAwarenessContext();
        if AreDpiAwarenessContextsEqual(ctx, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != 0 { "per-monitor-v2" }
        else if AreDpiAwarenessContextsEqual(ctx, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE) != 0 { "per-monitor" }
        else if AreDpiAwarenessContextsEqual(ctx, DPI_AWARENESS_CONTEXT_SYSTEM_AWARE) != 0 { "system" }
        else { "unaware" }
    }
}

/// BMP 24 bits descendant : décodé nativement par WebView2, sans compression.
pub fn bmp(w: i32, h: i32, bgra: &[u8]) -> Vec<u8> {
    let stride = ((w * 3 + 3) & !3) as usize;
    let size = 54 + stride * h as usize;
    let mut out = Vec::with_capacity(size);
    out.extend_from_slice(b"BM");
    out.extend_from_slice(&(size as u32).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&54u32.to_le_bytes());
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&w.to_le_bytes());
    out.extend_from_slice(&(-h).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&24u16.to_le_bytes());
    out.extend_from_slice(&[0u8; 24]);
    for row in bgra.chunks_exact((w * 4) as usize) {
        let start = out.len();
        for px in row.chunks_exact(4) { out.extend_from_slice(&px[..3]); }
        out.resize(start + stride, 0);
    }
    out
}

pub fn write_png(path: &Path, w: u32, h: u32, rgb: &[u8]) -> Result<(), Box<dyn std::error::Error>> {
    let f = std::io::BufWriter::new(std::fs::File::create(path)?);
    let mut enc = png::Encoder::new(f, w, h);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header()?.write_image_data(rgb)?;
    Ok(())
}
