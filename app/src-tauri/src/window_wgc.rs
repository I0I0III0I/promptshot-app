//! Exact-HWND WGC. No monitor/PrintWindow/chroma-key fallback.
use crate::window_pixels::{self, PixelError, StraightRgba};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Target {
    pub hwnd: isize,
    pub pid: u32,
    pub created: u64,
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    pub dpi: u32,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    InvalidTarget,
    ChangedTarget,
    Unsupported,
    Cancelled,
    Timeout,
    Busy,
    Spawn,
    WorkerPanic,
    Pixels(PixelError),
    Native { stage: &'static str, hresult: i32 },
}
impl From<PixelError> for Error {
    fn from(e: PixelError) -> Self {
        Self::Pixels(e)
    }
}
pub fn validate_target(expected: Target, current: Target, w: u32, h: u32) -> Result<(), Error> {
    window_pixels::byte_len(expected.w, expected.h)?;
    if expected.hwnd == 0
        || expected.pid == 0
        || expected.created == 0
        || expected.dpi == 0
        || i64::from(expected.x) + i64::from(expected.w) > i64::from(i32::MAX)
        || i64::from(expected.y) + i64::from(expected.h) > i64::from(i32::MAX)
    {
        return Err(Error::InvalidTarget);
    }
    if expected != current || (w, h) != (expected.w, expected.h) {
        return Err(Error::ChangedTarget);
    }
    Ok(())
}
pub fn poll(cancel: &AtomicBool, deadline: Instant) -> Result<(), Error> {
    if cancel.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    if Instant::now() >= deadline {
        return Err(Error::Timeout);
    }
    Ok(())
}
/// Blocking entry point. Owns an MTA worker; invoke off the GUI thread.
/// Poll deadlines bound empty-frame/GPU-busy waits, not synchronous OS/driver calls.
pub fn capture(target: Target, cancel: &AtomicBool) -> Result<StraightRgba, Error> {
    validate_target(target, target, target.w, target.h)?;
    poll(cancel, Instant::now() + Duration::from_secs(6))?;
    static ACTIVE: AtomicBool = AtomicBool::new(false);
    if ACTIVE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err(Error::Busy);
    }
    struct Permit(&'static AtomicBool);
    impl Drop for Permit {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release)
        }
    }
    let _permit = Permit(&ACTIVE);
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .name("window-wgc".into())
            .spawn_scoped(scope, move || unsafe { native::acquire(target, cancel) })
            .map_err(|_| Error::Spawn)?
            .join()
            .map_err(|_| Error::WorkerPanic)?
    })
}
pub fn snapshot(hwnd: isize) -> Result<Target, Error> {
    unsafe { native::snapshot(hwnd) }
}

