//! Screen eyedropper: native, opaque input shields over frozen physical monitor frames.
use crate::screen::{self, Frame};
use std::{
    ptr::null_mut,
    sync::{mpsc, Mutex, Once},
};
use tauri::{AppHandle, Manager, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        Input::KeyboardAndMouse::{ReleaseCapture, SetCapture},
        WindowsAndMessaging::*,
    },
};

type Outcome = Result<Option<String>, String>;
struct Session {
    owner: String,
    request: String,
    frames: Vec<Frame>,
    windows: Vec<isize>,
    gesture: PickGesture,
    sender: mpsc::Sender<Outcome>,
}
// All native/GDI work (including drop) stays on the Tauri main thread.
static SESSION: Mutex<Option<Session>> = Mutex::new(None);
static CANCELLED: Mutex<CancelledRequests> = Mutex::new(CancelledRequests(Vec::new()));
static REGISTER: Once = Once::new();
const CLASS: &str = "PromptShotEyedropper";
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
pub fn active() -> bool {
    SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some()
}

fn finish(result: Outcome) {
    let session = SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
    if let Some(s) = session {
        // Remove windows BEFORE releasing frames, and never hold the mutex during DestroyWindow.
        unsafe {
            ReleaseCapture();
        }
        for h in &s.windows {
            unsafe {
                DestroyWindow(*h as HWND);
            }
        }
        let _ = s.sender.send(result);
    }
}
pub fn cancel_owner(owner: &str) {
    let matches = SESSION
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .as_ref()
        .is_some_and(|s| s.owner == owner);
    if matches {
        finish(Ok(None));
    }
}
#[tauri::command]
pub fn cancel_screen_color(
    app: AppHandle,
    window: WebviewWindow,
    request: String,
) -> Result<(), String> {
    let owner = window.label().to_owned();
    if !owner.starts_with("editor-") || request.is_empty() || request.len() > 128 {
        return Err("Demande pipette invalide".into());
    }
    app.run_on_main_thread(move || {
        let matches = SESSION
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .is_some_and(|s| owns(&s.owner, &s.request, &owner, &request));
        if matches {
            finish(Ok(None));
        } else {
            CANCELLED.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remember(&owner, &request);
        }
    })
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pick_screen_color(app: AppHandle, window: WebviewWindow, request: String) -> Outcome {
    let owner = window.label().to_owned();
    if !owner.starts_with("editor-") || request.is_empty() || request.len() > 128 {
        return Err("Demande pipette invalide".into());
    }
    let (sender, receiver) = mpsc::channel();
    let a = app.clone();
    app.run_on_main_thread(move || {
        if CANCELLED.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take(&owner, &request) {
            let _ = sender.send(Ok(None));
            return;
        }
        if a.get_webview_window(&owner).is_none() {
            let _ = sender.send(Ok(None));
            return;
        }
        if active() || crate::capture::active(&a) {
            let _ = sender.send(Err("Une sélection écran est déjà en cours".into()));
            return;
        }
        start(owner, request, sender);
    })
    .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        receiver
            .recv()
            .unwrap_or_else(|_| Err("Pipette interrompue".into()))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn start(owner: String, request: String, sender: mpsc::Sender<Outcome>) {
    let monitors = screen::monitors();
    let frames: Vec<_> = monitors.iter().map(Frame::grab).collect();
    if frames.is_empty()
        || frames.iter().any(|f| f.dc().is_null())
        || monitors != screen::monitors()
    {
        let _ = sender.send(Err("Impossible de figer les écrans".into()));
        return;
    }
    let class = wide(CLASS);
    unsafe {
        let instance = GetModuleHandleW(null_mut());
        REGISTER.call_once(|| {
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(proc);
            wc.hInstance = instance;
            wc.hCursor = LoadCursorW(null_mut(), IDC_CROSS);
            wc.lpszClassName = class.as_ptr();
            RegisterClassW(&wc);
        });
        *SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Session {
            owner,
            request,
            frames,
            windows: vec![],
            gesture: PickGesture::default(),
            sender,
        });
        let mons: Vec<_> = SESSION
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .unwrap()
            .frames
            .iter()
            .map(|f| f.mon.clone())
            .collect();
        for m in &mons {
            let h = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class.as_ptr(),
                class.as_ptr(),
                WS_POPUP,
                m.x,
                m.y,
                m.w,
                m.h,
                null_mut(),
                null_mut(),
                instance,
                null_mut(),
            );
            if h.is_null() {
                finish(Err("Création de la pipette impossible".into()));
                return;
            }
            let attached = {
                let mut guard = SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                if let Some(s) = guard.as_mut() {
                    s.windows.push(h as isize);
                    true
                } else {
                    false
                }
            };
            if !attached {
                // A sent WM_DISPLAYCHANGE/WM_CLOSE may cancel reentrantly during creation.
                DestroyWindow(h);
                return;
            }
        }
        let windows = SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().unwrap().windows.clone();
        for (h, m) in windows.iter().zip(&mons) {
            screen::place(*h as HWND, m, true);
            UpdateWindow(*h as HWND);
        }
        let (x, y) = screen::cursor();
        let i = mons.iter().position(|m| m.contains(x, y)).unwrap_or(0);
        if !screen::force_foreground(windows[i] as HWND) {
            finish(Err("Le clavier de la pipette n’a pas pu être activé".into()));
        }
    }
}

