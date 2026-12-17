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
    /// Le rectangle est validé contre l'image figée avant toute allocation GDI, et chaque objet GDI
    /// est vérifié : aucun appelant (IPC compris) ne peut provoquer une lecture hors du bitmap.
    pub fn read(&self, x: i32, y: i32, w: i32, h: i32) -> Result<Vec<u8>, String> {
        let len = frame_len(self.mon.w, self.mon.h, x, y, w, h)
            .ok_or_else(|| format!("zone hors de l'image figée : {x},{y} {w}×{h}"))?;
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
            if dib.is_null() || bits.is_null() {
                if !dib.is_null() { DeleteObject(dib); }
                return Err(format!("allocation GDI impossible ({w}×{h})"));
            }
            let tmp = CreateCompatibleDC(self.dc());
            if tmp.is_null() {
                DeleteObject(dib);
                return Err("contexte GDI indisponible".into());
            }
            let prev = SelectObject(tmp, dib);
            let copied = BitBlt(tmp, 0, 0, w, h, self.dc(), x, y, SRCCOPY) != 0;
            GdiFlush();
            // `len` = w × h × 4, exactement la taille de la section DIB 32 bits demandée ci-dessus.
            let out = copied.then(|| std::slice::from_raw_parts(bits as *const u8, len).to_vec());
            SelectObject(tmp, prev);
            DeleteDC(tmp);
            DeleteObject(dib);
            out.ok_or_else(|| "copie GDI de l'image figée échouée".into())
        }
    }
}

/// Taille en octets (BGRA) d'un rectangle local entièrement contenu dans une image `mw × mh`,
/// calculée en i64 : les valeurs extrêmes venues de l'IPC sont refusées au lieu de déborder.
fn frame_len(mw: i32, mh: i32, x: i32, y: i32, w: i32, h: i32) -> Option<usize> {
    let [mw, mh, x, y, w, h] = [mw, mh, x, y, w, h].map(i64::from);
    let inside = w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= mw && y + h <= mh;
    inside.then(|| usize::try_from(w * h * 4).ok()).flatten()
}

/// Coin local (à l'écran `m`) d'un rectangle absolu entièrement contenu dans cet écran, sans débordement.
pub fn local_origin(m: &Monitor, x: i32, y: i32, w: i32, h: i32) -> Option<(i32, i32)> {
    let (lx, ly) = (x.checked_sub(m.x)?, y.checked_sub(m.y)?);
    frame_len(m.w, m.h, lx, ly, w, h).map(|_| (lx, ly))
}

#[cfg(test)]
mod read_bounds_tests {
    use super::*;

    #[test]
    fn frame_len_accepts_exact_bounds_and_rejects_hostile_extremes() {
        assert_eq!(frame_len(2560, 1440, 0, 0, 2560, 1440), Some(2560 * 1440 * 4));
        assert_eq!(frame_len(2560, 1440, 2559, 1439, 1, 1), Some(4));
        for (x, y, w, h) in [
            (0, 0, 0, 1), (0, 0, 1, -1), (-1, 0, 1, 1), (0, -1, 1, 1),
            (2560, 0, 1, 1), (0, 1440, 1, 1), (1, 0, 2560, 1440),
            (100, 0, i32::MAX, 10), (0, 100, 10, i32::MAX), (i32::MAX, i32::MAX, i32::MAX, i32::MAX),
        ] {
            assert_eq!(frame_len(2560, 1440, x, y, w, h), None, "{x},{y} {w}×{h}");
        }
    }