mod native {
    use super::*;
    use windows::{
        core::Interface,
        Graphics::{
            Capture::*,
            DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
        },
        Win32::{
            Foundation::*,
            Graphics::{
                Direct3D::*,
                Direct3D11::*,
                Dwm::*,
                Dxgi::{Common::DXGI_FORMAT_B8G8R8A8_UNORM, IDXGIDevice},
            },
            System::{
                Threading::*,
                WinRT::{Direct3D11::*, Graphics::Capture::IGraphicsCaptureItemInterop, *},
            },
            UI::{HiDpi::*, WindowsAndMessaging::*},
        },
    };
    fn win<T>(stage: &'static str, r: windows::core::Result<T>) -> Result<T, Error> {
        r.map_err(|e| Error::Native {
            stage,
            hresult: e.code().0,
        })
    }
    struct Handle(HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
    struct Dpi(DPI_AWARENESS_CONTEXT);
    impl Drop for Dpi {
        fn drop(&mut self) {
            unsafe {
                let _ = SetThreadDpiAwarenessContext(self.0);
            }
        }
    }
    unsafe fn dpi() -> Result<Dpi, Error> {
        let p = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        // Binding is_invalid also rejects -1, but -1 is DPI_UNAWARE:
        // SetThreadDpiAwarenessContext documents only NULL as failure.
        if !dpi_context_was_set(p.0 as isize) {
            return Err(Error::InvalidTarget);
        }
        Ok(Dpi(p))
    }
    pub unsafe fn snapshot(value: isize) -> Result<Target, Error> {
        let _dpi = dpi()?;
        let hwnd = HWND(value as *mut _);
        if !IsWindow(Some(hwnd)).as_bool()
            || !IsWindowVisible(hwnd).as_bool()
            || IsIconic(hwnd).as_bool()
        {
            return Err(Error::InvalidTarget);
        }
        let mut pid = 0;
        let tid = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if tid == 0 || pid == 0 {
            return Err(Error::InvalidTarget);
        }
        let process = Handle(win(
            "OpenProcess",
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                false,
                pid,
            ),
        )?);
        if WaitForSingleObject(process.0, 0) != WAIT_TIMEOUT {
            return Err(Error::ChangedTarget);
        }
        let (mut created, mut exit, mut kernel, mut user) = (
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
        );
        win(
            "GetProcessTimes",
            GetProcessTimes(process.0, &mut created, &mut exit, &mut kernel, &mut user),
        )?;
        let mut r = RECT::default();
        win(
            "DWM frame bounds",
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut r as *mut _ as _,
                std::mem::size_of::<RECT>() as u32,
            ),
        )?;
        let mut cloaked = 0u32;
        win(
            "DWM cloaked",
            DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as _, 4),
        )?;
        if cloaked != 0 {
            return Err(Error::InvalidTarget);
        }
        let mut after = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut after));
        if after != pid {
            return Err(Error::ChangedTarget);
        }
        let target = Target {
            hwnd: value,
            pid,
            created: (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime),
            x: r.left,
            y: r.top,
            w: u32::try_from(i64::from(r.right) - i64::from(r.left))
                .map_err(|_| Error::InvalidTarget)?,
            h: u32::try_from(i64::from(r.bottom) - i64::from(r.top))
                .map_err(|_| Error::InvalidTarget)?,
            dpi: GetDpiForWindow(hwnd),
        };
        validate_target(target, target, target.w, target.h)?;
        Ok(target)
    }

    struct Mapped<'a>(&'a ID3D11DeviceContext, &'a ID3D11Texture2D);
    impl Drop for Mapped<'_> {
        fn drop(&mut self) {
            unsafe { self.0.Unmap(self.1, 0) }
        }
    }
    pub unsafe fn acquire(target: Target, cancel: &AtomicBool) -> Result<StraightRgba, Error> {
        // windows-rs caches agile factories: a process-lifetime MTA lease keeps
        // those valid between sequential/concurrent OCR and WGC workers.
        static MTA: std::sync::OnceLock<Result<usize, Error>> = std::sync::OnceLock::new();
        MTA.get_or_init(|| {
            win(
                "CoIncrementMTAUsage",
                windows::Win32::System::Com::CoIncrementMTAUsage(),
            )
            .map(|c| c.0 as usize)
        })
        .as_ref()
        .map_err(Clone::clone)?;
        win("RoInitialize", RoInitialize(RO_INIT_MULTITHREADED))?;
        struct Apartment;
        impl Drop for Apartment {
            fn drop(&mut self) {
                unsafe { RoUninitialize() }
            }
        }
        let _apt = Apartment;
        let _dpi = dpi()?;
        let deadline = Instant::now() + Duration::from_secs(6);
        poll(cancel, deadline)?;
        if !win("IsSupported", GraphicsCaptureSession::IsSupported())? {
            return Err(Error::Unsupported);
        }
        validate_target(target, snapshot(target.hwnd)?, target.w, target.h)?;
        let process = Handle(win(
            "retain process",
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                false,
                target.pid,
            ),
        )?);
        let mut device = None;
        let mut context = None;
        win(
            "D3D11CreateDevice",
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            ),
        )?;
        let device = device.ok_or(Error::Unsupported)?;
        let context = context.ok_or(Error::Unsupported)?;
        let dxgi: IDXGIDevice = win("device DXGI", device.cast())?;
        let rt: IDirect3DDevice = win(
            "WinRT device",
            win(
                "CreateDirect3D11DeviceFromDXGIDevice",
                CreateDirect3D11DeviceFromDXGIDevice(&dxgi),
            )?
            .cast(),
        )?;
        let interop: IGraphicsCaptureItemInterop = win(
            "capture factory",
            windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>(),
        )?;
        let item: GraphicsCaptureItem = win(
            "CreateForWindow",
            interop.CreateForWindow(HWND(target.hwnd as *mut _)),
        )?;
        let size = win("item.Size", item.Size())?;
        validate_target(
            target,
            snapshot(target.hwnd)?,
            size.Width as u32,
            size.Height as u32,
        )?;
        let mut pool = CloseOnce::new(
            win(
                "CreateFreeThreaded",
                Direct3D11CaptureFramePool::CreateFreeThreaded(
                    &rt,
                    DirectXPixelFormat::B8G8R8A8UIntNormalized,
                    2,
                    size,
                ),
            )?,
            |p| win("pool.Close", p.Close()),
        );
        let mut session = CloseOnce::new(
            win("CreateCaptureSession", pool.CreateCaptureSession(&item))?,
            |s| win("session.Close", s.Close()),
        );
        win("disable cursor", session.SetIsCursorCaptureEnabled(false))?;
        // Leave OS capture border and permission policy intact.
        win("StartCapture", session.StartCapture())?;
        let result = (|| {
            loop {
                poll(cancel, deadline)?;
                if WaitForSingleObject(process.0, 0) != WAIT_TIMEOUT {
                    return Err(Error::ChangedTarget);
                }
                validate_target(target, snapshot(target.hwnd)?, target.w, target.h)?;
                let mut frame = match pool.TryGetNextFrame() {
                    Ok(f) => CloseOnce::new(f, |f| win("frame.Close", f.Close())),
                    // windows-core maps S_OK/null to HRESULT 0. Do not turn
                    // E_POINTER/access-denied/device-loss into empty polls.
                    Err(e) if e.code().0 == 0 || e.code().0 as u32 == 0x8000000A => {
                        std::thread::sleep(Duration::from_millis(10));
                        continue;
                    }
                    Err(e) => {
                        return Err(Error::Native {
                            stage: "TryGetNextFrame",
                            hresult: e.code().0,
                        })
                    }
                };
                let sz = win("ContentSize", frame.ContentSize())?;
                validate_target(
                    target,
                    snapshot(target.hwnd)?,
                    sz.Width as u32,
                    sz.Height as u32,
                )?;
                let access: IDirect3DDxgiInterfaceAccess =
                    win("surface cast", win("Surface", frame.Surface())?.cast())?;
                let texture: ID3D11Texture2D = win("GetInterface", access.GetInterface())?;
                let mut desc = D3D11_TEXTURE2D_DESC::default();
                texture.GetDesc(&mut desc);
                if desc.Width != target.w
                    || desc.Height != target.h
                    || desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM
                    || desc.SampleDesc.Count != 1
                    || desc.ArraySize != 1
                    || desc.MipLevels != 1
                {
                    return Err(Error::ChangedTarget);
                }
                desc.Usage = D3D11_USAGE_STAGING;
                desc.BindFlags = 0;
                desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
                desc.MiscFlags = 0;
                let mut staging = None;
                win(
                    "CreateTexture2D",
                    device.CreateTexture2D(&desc, None, Some(&mut staging)),
                )?;
                let staging = staging.ok_or(Error::Unsupported)?;
                context.CopyResource(&staging, &texture);
                let map_deadline = deadline.min(Instant::now() + Duration::from_secs(2));
                let mut map = D3D11_MAPPED_SUBRESOURCE::default();
                loop {
                    poll(cancel, map_deadline)?;
                    match context.Map(
                        &staging,
                        0,
                        D3D11_MAP_READ,
                        D3D11_MAP_FLAG_DO_NOT_WAIT.0 as u32,
                        Some(&mut map),
                    ) {
                        Ok(()) => break,
                        Err(e) if e.code().0 as u32 == 0x887A000A => {
                            std::thread::sleep(Duration::from_millis(5))
                        }
                        Err(e) => {
                            return Err(Error::Native {
                                stage: "Map",
                                hresult: e.code().0,
                            })
                        }
                    }
                }
                let mapped = Mapped(&context, &staging);
                let pitch = map.RowPitch as usize;
                if map.pData.is_null() || pitch < target.w as usize * 4 || pitch > 131072 {
                    return Err(Error::Pixels(PixelError::Pitch));
                }
                let len = pitch
                    .checked_mul(target.h as usize - 1)
                    .and_then(|n| n.checked_add(target.w as usize * 4))
                    .ok_or(Error::Pixels(PixelError::Buffer))?;
                if len > isize::MAX as usize {
                    return Err(Error::Pixels(PixelError::Buffer));
                }
                // D3D11 guarantees a mapped RowPitch per texture row; include
                // only content bytes in the final row, never padding in outputs.
                let bytes = std::slice::from_raw_parts(map.pData as *const u8, len);
                let rgba = window_pixels::from_wgc_bgra(target.w, target.h, pitch, bytes)?;
                drop(mapped);
                frame.close()?;
                poll(cancel, deadline)?;
                validate_target(target, snapshot(target.hwnd)?, target.w, target.h)?;
                if rgba.rgba.chunks_exact(4).all(|p| p[3] == 255) {
                    return Err(Error::Pixels(PixelError::OpaqueSource));
                }
                return Ok(rgba);
            }
        })();
        // Try both closes even if acquisition failed. Each close is attempted once.
        let closed_session = session.close();
        let closed_pool = pool.close();
        let rgba = result?;
        closed_session?;
        closed_pool?;
        Ok(rgba)
    }
}
/// Per-capture reservation IDs are native-issued, never reused, and cancellation
/// can only affect the matching generation. No late result is published on cancel.
#[derive(Default)]
pub struct Requests {
    next: u64,
    active: Option<Reservation>,
}
struct Reservation {
    id: u64,
    target: Target,
    cancel: std::sync::Arc<AtomicBool>,
    dispatched: bool,
}
impl Requests {
    pub fn reserve(&mut self, target: Target) -> Result<u64, Error> {
        if self.busy() {
            return Err(Error::Busy);
        }
        validate_target(target, target, target.w, target.h)?;
        self.next = self
            .next
            .checked_add(1)
            .filter(|n| *n <= 9_007_199_254_740_991)
            .ok_or(Error::Busy)?;
        self.active = Some(Reservation {
            id: self.next,
            target,
            cancel: std::sync::Arc::new(AtomicBool::new(false)),
            dispatched: false,
        });
        Ok(self.next)
    }
    pub fn dispatch(&mut self, id: u64) -> Result<(Target, std::sync::Arc<AtomicBool>), Error> {
        let r = self
            .active
            .as_mut()
            .filter(|r| r.id == id && !r.dispatched)
            .ok_or(Error::InvalidTarget)?;
        r.dispatched = true;
        Ok((r.target, r.cancel.clone()))
    }
    pub fn cancel(&mut self, id: u64) {
        if let Some(r) = self.active.as_mut().filter(|r| r.id == id) {
            r.cancel.store(true, Ordering::Release);
            if !r.dispatched {
                self.active = None
            }
        }
    }
    pub fn retire(&mut self, id: u64) -> bool {
        if self.active.as_ref().is_some_and(|r| r.id == id) {
            let r = self.active.take().unwrap();
            !r.cancel.load(Ordering::Acquire)
        } else {
            false
        }
    }
    pub fn busy(&self) -> bool {
        self.active.is_some()
    }
    pub fn discard_prepared(&mut self) {
        if self.active.as_ref().is_some_and(|r| !r.dispatched) {
            self.active = None
        }
    }
}
struct CloseOnce<T> {
    value: Option<T>,
    close: fn(&T) -> Result<(), Error>,
}
impl<T> CloseOnce<T> {
    fn new(value: T, close: fn(&T) -> Result<(), Error>) -> Self {
        Self {
            value: Some(value),
            close,
        }
    }
    fn close(&mut self) -> Result<(), Error> {
        if let Some(v) = self.value.take() {
            (self.close)(&v)
        } else {
            Ok(())
        }
    }
}
impl<T> std::ops::Deref for CloseOnce<T> {
    type Target = T;
    fn deref(&self) -> &T {
        self.value.as_ref().expect("closed WGC resource used")
    }
}
impl<T> Drop for CloseOnce<T> {
    fn drop(&mut self) {
        let _ = self.close();
    }
}
fn dpi_context_was_set(previous: isize) -> bool {
    previous != 0
}
#[cfg(test)]
mod tests {
    #[test]
    fn previous_unaware_dpi_context_is_valid_and_must_be_restored() {
        assert!(!dpi_context_was_set(0));
        for previous in [-1, -2, -3, -4, -5, 123] {
            assert!(dpi_context_was_set(previous));
        }
    }

