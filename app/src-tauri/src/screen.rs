//! Écrans et copies d'écran GDI, en pixels physiques (validé à l'étape 0 : 60/60 cas exacts).
use serde::Serialize;
use std::{ffi::c_void, mem::zeroed, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{BOOL, HWND, LPARAM, POINT, RECT},
    Graphics::Gdi::*,
    UI::{HiDpi::*, WindowsAndMessaging::*},
};

#[derive(Clone, Serialize, Debug, PartialEq)]
pub struct Monitor {
    pub index: usize,
    pub name: String,
    pub primary: bool,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub scale: f64,
}

impl Monitor {
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
}

pub fn monitors() -> Vec<Monitor> {
    unsafe extern "system" fn cb(h: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        let v = &mut *(data as *mut Vec<Monitor>);
        let mut mi: MONITORINFOEXW = zeroed();
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        GetMonitorInfoW(h, &mut mi as *mut _ as *mut MONITORINFO);
        let r = mi.monitorInfo.rcMonitor;
        let (mut dx, mut dy) = (96u32, 96u32);
        GetDpiForMonitor(h, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
        v.push(Monitor {
            index: v.len(),
            name: String::from_utf16_lossy(&mi.szDevice).trim_end_matches('\0').to_string(),
            primary: mi.monitorInfo.dwFlags & MONITORINFOF_PRIMARY != 0,
            x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top,
            scale: dx as f64 / 96.0,
        });
        1
    }
    let mut v: Vec<Monitor> = vec![];
    unsafe { EnumDisplayMonitors(null_mut(), null_mut(), Some(cb), &mut v as *mut _ as LPARAM) };
    v
}

pub fn cursor() -> (i32, i32) {
    let mut p = POINT { x: 0, y: 0 };
    unsafe { GetCursorPos(&mut p) };
    (p.x, p.y)
}

/// Image figée d'un écran, gardée dans un bitmap GDI (aucune copie mémoire au moment du gel).
pub struct Frame {
    pub mon: Monitor,
    dc: isize,
    bmp: isize,
    old: isize,
}
// Les objets GDI ne sont utilisés que depuis le fil principal ; le verrou de session sérialise l'accès.
unsafe impl Send for Frame {}

impl Frame {
    pub fn grab(m: &Monitor) -> Frame {
        unsafe {
            let screen = GetDC(null_mut());
            let dc = CreateCompatibleDC(screen);
            let bmp = CreateCompatibleBitmap(screen, m.w, m.h);
            let old = SelectObject(dc, bmp);
            BitBlt(dc, 0, 0, m.w, m.h, screen, m.x, m.y, SRCCOPY | CAPTUREBLT);
            ReleaseDC(null_mut(), screen);
            Frame { mon: m.clone(), dc: dc as isize, bmp: bmp as isize, old: old as isize }
        }
    }

    pub fn dc(&self) -> HDC { self.dc as HDC }

    /// Pixels BGRA (ligne 0 en haut) d'un rectangle local à l'écran.
    pub fn read(&self, x: i32, y: i32, w: i32, h: i32) -> Vec<u8> {
        unsafe {
            let mut bi: BITMAPINFO = zeroed();
            bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bi.bmiHeader.biWidth = w;
            bi.bmiHeader.biHeight = -h;
            bi.bmiHeader.biPlanes = 1;
            bi.bmiHeader.biBitCount = 32;
            bi.bmiHeader.biCompression = BI_RGB;
            let mut bits: *mut c_void = null_mut();
            let dib = CreateDIBSection(self.dc(), &bi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
            let tmp = CreateCompatibleDC(self.dc());
            let prev = SelectObject(tmp, dib);
            BitBlt(tmp, 0, 0, w, h, self.dc(), x, y, SRCCOPY);
            GdiFlush();
            let out = std::slice::from_raw_parts(bits as *const u8, (w * h * 4) as usize).to_vec();
            SelectObject(tmp, prev);
            DeleteDC(tmp);
            DeleteObject(dib);
            out
        }
    }
}

impl Drop for Frame {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.dc as HDC, self.old as HGDIOBJ);
            DeleteObject(self.bmp as HGDIOBJ);
            DeleteDC(self.dc as HDC);
        }
    }
}

/// Place une fenêtre au rectangle physique exact, au premier plan.
pub fn place(hwnd: HWND, m: &Monitor, show: bool) {
    let flags = SWP_NOACTIVATE | if show { SWP_SHOWWINDOW } else { 0 };
    unsafe { SetWindowPos(hwnd, HWND_TOPMOST, m.x, m.y, m.w, m.h, flags) };
}

/// Donne le clavier à une fenêtre de l'app alors qu'une autre application est au premier plan.
/// Windows refuse SetForegroundWindow à un processus en arrière-plan : on rattache temporairement
/// notre fil d'entrée à celui de la fenêtre active (méthode documentée AttachThreadInput).
pub fn force_foreground(hwnd: HWND) -> bool {
    use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::SetFocus;
    unsafe {
        let fg = GetForegroundWindow();
        if fg == hwnd { return true; }
        let me = GetCurrentThreadId();
        let other = if fg.is_null() { 0 } else { GetWindowThreadProcessId(fg, null_mut()) };
        let attached = other != 0 && other != me && AttachThreadInput(other, me, 1) != 0;
        BringWindowToTop(hwnd);
        SetForegroundWindow(hwnd);
        SetFocus(hwnd);
        if attached { AttachThreadInput(other, me, 0); }
        GetForegroundWindow() == hwnd
    }
}

pub fn hide(hwnd: HWND) {
    unsafe { ShowWindow(hwnd, SW_HIDE) };
}

pub fn window_rect(hwnd: HWND) -> (i32, i32, i32, i32) {
    let mut r: RECT = unsafe { zeroed() };
    unsafe { GetWindowRect(hwnd, &mut r) };
    (r.left, r.top, r.right - r.left, r.bottom - r.top)
}

/// BGRA -> PNG RVB.
pub fn png(w: u32, h: u32, bgra: &[u8]) -> Vec<u8> {
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for px in bgra.chunks_exact(4) { rgb.extend_from_slice(&[px[2], px[1], px[0]]); }
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::Fast);
        enc.write_header().and_then(|mut wr| wr.write_image_data(&rgb)).expect("encodage PNG");
    }
    out
}