    #[test]
    fn local_origin_handles_negative_monitors_without_overflow() {
        let m = Monitor { index: 1, name: "SYNTH".into(), primary: false, x: -2560, y: -1440, w: 2560, h: 1440, scale: 1.0 };
        assert_eq!(local_origin(&m, -2400, -1300, 640, 360), Some((160, 140)));
        assert_eq!(local_origin(&m, -2560, -1440, 2560, 1440), Some((0, 0)));
        // L'ancien test `lx + rect.w > m.w` en i32 débordait ici et laissait passer la zone.
        assert_eq!(local_origin(&m, -2400, -1300, i32::MAX, 10), None);
        assert_eq!(local_origin(&m, i32::MAX, i32::MIN, 1, 1), None);
        assert_eq!(local_origin(&m, 0, 0, 1, 1), None);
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
    force_foreground_traced(hwnd, |_| {})
}

/// Same operations and order; the normal caller supplies a monomorphized no-op.
/// Only the guarded editor diagnostic supplies timestamps (no extra Win32 queries).
pub(crate) fn force_foreground_traced(hwnd: HWND, mut mark:impl FnMut(&str)) -> bool {
    use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::SetFocus;
    unsafe {
        mark("foreground_query_begin");
        let fg = GetForegroundWindow();
        mark("foreground_query_end");
        if fg == hwnd { mark("foreground_already_active"); return true; }
        mark("foreground_threads_begin");
        let me = GetCurrentThreadId();
        let other = if fg.is_null() { 0 } else { GetWindowThreadProcessId(fg, null_mut()) };
        mark("foreground_threads_end");
        let attached = other != 0 && other != me && {
            mark("attach_begin");
            let ok=AttachThreadInput(other, me, 1) != 0;
            mark("attach_end");ok
        };
        mark("bring_to_top_begin");
        BringWindowToTop(hwnd);
        mark("bring_to_top_end");
        mark("set_foreground_begin");
        SetForegroundWindow(hwnd);
        mark("set_foreground_end");
        mark("win32_focus_begin");
        SetFocus(hwnd);
        mark("win32_focus_end");
        if attached { mark("detach_begin"); AttachThreadInput(other, me, 0); mark("detach_end"); }
        mark("foreground_verify_begin");
        let result=GetForegroundWindow() == hwnd;
        mark("foreground_verify_end");
        result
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

/// Fenêtre capturable (mode fenêtre). Rectangle = cadre visible (DWMWA_EXTENDED_FRAME_BOUNDS),
/// en pixels physiques, sans la bordure de redimensionnement invisible de Windows 10/11.
#[derive(Clone, Serialize, Debug)]
pub struct WinInfo { pub hwnd: isize, pub title: String, pub x: i32, pub y: i32, pub w: i32, pub h: i32 }

/// Fenêtres visibles de premier niveau, de la plus haute à la plus basse dans l'empilement.
/// Exclues : fenêtres de PromptShot, masquées (cloaked), réduites, traversantes, invisibles, bureau.
pub fn windows() -> Vec<WinInfo> {
    use windows_sys::Win32::{Graphics::Dwm::*, System::Threading::GetCurrentProcessId};
    unsafe extern "system" fn cb(h: HWND, data: LPARAM) -> BOOL {
        let v = &mut *(data as *mut Vec<WinInfo>);
        if IsWindowVisible(h) == 0 || IsIconic(h) != 0 { return 1; }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if pid == GetCurrentProcessId() { return 1; }
        let mut cloaked = 0u32;
        DwmGetWindowAttribute(h, DWMWA_CLOAKED as u32, &mut cloaked as *mut _ as *mut c_void, 4);
        if cloaked != 0 { return 1; }
        let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
        if ex & WS_EX_TRANSPARENT != 0 { return 1; }
        if ex & WS_EX_LAYERED != 0 {
            let (mut key, mut alpha, mut flags) = (0u32, 255u8, 0u32);
            if GetLayeredWindowAttributes(h, &mut key, &mut alpha, &mut flags) != 0 && flags & LWA_ALPHA != 0 && alpha == 0 { return 1; }
        }
        let mut cls = [0u16; 64];
        let n = GetClassNameW(h, cls.as_mut_ptr(), 64);
        let class = String::from_utf16_lossy(&cls[..n as usize]);
        if class == "Progman" || class == "WorkerW" { return 1; }
        let mut t = [0u16; 256];
        let n = GetWindowTextW(h, t.as_mut_ptr(), 256);
        let title = String::from_utf16_lossy(&t[..n as usize]);
        if ex & WS_EX_TOOLWINDOW != 0 && title.is_empty() { return 1; }
        let mut r: RECT = zeroed();
        if DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut _ as *mut c_void, std::mem::size_of::<RECT>() as u32) != 0 {
            GetWindowRect(h, &mut r);
        }
        let (w, hh) = (r.right - r.left, r.bottom - r.top);
        if w <= 1 || hh <= 1 { return 1; }
        let title = if title.is_empty() && class == "Shell_TrayWnd" { "Barre des tâches".to_string() } else { title };
        v.push(WinInfo { hwnd: h as isize, title, x: r.left, y: r.top, w, h: hh });
        1
    }
    let mut v: Vec<WinInfo> = vec![];
    unsafe { EnumWindows(Some(cb), &mut v as *mut _ as LPARAM) };
    v
}

/// Fenêtre de l'empilement complet, menus et listes déroulantes compris (minuteur Fenêtre, C6).
#[derive(Clone, Debug, PartialEq)]
pub struct StackWin { pub pid: u32, /** Menu, liste déroulante ou palette : jamais la fenêtre principale. */ pub popup: bool, pub x: i32, pub y: i32, pub w: i32, pub h: i32 }

/// Toutes les fenêtres visibles des autres applications, de la plus haute à la plus basse,
/// y compris les menus (#32768) et les fenêtres surgissantes sans titre que `windows()` écarte.
pub fn stack() -> Vec<StackWin> {
    use windows_sys::Win32::{Graphics::Dwm::*, System::Threading::GetCurrentProcessId};
    unsafe extern "system" fn cb(h: HWND, data: LPARAM) -> BOOL {
        let v = &mut *(data as *mut Vec<StackWin>);
        if IsWindowVisible(h) == 0 || IsIconic(h) != 0 { return 1; }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if pid == GetCurrentProcessId() { return 1; }
        let mut cloaked = 0u32;
        DwmGetWindowAttribute(h, DWMWA_CLOAKED as u32, &mut cloaked as *mut _ as *mut c_void, 4);
        if cloaked != 0 { return 1; }
        let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
        if ex & WS_EX_TRANSPARENT != 0 { return 1; }
        let mut cls = [0u16; 64];
        let n = GetClassNameW(h, cls.as_mut_ptr(), 64);
        let class = String::from_utf16_lossy(&cls[..n as usize]);
        if class == "Progman" || class == "WorkerW" { return 1; }
        let style = GetWindowLongW(h, GWL_STYLE) as u32;
        let owned = !GetWindow(h, GW_OWNER).is_null();
        let popup = class == "#32768" || ex & WS_EX_TOOLWINDOW != 0 || (style & WS_POPUP != 0 && style & WS_CAPTION != WS_CAPTION && owned);
        let mut r: RECT = zeroed();
        if DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut _ as *mut c_void, std::mem::size_of::<RECT>() as u32) != 0 {
            GetWindowRect(h, &mut r);
        }
        let (w, hh) = (r.right - r.left, r.bottom - r.top);
        if w <= 1 || hh <= 1 { return 1; }
        v.push(StackWin { pid, popup, x: r.left, y: r.top, w, h: hh });
        1
    }
    let mut v: Vec<StackWin> = vec![];
    unsafe { EnumWindows(Some(cb), &mut v as *mut _ as LPARAM) };
    v
}

/// Rectangle réduit à la boîte englobante de ses parties visibles sur les écrans.
pub fn clip_to_monitors<'a>(r: crate::capture::Rect, mons: impl Iterator<Item = &'a Monitor>) -> Option<crate::capture::Rect> {
    let (mut x0, mut y0, mut x1, mut y1) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    for m in mons {
        let (a, b) = (r.x.max(m.x), r.y.max(m.y));
        let (c, d) = ((r.x + r.w).min(m.x + m.w), (r.y + r.h).min(m.y + m.h));
        if c > a && d > b { x0 = x0.min(a); y0 = y0.min(b); x1 = x1.max(c); y1 = y1.max(d); }
    }
    (x1 > x0).then(|| crate::capture::Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
}

/// Exclut une fenêtre de toutes les copies d'écran (Windows 10 2004+) : la pile d'accès rapide
/// n'apparaît ni dans l'écran figé ni dans les captures suivantes.
pub fn exclude_from_capture(hwnd: HWND) {
    unsafe { SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) };
}

