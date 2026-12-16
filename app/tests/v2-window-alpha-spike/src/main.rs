use std::{
    fs,
    io::Write,
    path::PathBuf,
    time::{Duration, Instant},
};
use windows::{
    core::{w, Error, Interface, Result, HSTRING},
    Graphics::{
        Capture::*,
        DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
    },
    Win32::{
        Foundation::*,
        Graphics::{
            Direct3D::*,
            Direct3D11::*,
            Dxgi::{Common::DXGI_FORMAT_B8G8R8A8_UNORM, IDXGIDevice},
            Gdi::*,
        },
        System::{
            LibraryLoader::GetModuleHandleW,
            Threading::*,
            WinRT::{Direct3D11::*, Graphics::Capture::IGraphicsCaptureItemInterop, *},
        },
        UI::{HiDpi::*, WindowsAndMessaging::*},
    },
};
const E_PENDING: windows::core::HRESULT = windows::core::HRESULT(0x8000000Au32 as i32);
const W: i32 = 192;
const H: i32 = 96;
fn trace(s: impl AsRef<str>) {
    println!("{}", s.as_ref());
    let _ = std::io::stdout().flush();
}
fn check<T>(stage: &str, r: Result<T>) -> Result<T> {
    match r {
        Ok(v) => {
            trace(format!("OK {stage}"));
            Ok(v)
        }
        Err(e) => {
            trace(format!(
                "FAILED {stage} HRESULT=0x{:08X} {e}",
                e.code().0 as u32
            ));
            Err(e)
        }
    }
}
fn fail(s: &str) -> Error {
    Error::new(E_FAIL, s)
}
struct Windows {
    handles: Vec<HWND>,
}
impl Drop for Windows {
    fn drop(&mut self) {
        unsafe {
            for h in self.handles.iter().rev() {
                let mut p = 0;
                GetWindowThreadProcessId(*h, Some(&mut p));
                if p == GetCurrentProcessId() {
                    let r = DestroyWindow(*h);
                    trace(format!(
                        "cleanup HWND={} destroy={r:?} is_window={}",
                        h.0 as usize,
                        IsWindow(Some(*h)).as_bool()
                    ));
                }
            }
        }
    }
}
struct Session(GraphicsCaptureSession);
impl Drop for Session {
    fn drop(&mut self) {
        trace(format!("session.Close={:?}", self.0.Close()));
    }
}
struct Pool(Direct3D11CaptureFramePool);
impl Drop for Pool {
    fn drop(&mut self) {
        trace(format!("pool.Close={:?}", self.0.Close()));
    }
}
struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() };
        trace("RoUninitialize balanced after all WinRT objects dropped");
    }
}
struct Dpi(DPI_AWARENESS_CONTEXT);
impl Drop for Dpi {
    fn drop(&mut self) {
        unsafe {
            SetThreadDpiAwarenessContext(self.0);
        };
        trace("thread DPI context restored");
    }
}
unsafe extern "system" fn wndproc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe { DefWindowProcW(h, m, w, l) }
}
unsafe fn make(
    ws: &mut Windows,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    role: &str,
) -> Result<HWND> {
    let name = HSTRING::from(format!(
        "OWNED SYNTH ALPHA {role} PID {}",
        GetCurrentProcessId()
    ));
    let h = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST,
        w!("OwnedAlphaSpike"),
        &name,
        WS_POPUP,
        x,
        y,
        width,
        height,
        None,
        None,
        Some(HINSTANCE(GetModuleHandleW(None)?.0)),
        None,
    )?;
    ws.handles.push(h);
    let mut pid = 0;
    GetWindowThreadProcessId(h, Some(&mut pid));
    if pid != GetCurrentProcessId() {
        return Err(fail("HWND custody mismatch"));
    }
    trace(format!(
        "HWND role={role} handle={} pid={pid} dpi={} origin={x},{y} extent={width}x{height}",
        h.0 as usize,
        GetDpiForWindow(h)
    ));
    Ok(h)
}
// Independent Python oracle does not call this producer.
fn fixture(x: usize) -> [u8; 4] {
    match x / 48 {
        0 => [24, 80, 200, 255],
        1 => [20, 60, 100, 128],
        2 => [50, 25, 10, 64],
        _ => [0, 0, 0, 0],
    }
}
unsafe fn paint(h: HWND, x: i32, y: i32, width: i32, height: i32, kind: u8) -> Result<()> {
    let dc = CreateCompatibleDC(None);
    if dc.is_invalid() {
        return Err(Error::from_win32());
    }
    let mut bmi = BITMAPINFO::default();
    bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bmi.bmiHeader.biWidth = width;
    bmi.bmiHeader.biHeight = -height;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB.0;
    let mut bits = std::ptr::null_mut();
    let bitmap = match CreateDIBSection(Some(dc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) {
        Ok(v) => v,
        Err(e) => {
            let _ = DeleteDC(dc);
            return Err(e);
        }
    };
    let old = SelectObject(dc, HGDIOBJ(bitmap.0));
    let data = std::slice::from_raw_parts_mut(bits as *mut u8, (width * height * 4) as usize);
    for yy in 0..height as usize {
        for xx in 0..width as usize {
            let c = match kind {
                0 => [60, 90, 30, 255],
                1 => fixture(xx),
                3 => {
                    if xx < 4 && yy < 4 {
                        [40, 100, 160, 255]
                    } else {
                        fixture(xx)
                    }
                }
                _ => [220, 10, 230, 255],
            };
            data[(yy * width as usize + xx) * 4..][..4].copy_from_slice(&c);
        }
    }
    let blend = BLENDFUNCTION {
        BlendOp: AC_SRC_OVER as u8,
        BlendFlags: 0,
        SourceConstantAlpha: 255,
        AlphaFormat: AC_SRC_ALPHA as u8,
    };
    let r = UpdateLayeredWindow(
        h,
        None,
        Some(&POINT { x, y }),
        Some(&SIZE {
            cx: width,
            cy: height,
        }),
        Some(dc),
        Some(&POINT { x: 0, y: 0 }),
        COLORREF(0),
        Some(&blend),
        ULW_ALPHA,
    );
    SelectObject(dc, old);
    let bd = DeleteObject(HGDIOBJ(bitmap.0)).as_bool();
    let dd = DeleteDC(dc).as_bool();
    trace(format!("DIB cleanup bitmap={bd} dc={dd}"));
    r?;
    let _ = ShowWindow(h, SW_SHOWNOACTIVATE);
    SetWindowPos(h, None, x, y, width, height, SWP_NOACTIVATE | SWP_NOZORDER)?;
    Ok(())
}
unsafe fn pump() {
    let mut m = MSG::default();
    while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
        let _ = TranslateMessage(&m);
        DispatchMessageW(&m);
    }
}
unsafe fn capture(
    pool: &Pool,
    device: &ID3D11Device,
    ctx: &ID3D11DeviceContext,
    out: &PathBuf,
    label: &str,
) -> Result<()> {
    let deadline = Instant::now() + Duration::from_secs(6);
    loop {
        let last;
        pump();
        match pool.0.TryGetNextFrame() {
            Ok(frame) => {
                let r = (|| -> Result<()> {
                    let s = frame.ContentSize()?;
                    if s.Width != W || s.Height != H {
                        return Err(fail("unexpected capture extent; no pixels persisted"));
                    }
                    let access: IDirect3DDxgiInterfaceAccess = frame.Surface()?.cast()?;
                    let texture: ID3D11Texture2D = access.GetInterface()?;
                    let mut desc = D3D11_TEXTURE2D_DESC::default();
                    texture.GetDesc(&mut desc);
                    trace(format!(
                        "frame {label} content={}x{} texture={}x{} format={} timestamp={}",
                        s.Width,
                        s.Height,
                        desc.Width,
                        desc.Height,
                        desc.Format.0,
                        frame.SystemRelativeTime()?.Duration
                    ));
                    if desc.Width != W as u32
                        || desc.Height != H as u32
                        || desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM
                    {
                        return Err(fail("unexpected texture shape/format; no persistence"));
                    }
                    desc.Usage = D3D11_USAGE_STAGING;
                    desc.BindFlags = 0;
                    desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
                    desc.MiscFlags = 0;
                    let mut staging = None;
                    device.CreateTexture2D(&desc, None, Some(&mut staging))?;
                    let staging = staging.unwrap();
                    ctx.CopyResource(&staging, &texture);
                    let mut map = D3D11_MAPPED_SUBRESOURCE::default();
                    let until = Instant::now() + Duration::from_secs(2);
                    loop {
                        match ctx.Map(
                            &staging,
                            0,
                            D3D11_MAP_READ,
                            D3D11_MAP_FLAG_DO_NOT_WAIT.0 as u32,
                            Some(&mut map),
                        ) {
                            Ok(()) => break,
                            Err(e) => {
                                if e.code().0 as u32 != 0x887A000A || Instant::now() >= until {
                                    return Err(e);
                                }
                                pump();
                                std::thread::sleep(Duration::from_millis(10));
                            }
                        }
                    }
                    let pitch = map.RowPitch as usize;
                    trace(format!(
                        "mapped {label} RowPitch={pitch} DepthPitch={}",
                        map.DepthPitch
                    ));
                    if pitch < W as usize * 4 || pitch > 65536 {
                        ctx.Unmap(&staging, 0);
                        return Err(fail("invalid mapped row pitch"));
                    }
                    let raw =
                        std::slice::from_raw_parts(map.pData as *const u8, pitch * H as usize);
                    // Copy only content pixels: no GPU padding persisted.
                    let mut packed = Vec::with_capacity((W * H * 4) as usize);
                    for row in raw.chunks_exact(pitch) {
                        packed.extend_from_slice(&row[..W as usize * 4]);
                    }
                    let rgba = v2_window_alpha_spike::unpack(raw, W as usize, H as usize, pitch)
                        .map_err(fail)?;
                    ctx.Unmap(&staging, 0);
                    fs::write(out.join(format!("{label}.bgra")), packed)
                        .map_err(|_| fail("write raw"))?;
                    fs::write(out.join(format!("{label}.sanitized.rgba")), rgba)
                        .map_err(|_| fail("write rgba"))?;
                    Ok(())
                })();
                let closed = frame.Close();
                trace(format!("frame.Close {label}={closed:?}"));
                r?;
                closed?;
                return Ok(());
            }
            Err(e) => {
                last = e.code();
                if last != windows::core::HRESULT(0) && last != E_POINTER && last != E_PENDING {
                    return check("TryGetNextFrame", Err(e));
                }
            }
        }
        if Instant::now() >= deadline {
            return Err(Error::new(
                E_ABORT,
                "frame timeout 6s (including S_OK/null no-frame)",
            ));
        }
        std::thread::sleep(Duration::from_millis(15));
    }
}
unsafe fn run(out: PathBuf, x: i32, y: i32) -> Result<()> {
    check("RoInitialize MTA", RoInitialize(RO_INIT_MULTITHREADED))?;
    let _apt = Apartment;
    let prior = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if prior.is_invalid() {
        return Err(Error::from_win32());
    }
    let _dpi = Dpi(prior);
    trace(format!(
        "pid={} tid={}",
        GetCurrentProcessId(),
        GetCurrentThreadId()
    ));
    if !check(
        "GraphicsCaptureSession.IsSupported",
        GraphicsCaptureSession::IsSupported(),
    )? {
        return Err(fail("WGC unsupported"));
    }
    let wc = WNDCLASSW {
        lpfnWndProc: Some(wndproc),
        hInstance: HINSTANCE(GetModuleHandleW(None)?.0),
        lpszClassName: w!("OwnedAlphaSpike"),
        ..Default::default()
    };
    if RegisterClassW(&wc) == 0 {
        return Err(Error::from_win32());
    }
    let mut ws = Windows {
        handles: Vec::new(),
    };
    let back = make(&mut ws, x - 24, y - 24, W + 48, H + 48, "opaque-backdrop")?;
    check(
        "paint backdrop",
        paint(back, x - 24, y - 24, W + 48, H + 48, 0),
    )?;
    let target = make(&mut ws, x, y, W, H, "layered-target")?;
    check(
        "paint target premultiplied BGRA",
        paint(target, x, y, W, H, 1),
    )?;
    let mut dev = None;
    let mut ctx = None;
    check(
        "D3D11CreateDevice hardware BGRA",
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut dev),
            None,
            Some(&mut ctx),
        ),
    )?;
    let dev = dev.unwrap();
    let ctx = ctx.unwrap();
    let dxgi: IDXGIDevice = dev.cast()?;
    let winrt: IDirect3DDevice = check(
        "CreateDirect3D11DeviceFromDXGIDevice",
        CreateDirect3D11DeviceFromDXGIDevice(&dxgi),
    )?
    .cast()?;
    let interop: IGraphicsCaptureItemInterop = check(
        "GraphicsCaptureItem factory interop",
        windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>(),
    )?;
    let mut owner = 0;
    GetWindowThreadProcessId(target, Some(&mut owner));
    if owner != GetCurrentProcessId() || !IsWindow(Some(target)).as_bool() {
        return Err(fail("target custody refused"));
    }
    let item: GraphicsCaptureItem = check(
        "CreateForWindow exact owned HWND",
        interop.CreateForWindow(target),
    )?;
    let size = item.Size()?;
    trace(format!(
        "item extent={}x{} HWND={}",
        size.Width, size.Height, target.0 as usize
    ));
    if size.Width != W || size.Height != H {
        return Err(fail("item extent mismatch"));
    }
    let pool = Pool(check(
        "CreateFreeThreaded buffers=2 BGRA8",
        Direct3D11CaptureFramePool::CreateFreeThreaded(
            &winrt,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            size,
        ),
    )?);
    let session = Session(check(
        "CreateCaptureSession",
        pool.0.CreateCaptureSession(&item),
    )?);
    check(
        "disable cursor capture",
        session.0.SetIsCursorCaptureEnabled(false),
    )?;
    // Keep platform capture border and permission policy; never request borderless or bypass access.
    check("StartCapture", session.0.StartCapture())?;
    check(
        "baseline acquisition",
        capture(&pool, &dev, &ctx, &out, "baseline"),
    )?;
    let occ = make(&mut ws, x, y, W, H, "opaque-occluder")?;
    check("paint occluder", paint(occ, x, y, W, H, 2))?;
    let settle = Instant::now() + Duration::from_millis(450);
    while Instant::now() < settle {
        pump();
        if let Ok(f) = pool.0.TryGetNextFrame() {
            let _ = f.Close();
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    // Force an owned target repaint after occlusion; next content is current rather than a queued baseline.
    check(
        "repaint occluded target nonce",
        paint(target, x, y, W, H, 3),
    )?;
    SetWindowPos(occ, Some(HWND_TOPMOST), x, y, W, H, SWP_NOACTIVATE)?;
    pump();
    let hit = WindowFromPoint(POINT {
        x: x + 24,
        y: y + 48,
    });
    trace(format!(
        "occlusion hit={} expected={} visible={}",
        hit.0 as usize,
        occ.0 as usize,
        IsWindowVisible(occ).as_bool()
    ));
    if hit != occ {
        return Err(fail("occluder not on top"));
    }
    check(
        "occluded acquisition",
        capture(&pool, &dev, &ctx, &out, "occluded"),
    )?;
    trace("native acquisitions complete; independent oracle decides PASS/FAILED");
    Ok(())
}
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() != 4 {
        eprintln!("usage: EXE private-output x y");
        std::process::exit(2);
    }
    let out = PathBuf::from(&a[1]);
    let x = a[2].parse().unwrap();
    let y = a[3].parse().unwrap();
    let r = unsafe { run(out, x, y) };
    match r {
        Ok(()) => trace("NATIVE_EXIT=0"),
        Err(e) => {
            trace(format!(
                "NATIVE_FAILED HRESULT=0x{:08X} {e}",
                e.code().0 as u32
            ));
            std::process::exit(1);
        }
    }
}