unsafe extern "system" fn proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        WM_ERASEBKGND => 1,
        WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
        WM_PAINT => {
            let mut ps: PAINTSTRUCT = std::mem::zeroed();
            let dc = BeginPaint(h, &mut ps);
            if let Some(s) = SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
                if let Some(i) = s.windows.iter().position(|w| *w == h as isize) {
                    let f = &s.frames[i];
                    BitBlt(dc, 0, 0, f.mon.w, f.mon.h, f.dc(), 0, 0, SRCCOPY);
                }
            }
            EndPaint(h, &ps);
            0
        }
        WM_LBUTTONDOWN => {
            if let Some(s) = SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
                s.gesture.press();
            }
            SetCapture(h);
            0 // Both down and up are consumed; NEVER forward the click.
        }
        WM_LBUTTONUP => {
            let (x, y) = screen::cursor();
            let result = {
                let mut guard = SESSION.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                guard.as_mut().and_then(|s| {
                    if !s.gesture.release() {
                        return None;
                    }
                    s.frames.iter().find_map(|f| {
                        local_point(&f.mon, x, y)
                            .map(|(lx, ly)| f.read(lx, ly, 1, 1).map(|px| Some(bgra_hex(&px))))
                    })
                })
            };
            if let Some(value) = result {
                finish(value);
            } else {
                ReleaseCapture();
            }
            0
        }
        WM_KEYDOWN if wp == 27 => {
            finish(Ok(None));
            0
        }
        WM_RBUTTONDOWN | WM_CLOSE | WM_DISPLAYCHANGE => {
            finish(Ok(None));
            0
        }
        WM_ACTIVATE if wp & 0xffff == WA_INACTIVE as usize => {
            finish(Ok(None));
            0
        }
        _ => DefWindowProcW(h, msg, wp, lp),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn physical_negative_coordinates_and_bgra_are_exact() {
        let m = crate::screen::Monitor {
            index: 0,
            name: String::new(),
            primary: false,
            x: -1920,
            y: -1080,
            w: 1920,
            h: 1080,
            scale: 1.5,
        };
        assert_eq!(local_point(&m, -1919, -1078), Some((1, 2)));
        assert_eq!(local_point(&m, 0, -1), None);
        assert_eq!(bgra_hex(&[0x56, 0x34, 0x12, 0]), "#123456");
    }
    #[test]
    fn cancel_before_start_is_consumed_only_by_matching_request() {
        let mut cancelled = CancelledRequests::default();
        cancelled.remember("editor-1", "a");
        assert!(!cancelled.take("editor-1", "b"));
        assert!(!cancelled.take("editor-2", "a"));
        assert!(cancelled.take("editor-1", "a"));
        assert!(!cancelled.take("editor-1", "a"));
        for i in 0..256 {
            cancelled.remember("editor-1", &i.to_string());
        }
        assert!(cancelled.0.len() <= 128);
    }
    #[test]
    fn cancellation_is_scoped_to_owner_and_request() {
        assert!(owns("editor-1", "a", "editor-1", "a"));
        assert!(!owns("editor-1", "b", "editor-1", "a"));
        assert!(!owns("editor-2", "a", "editor-1", "a"));
    }
    #[test]
    fn release_without_press_never_selects() {
        let mut gesture = PickGesture::default();
        assert!(!gesture.release());
        gesture.press();
        assert!(gesture.release());
        assert!(!gesture.release());
    }
}
#[derive(Default)]
struct CancelledRequests(Vec<(String, String)>);
impl CancelledRequests {
    fn remember(&mut self, owner: &str, request: &str) {
        if self.0.len() >= 128 {
            self.0.remove(0);
        }
        self.0.push((owner.into(), request.into()));
    }
    fn take(&mut self, owner: &str, request: &str) -> bool {
        if let Some(i) = self.0.iter().position(|(o, r)| owns(o, r, owner, request)) {
            self.0.remove(i);
            true
        } else {
            false
        }
    }
}
fn owns(owner: &str, request: &str, expected_owner: &str, expected_request: &str) -> bool {
    owner == expected_owner && request == expected_request
}
fn local_point(m: &crate::screen::Monitor, x: i32, y: i32) -> Option<(i32, i32)> {
    m.contains(x, y).then_some((x - m.x, y - m.y))
}
fn bgra_hex(pixel: &[u8]) -> String {
    format!("#{:02X}{:02X}{:02X}", pixel[2], pixel[1], pixel[0])
}
#[derive(Default)]
struct PickGesture {
    pressed: bool,
}
impl PickGesture {
    fn press(&mut self) {
        self.pressed = true;
    }
    fn release(&mut self) -> bool {
        std::mem::take(&mut self.pressed)
    }
}