/// Zone de travail (écran sans la barre des tâches) : gauche, haut, droite, bas en pixels physiques.
pub fn work_area(m: &Monitor) -> (i32, i32, i32, i32) {
    unsafe {
        let pt = POINT { x: m.x + m.w / 2, y: m.y + m.h / 2 };
        let hm = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut mi: MONITORINFO = zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(hm, &mut mi) != 0 {
            let r = mi.rcWork;
            return (r.left, r.top, r.right, r.bottom);
        }
    }
    (m.x, m.y, m.x + m.w, m.y + m.h)
}

/// Place une fenêtre au-dessus de tout, sans l'activer.
pub fn place_rect(hwnd: HWND, x: i32, y: i32, w: i32, h: i32, show: bool) {
    let flags = SWP_NOACTIVATE | if show { SWP_SHOWWINDOW } else { 0 };
    unsafe { SetWindowPos(hwnd, HWND_TOPMOST, x, y, w, h, flags) };
}

/// BGRA -> PNG RVB. Une erreur d'encodage est renvoyée à l'appelant au lieu de tuer son thread.
pub fn png(w: u32, h: u32, bgra: &[u8]) -> Result<Vec<u8>, String> {
    let mut rgb = Vec::with_capacity(w as usize * h as usize * 3);
    for px in bgra.chunks_exact(4) { rgb.extend_from_slice(&[px[2], px[1], px[0]]); }
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::Fast);
        enc.write_header().and_then(|mut wr| wr.write_image_data(&rgb))
            .map_err(|e| format!("encodage PNG : {e}"))?;
    }
    Ok(out)
}