    #[test]
    fn explicit_close_failure_and_early_return_release_each_resource_once() {
        use super::*;
        use std::sync::{atomic::AtomicUsize, Arc};
        fn close(count: &Arc<AtomicUsize>) -> Result<(), Error> {
            count.fetch_add(1, Ordering::SeqCst);
            Err(Error::Unsupported)
        }
        let count = Arc::new(AtomicUsize::new(0));
        {
            let mut r = CloseOnce::new(count.clone(), close);
            assert_eq!(r.close(), Err(Error::Unsupported));
        }
        assert_eq!(count.load(Ordering::SeqCst), 1);
        {
            let _r = CloseOnce::new(count.clone(), close);
        }
        assert_eq!(count.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn ending_selection_discards_only_undispatched_reservations() {
        let mut requests = Requests::default();
        let id = requests.reserve(target()).unwrap();
        requests.discard_prepared();
        assert!(!requests.busy());
        assert!(requests.dispatch(id).is_err());
        let id = requests.reserve(target()).unwrap();
        let (_, cancel) = requests.dispatch(id).unwrap();
        requests.discard_prepared();
        assert!(requests.busy());
        assert!(!cancel.load(Ordering::Acquire));
        assert!(requests.retire(id));
    }
    #[test]
    fn reservations_refuse_overlap_and_stale_cancel_cannot_affect_new_capture() {
        use super::*;
        let mut requests = Requests::default();
        let id = requests.reserve(target()).unwrap();
        assert_eq!(requests.reserve(target()), Err(Error::Busy));
        let (_, cancel) = requests.dispatch(id).unwrap();
        assert!(requests.dispatch(id).is_err());
        requests.cancel(id + 1);
        assert!(!cancel.load(Ordering::Acquire));
        requests.cancel(id);
        assert!(!requests.retire(id));
        let next = requests.reserve(target()).unwrap();
        assert_ne!(next, id);
        requests.cancel(id);
        assert!(requests.retire(next));
    }

    use super::*;
    fn target() -> Target {
        Target {
            hwnd: 1,
            pid: 2,
            created: 3,
            x: -1921,
            y: -301,
            w: 4,
            h: 1,
            dpi: 144,
        }
    }
    #[test]
    fn geometry_and_generation_are_fail_closed_without_rescaling_negative_coordinates() {
        let t = target();
        assert_eq!(validate_target(t, t, 4, 1), Ok(()));
        for changed in [
            Target { hwnd: 2, ..t },
            Target { pid: 3, ..t },
            Target { created: 4, ..t },
            Target { x: t.x + 1, ..t },
            Target { dpi: 192, ..t },
            Target { w: 5, ..t },
        ] {
            assert_eq!(validate_target(t, changed, 4, 1), Err(Error::ChangedTarget));
        }
        assert!(validate_target(t, t, 5, 1).is_err());
        assert!(validate_target(Target { dpi: 0, ..t }, Target { dpi: 0, ..t }, 4, 1).is_err());
        assert!(validate_target(
            Target { x: i32::MAX, ..t },
            Target { x: i32::MAX, ..t },
            4,
            1
        )
        .is_err());
    }
    #[test]
    fn cancellation_and_deadline_are_explicit() {
        let cancel = AtomicBool::new(true);
        assert_eq!(
            poll(&cancel, Instant::now() + Duration::from_secs(1)),
            Err(Error::Cancelled)
        );
        cancel.store(false, Ordering::Release);
        assert_eq!(poll(&cancel, Instant::now()), Err(Error::Timeout));
    }
}
