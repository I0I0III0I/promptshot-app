//! Fenêtres natives qui affichent l'image figée de chaque écran, sous l'interface de sélection.
//! Affichage par BitBlt depuis le bitmap du gel : quelques millisecondes, sans passer par la WebView.
use crate::screen::Frame;
use std::{ptr::null_mut, sync::{Mutex, Once}};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::*,
};

pub const CLASS_NAME: &str = "PromptShotFrozen";

/// (hwnd, dc du bitmap figé, largeur, hauteur)
static WINDOWS: Mutex<Vec<(isize, isize, i32, i32)>> = Mutex::new(Vec::new());
static REGISTER: Once = Once::new();

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(Some(0)).collect() }

unsafe extern "system" fn proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        WM_ERASEBKGND => 1,
        WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
        WM_PAINT => {
            let mut ps: PAINTSTRUCT = std::mem::zeroed();
            let hdc = BeginPaint(h, &mut ps);
            let found = WINDOWS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().find(|e| e.0 == h as isize).copied();
            if let Some((_, src, w, hh)) = found { BitBlt(hdc, 0, 0, w, hh, src as HDC, 0, 0, SRCCOPY); }
            EndPaint(h, &ps);
            0
        }
        _ => DefWindowProcW(h, msg, wp, lp),
    }
}

/// Affiche une fenêtre figée par écran (fil principal uniquement).
pub fn show(frames: &[Frame]) {
    let class = wide(CLASS_NAME);
    unsafe {
        let inst = GetModuleHandleW(null_mut());
        REGISTER.call_once(|| {
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(proc);
            wc.hInstance = inst;
            wc.hCursor = LoadCursorW(null_mut(), IDC_CROSS);
            wc.lpszClassName = class.as_ptr();
            RegisterClassW(&wc);
        });
        for f in frames {
            let m = &f.mon;
            let h = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class.as_ptr(), class.as_ptr(), WS_POPUP,
                m.x, m.y, m.w, m.h, null_mut(), null_mut(), inst, null_mut(),
            );
            // Enregistrer avant d'afficher : WM_PAINT lit cette table (pas de verrou tenu pendant l'affichage).
            WINDOWS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push((h as isize, f.dc() as isize, m.w, m.h));
            SetWindowPos(h, HWND_TOPMOST, m.x, m.y, m.w, m.h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            UpdateWindow(h);
        }
    }
}

/// Détruit les fenêtres figées. À appeler AVANT de libérer les images (Frame).
pub fn close_all() {
    let list: Vec<_> = std::mem::take(&mut *WINDOWS.lock().unwrap_or_else(std::sync::PoisonError::into_inner));
    for (h, ..) in list { unsafe { DestroyWindow(h as HWND) }; }
}

pub fn handles() -> Vec<isize> { WINDOWS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().map(|e| e.0).collect() }
