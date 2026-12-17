//! Native-only IPC contract for the future *exact* history window. No window
//! is created here. Never serve store originals through a URI/path endpoint.
use crate::{
    capture::Mode,
    history_runtime::{self as rt, Fault, Reply, Request, Runtime},
};
use std::{sync::Arc, time::SystemTime};
use tauri::{AppHandle, Manager, State, WebviewWindow};

// Bound whole command lifetimes, including queued reply buffers/main-thread
// restoration. Separate restore guard survives cancellation inside native closure.
struct Admission {
    active: std::sync::Arc<std::sync::atomic::AtomicUsize>,
    capacity: usize,
}
struct Permit(std::sync::Arc<std::sync::atomic::AtomicUsize>);
impl Admission {
    fn new(capacity: usize) -> Self {
        Self {
            active: Default::default(),
            capacity,
        }
    }
    fn enter(&self) -> Result<Permit, Fault> {
        use std::sync::atomic::Ordering;
        let mut current = self.active.load(Ordering::Acquire);
        loop {
            if current >= self.capacity {
                return Err(Fault::Busy);
            }
            match self.active.compare_exchange_weak(
                current,
                current + 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => break,
                Err(actual) => current = actual,
            }
        }
        Ok(Permit(self.active.clone()))
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::AcqRel);
    }
}
static COMMANDS: std::sync::LazyLock<Admission> = std::sync::LazyLock::new(|| Admission::new(4));
static RESTORE: std::sync::LazyLock<Admission> = std::sync::LazyLock::new(|| Admission::new(1));
pub struct HistoryState(Result<Runtime, Fault>);
#[cfg(test)]
#[path = "history_adapter_tests.rs"]
mod tests;
impl HistoryState {
    fn runtime(&self) -> Result<&Runtime, Fault> {
        self.0.as_ref().map_err(|e| *e)
    }
    fn status(&self) -> rt::Status {
        match &self.0 {
            Ok(r) => r.status(),
            Err(error) => rt::Status {
                initialization_error: Some(*error),
                ..Default::default()
            },
        }
    }
}
// The validated profile guard canonicalizes its trace to a Windows verbatim
// drive path. Store deliberately accepts only ordinary drive-absolute paths;
// drop only that namespace spelling, leaving Store's full attestation intact.
fn private_store_root(root: std::path::PathBuf) -> std::path::PathBuf {
    if let Some(path) = root.to_str().and_then(|path| path.strip_prefix(r"\\?\")) {
        let bytes = path.as_bytes();
        if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
            return std::path::PathBuf::from(path);
        }
    }
    root
}
#[cfg(not(test))]
pub fn initialize(app: &AppHandle, private_root: Option<std::path::PathBuf>) {
    let app_for_root = app.clone();
    let runtime = Runtime::start(
        move || {
            if let Some(root) = private_root {
                return Ok(private_store_root(root));
            }
            // Only ordinary production setup reaches this resolver, on the IO actor.
            let parent = app_for_root
                .path()
                .app_local_data_dir()
                .map_err(|_| Fault::UnsupportedPath)?;
            // Parent creation is not a fallback. Store itself attests every ancestor,
            // creates history-v1 privately and rejects reparse/ACL/unsupported paths.
            std::fs::create_dir_all(&parent).map_err(|e| match e.kind() {
                std::io::ErrorKind::PermissionDenied => Fault::AccessDenied,
                _ => Fault::Io,
            })?;
            Ok(parent.join("history-v1"))
        },
        rt::system_clock,
    );
    app.manage(HistoryState(runtime));
}
#[cfg(test)]
pub fn initialize(app: &AppHandle, _private_root: Option<std::path::PathBuf>) {
    // A product unit test cannot resolve/open a real root even accidentally.
    app.manage(HistoryState(Err(Fault::WorkerStopped)));
}
pub fn capture(app: &AppHandle, id: u64, at: SystemTime, mode: Mode, png: &Arc<Vec<u8>>, thumb: &Arc<Vec<u8>>) {
    let state = app.state::<HistoryState>();
    let mode = match mode {
        Mode::Area => "area",
        Mode::Window => "window",
        Mode::Screen => "screen",
        Mode::Timer => "timer",
        Mode::Scroll => "scroll",
    };
    if let Err(error) = state
        .runtime()
        .and_then(|r| r.capture(id, at, mode, png, thumb))
    {
        // This error is also inspectable via native history_status. Capture lives.
        log::error!("historique non enregistré : {error:?}");
    }
}
async fn receive(ticket: rt::Ticket) -> Result<Reply, Fault> {
    // Admission was already acquired before scheduling; no unbounded IO jobs.
    tauri::async_runtime::spawn_blocking(move || ticket.wait())
        .await
        .map_err(|_| Fault::WorkerStopped)?
}
fn request(
    window: &WebviewWindow,
    state: &HistoryState,
    request: Request,
) -> Result<rt::Ticket, Fault> {
    rt::authorize(window.label())?;
    state.runtime()?.request(request)
}
#[tauri::command]
pub async fn history_list_page(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    cursor: Option<u64>,
) -> Result<rt::Page, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::List { cursor })?).await? {
        Reply::Page(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub async fn history_read(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<rt::ReadView, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::Read(id))?).await? {
        Reply::Read(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub async fn history_delete(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<rt::Deleted, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::Delete(id))?).await? {
        Reply::Deleted(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub async fn history_stats(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
) -> Result<rt::Stats, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    match receive(request(&window, &state, Request::Stats)?).await? {
        Reply::Stats(value) => Ok(value),
        _ => Err(Fault::WorkerStopped),
    }
}
#[tauri::command]
pub fn history_status(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
) -> Result<rt::Status, Fault> {
    rt::authorize(window.label())?;
    Ok(state.status())
}
/// Restore = native read + hand the original to Quick. Shared by Restore and Annotate.
async fn restore_into_quick(
    app: &AppHandle,
    window: &WebviewWindow,
    state: &HistoryState,
    id: String,
) -> Result<u64, Fault> {
    let restore = RESTORE.enter()?;
    let Reply::Restore(entry) = receive(request(window, state, Request::Restore(id))?).await?
    else {
        return Err(Fault::WorkerStopped);
    };
    // Originals move straight into Quick, never into the IPC response, a project,
    // a fabricated .pshot path or a second Store::add. Editor pins stay untouched.
    let (tx, rx) = std::sync::mpsc::channel();
    let target = app.clone();
    app.run_on_main_thread(move || {
        let _restore = restore;
        let _ = tx.send(crate::quick::restore_history(&target, entry));
    })
    .map_err(|_| Fault::WorkerStopped)?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv()
            .map_err(|_| Fault::WorkerStopped)?
            .map_err(|_| Fault::RestoreUnavailable)
    })
    .await
    .map_err(|_| Fault::WorkerStopped)?
}
#[tauri::command]
pub async fn history_restore(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<u64, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    restore_into_quick(&app, &window, &state, id).await
}
/// Annoter depuis l'Historique : la capture passe par l'accès rapide (seul
/// propriétaire des originaux ouverts dans l'éditeur), puis l'éditeur s'ouvre.
#[tauri::command]
pub async fn history_annotate(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<(), Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    let quick_id = restore_into_quick(&app, &window, &state, id).await?;
    crate::quick::quick_annotate(app, quick_id)
        .await
        .map_err(|_| Fault::EditorUnavailable)
}
/// Épingler depuis l'Historique : la capture redevient une carte de l'accès rapide
/// (seul propriétaire autorisé à épingler, cf. pinned::admit), puis elle est épinglée
/// au nom de cette fenêtre. Aucune fonction de quick.rs/pinned.rs n'est modifiée.
#[tauri::command]
pub async fn history_pin(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<(), Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    let quick_id = restore_into_quick(&app, &window, &state, id).await?;
    let quick = app
        .get_webview_window(crate::quick::LABEL)
        .ok_or(Fault::PinUnavailable)?;
    crate::pinned::quick_pin(app, quick, quick_id)
        .await
        .map_err(|e| {
            log::warn!("historique : épingler : {e}");
            Fault::PinUnavailable
        })
}
/// Copier depuis l'Historique : l'original va directement au presse-papiers,
/// sans passer par l'accès rapide ni par l'IPC.
#[tauri::command]
pub async fn history_copy(
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<(), Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    let Reply::Restore(entry) = receive(request(&window, &state, Request::Restore(id))?).await?
    else {
        return Err(Fault::WorkerStopped);
    };
    tauri::async_runtime::spawn_blocking(move || copy_png(&entry.original))
        .await
        .map_err(|_| Fault::WorkerStopped)?
}
fn copy_png(png: &[u8]) -> Result<(), Fault> {
    let image = image::load_from_memory_with_format(png, image::ImageFormat::Png)
        .map_err(|_| Fault::InvalidData)?
        .to_rgba8();
    let (w, h) = image.dimensions();
    arboard::Clipboard::new()
        .and_then(|mut c| {
            c.set_image(arboard::ImageData {
                width: w as usize,
                height: h as usize,
                bytes: image.into_raw().into(),
            })
        })
        .map_err(|_| Fault::ClipboardUnavailable)
}
/// Glisser une carte de l'Historique vers une autre application (fichier PNG
/// temporaire, comme l'accès rapide). Appelé pendant que le bouton est tenu.
/// Renvoie true si la cible a accepté le dépôt.
#[tauri::command]
pub async fn history_drag(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, HistoryState>,
    id: String,
) -> Result<bool, Fault> {
    rt::authorize(window.label())?;
    let _command = COMMANDS.enter()?;
    let drag_guard = app
        .state::<crate::export::ExportState>()
        .enter_drag()
        .map_err(|_| Fault::DragUnavailable)?;
    let Reply::Restore(entry) = receive(request(&window, &state, Request::Restore(id))?).await?
    else {
        return Err(Fault::WorkerStopped);
    };
    let millis = u64::try_from(entry.record.captured_at).map_err(|_| Fault::InvalidData)?;
    let at = std::time::UNIX_EPOCH
        .checked_add(std::time::Duration::from_millis(millis))
        .ok_or(Fault::InvalidData)?;
    let thumb = entry.thumbnail;
    let png = entry.original;
    let path = tauri::async_runtime::spawn_blocking(move || {
        let dir = std::env::temp_dir().join("PromptShot").join("history");
        std::fs::create_dir_all(&dir).map_err(|_| Fault::Io)?;
        let name = crate::editor::output_names::file_name(at, "png").map_err(|_| Fault::Io)?;
        crate::editor::output_names::write_unique(&dir, &name, &png).map_err(|_| Fault::Io)
    })
    .await
    .map_err(|_| Fault::WorkerStopped)??;
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _drag_guard = drag_guard;
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
        // Le bouton a pu être relâché pendant la lecture : jamais de glisser fantôme.
        if unsafe { GetAsyncKeyState(VK_LBUTTON as i32) } >= 0 {
            let _ = std::fs::remove_file(&path);
            let _ = tx.send(Ok(false));
            return;
        }
        let dropped = std::sync::Arc::new(std::sync::Mutex::new(false));
        let end = dropped.clone();
        let result = drag::start_drag(
            &window,
            drag::DragItem::Files(vec![path]),
            drag::Image::Raw(thumb),
            move |res, _| {
                *end.lock().unwrap_or_else(std::sync::PoisonError::into_inner) =
                    matches!(res, drag::DragResult::Dropped);
            },
            drag::Options::default(),
        )
        .map(|_| *dropped.lock().unwrap_or_else(std::sync::PoisonError::into_inner))
        .map_err(|_| Fault::DragUnavailable);
        let _ = tx.send(result);
    })
    .map_err(|_| Fault::WorkerStopped)?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|_| Fault::WorkerStopped)?)
        .await
        .map_err(|_| Fault::WorkerStopped)?
}
