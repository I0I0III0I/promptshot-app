//! Automatic acquisition orchestration, private child of capture.rs.
//! Sync command entrypoints run on the recorded GUI thread. The GUI only validates the
//! generation and hands the core to one worker: acquisition GDI, registration and encoding
//! all run on that worker, so ~60 acquisitions/s never load the GUI thread.
use super::{
    scroll_auto::Auto, scroll_clock::Clock, scroll_codec, scroll_gdi, scroll_session, CaptureState,
    Mode, Rect, ScrollAxis,
};
use crate::{
    flow,
    screen::{self, Monitor},
};
use serde_json::json;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

/// Hauteur (px CSS) de la barre compacte : boutons + jusqu'à trois lignes de message (C5).
pub(crate) const COMPACT_HUD_H: f64 = 72.0;

static WORKER: AtomicBool = AtomicBool::new(false);
static THREAD: std::sync::Mutex<Option<std::thread::JoinHandle<()>>> = std::sync::Mutex::new(None);
// Posted GUI callbacks run only after spawn returned on this same GUI thread.
// Joining here observes the worker's real exit before releasing its permit;
// workers never await GUI execution (run_on_main_thread is dispatch-only).
fn join_worker() {
    let handle = THREAD.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
    if let Some(handle) = handle {
        let _ = handle.join();
    }
}
pub(super) fn worker_busy() -> bool {
    WORKER.load(Ordering::SeqCst)
        || THREAD
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .is_some_and(|h| !h.is_finished())
}
pub(super) struct Live {
    id: String,
    owner: String,
    rect: Rect,
    monitor: Monitor,
    started: Instant,
    active: bool,
    core: Option<Auto>,
    clock: Arc<Clock>,
    stop_at: Option<u64>,
    busy: bool,
    failed: bool,
    error: Option<String>,
    cancelled: Arc<AtomicBool>,
    /// C5 : dernier état visuel publié (taille cumulée, aperçu), rejoué par `step`.
    view: Option<serde_json::Value>,
    preview_at: u64,
    /// Dernier statut émis : à ~60 vues/s, on n'émet que les changements (et les aperçus).
    emitted: &'static str,
}
/// C5 : aperçu latéral, largeur et hauteur maximales (pixels de l'aperçu).
const PREVIEW_W: usize = 176;
const PREVIEW_H: usize = 1200;
/// Un aperçu au plus toutes les 300 ms : l'encodage reste négligeable devant l'acquisition.
const PREVIEW_MS: u64 = 300;
/// Pas du minuteur : l'échéance réelle vient d'`Auto` (16 ms en mouvement, 33 ms au repos).
const POLL_MS: u64 = 2;
fn preview_json(core: &Auto) -> Option<serde_json::Value> {
    use base64::Engine;
    let (w, h) = core.extent()?;
    let mut view = json!({ "extent": [w, h] });
    if let Some(r) = core.preview(PREVIEW_W, PREVIEW_H) {
        let (pw, ph) = (r.width, r.height);
        if let Ok((_, png)) = scroll_codec::encode(r) {
            view["preview"] = json!({
                "src": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)),
                "w": pw, "h": ph,
            });
        }
    }
    Some(view)
}
fn is_current(s: &Live, id: &str, owner: &str) -> bool {
    s.id == id && s.owner == owner
}
fn gui(st: &CaptureState) -> Result<std::thread::ThreadId, String> {
    let expected = st
        .gui_thread
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .ok_or("Thread GUI non initialisé")?;
    if std::thread::current().id() != expected {
        return Err("Commande hors thread GUI refusée".into());
    }
    Ok(expected)
}
fn region(r: Rect) -> [i32; 4] {
    [r.x, r.y, r.w, r.h]
}
fn bounds(m: &Monitor) -> [i32; 4] {
    [m.x, m.y, m.w, m.h]
}
fn progress(app: &AppHandle, s: &Live, status: &str, error: Option<String>) {
    let mut payload = json!({"sessionId":s.id,"status":status,"error":error});
    if let Some(view) = &s.view {
        payload["view"] = view.clone();
    }
    // Événement fréquent : niveau debug pour ne pas saturer le journal.
    if let Err(e) = app.emit_to(&s.owner, "scroll-progress", payload) {
        log::debug!("événement « scroll-progress » : {e}");
    }
}
pub(super) fn start(
    app: &AppHandle,
    window: &WebviewWindow,
    id: String,
    index: usize,
    rect: Rect,
    axis: ScrollAxis,
) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    gui(&st)?;
    if worker_busy() || st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() || st.transparent.lock().unwrap_or_else(std::sync::PoisonError::into_inner).busy()
    {
        return Err("Capture défilante occupée".into());
    }
    let monitor = {
        let guard = st.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard.as_ref().ok_or("Sélection périmée")?;
        if !s.all_in_one
            || id != s.ocr_generation.to_string()
            || window.label() != super::label(index)
        {
            return Err("Sélection périmée ou overlay étranger".into());
        }
        s.frames.get(index).ok_or("Écran absent")?.mon.clone()
    };
    if screen::monitors().get(index) != Some(&monitor) {
        return Err("Écran modifié : relancez la sélection".into());
    }
    scroll_session::validate_region(bounds(&monitor), region(rect))?;
    // C5 : panneau latéral (aperçu qui grandit) quand la place existe, sinon barre compacte.
    // Le HUD reste toujours hors de la zone : la capture GDI ne doit jamais le voir.
    let px = |v: f64| (v * monitor.scale).ceil() as i32;
    let panel_h = px(560.0).min(monitor.h - px(48.0));
    let hud = match scroll_session::hud_panel(bounds(&monitor), region(rect), px(216.0), panel_h, px(16.0)) {
        Some(panel) if panel_h >= px(260.0) => panel,
        // Barre compacte : trois lignes de message tiennent sous les boutons (aucune consigne coupée).
        _ => scroll_session::hud_region(bounds(&monitor), region(rect), px(440.0), px(COMPACT_HUD_H))?,
    };
    // Arrange before consumption: failure remains a recoverable frozen selection.
    let layout = window
        .set_size(tauri::PhysicalSize::new(hud[2] as u32, hud[3] as u32))
        .and_then(|_| window.set_position(tauri::PhysicalPosition::new(hud[0], hud[1])));
    if let Err(e) = layout {
        if let Ok(h) = window.hwnd() {
            screen::place(h.0 as _, &monitor, true);
        }
        log::warn!("défilante : placement des commandes : {e}");
        return Err("Les commandes de la capture défilante n’ont pas pu s’afficher. Recommencez.".into());
    }
    super::end_session(app); // frozen pixels discarded; never fed into the stitcher
    *st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Live {
        id: id.clone(),
        owner: window.label().into(),
        rect,
        monitor,
        started: Instant::now(),
        active: false,
        core: Some(Auto::new(
            axis.stitch_axis(),
            rect.w as usize,
            rect.h as usize,
            0,
        )),
        clock: Arc::new(Clock::new()),
        stop_at: None,
        busy: false,
        failed: false,
        error: None,
        cancelled: Arc::new(AtomicBool::new(false)),
        view: None,
        preview_at: 0,
        emitted: "",
    });
    if let Err(e) = app.emit(
        "scroll-started",
        json!({"sessionId":id,"initiator":window.label(),"axis":axis}),
    ) {
        st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
        log::warn!("défilante : transition : {e}");
        return Err("La capture défilante n’a pas pu démarrer. Recommencez.".into());
    }
    // Restore only this compact HUD. Siblings and frozen desktop stay hidden.
    if let Err(e) = window.show() {
        // Selection is already consumed. Retire only this generation/caller;
        // a reentrant newer session must never be cancelled by this failure.
        crate::logging::check("défilante : annulation après échec d'affichage", cancel(app, window, id));
        return Err(e.to_string());
    }
    // Selection prepares the HUD. No live pixels before Commencer.
    Ok(())
}
pub(super) fn begin(app: &AppHandle, window: &WebviewWindow, id: String) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    gui(&st)?;
    {
        let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard.as_mut().filter(|s| is_current(s, &id, window.label()))
            .ok_or("Session défilante périmée")?;
        if s.failed || s.cancelled.load(Ordering::SeqCst) {
            return Err("Session refusée : annulez puis recommencez".into());
        }
        if s.active {
            return Ok(()); // Repeated clicks must not create another timer.
        }
        s.started = Instant::now();
        s.active = true;
        progress(app, s, "first", None);
    }
    // Wheel input goes to the target, not a fullscreen selection overlay.
    // No synthetic scroll, focus stealing, or guessed target offset.
    arm_timer(app, window, id)
}
fn elapsed(s: &Live) -> u64 {
    s.started.elapsed().as_millis() as u64
}
fn fail(app: &AppHandle, s: &mut Live, error: String) {
    s.failed = true;
    s.clock.cancelled.store(true, Ordering::SeqCst);
    s.core = None;
    s.error = Some(error.clone());
    progress(app, s, "error", Some(error));
}
fn arm_timer(app: &AppHandle, window: &WebviewWindow, id: String) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    let (clock, started) = {
        let guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard
            .as_ref()
            .filter(|s| is_current(s, &id, window.label()))
            .ok_or("Session périmée")?;
        (s.clock.clone(), s.started)
    };
    let a = app.clone();
    let owner = window.label().to_string();
    let spawn = std::thread::Builder::new()
        .name("scroll-timer".into())
        .spawn(move || {
            loop {
                std::thread::sleep(std::time::Duration::from_millis(POLL_MS));
                if clock.cancelled.load(Ordering::SeqCst) {
                    break;
                }
                let now = started.elapsed().as_millis() as u64;
                // Watchdog runs independently of GUI/worker progress. Expiration is
                // sticky, so even an already encoded late reply cannot publish.
                let valid = clock.valid(now);
                // Pas de post GUI avant l'échéance publiée par le worker (aucun réveil inutile).
                if valid && !clock.due_hint(now) {
                    continue;
                }
                if valid && !clock.admit(now) {
                    continue;
                }
                if !valid && !clock.admit_terminal() {
                    continue;
                }
                let b = a.clone();
                let id = id.clone();
                let owner = owner.clone();
                let c = clock.clone();
                if a.run_on_main_thread(move || {
                    tick(&b, &id, &owner, c);
                })
                .is_err()
                {
                    clock.cancelled.store(true, Ordering::SeqCst);
                    clock.release();
                    break;
                }
                if !valid {
                    break;
                }
            }
        });
    if let Err(e) = spawn {
        let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(s) = guard.as_mut() {
            log::warn!("défilante : minuteur : {e}");
            fail(app, s, "La capture défilante n’a pas pu démarrer. Annulez puis recommencez.".into());
        }
        return Err(e.to_string());
    }
    Ok(())
}
// Legacy wire name is retained for a read-only status replay. No acquisition.
pub(super) fn step(app: &AppHandle, window: &WebviewWindow, id: String) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    gui(&st)?;
    let guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let s = guard
        .as_ref()
        .filter(|s| is_current(s, &id, window.label()))
        .ok_or("Session défilante périmée")?;
    let status = if !s.active {
        "prepared"
    } else if s.failed || !s.clock.valid(elapsed(s)) {
        "error"
    } else if let Some(core) = s.core.as_ref() {
        status_of(s, core)
    } else if s.stop_at.is_some() {
        "finishing"
    } else {
        "first"
    };
    progress(
        app,
        s,
        status,
        s.error.clone().or_else(|| {
            if status == "error" {
                Some("Session abandonnée ou expirée : aucun résultat publié.".into())
            } else {
                None
            }
        }),
    );
    Ok(())
}
fn process_sample(
    core: &mut Auto,
    at: u64,
    rgb: Vec<u8>,
    stop_at: Option<u64>,
) -> Result<(), String> {
    if let Some(t) = stop_at {
        core.request_stop(t)?;
    }
    // Raccord perdu : plus d'abandon immédiat. Rien n'est engagé, le statut « lost » invite à
    // remonter un peu ; `Auto` refuse lui-même au-delà de son délai, ou si l'on termine ainsi.
    core.sample(at, rgb)
}
fn status_of(s: &Live, core: &Auto) -> &'static str {
    if core.full() {
        "full"
    } else if s.stop_at.is_some() {
        "finishing"
    } else if core.quarantined_now() {
        "lost"
    } else if core.moves > 0 {
        "moved"
    } else {
        "first"
    }
}
fn tick(app: &AppHandle, id: &str, owner: &str, clock: Arc<Clock>) {
    let st = app.state::<CaptureState>();
    if gui(&st).is_err() {
        clock.cancelled.store(true, Ordering::SeqCst);
        clock.release();
        return;
    }
    let (rect, started, mut core, cancel, stop_at, preview_after) = {
        let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let Some(s) = guard.as_mut().filter(|s| is_current(s, id, owner)) else {
            clock.release();
            return;
        };
        if !s.active || s.failed || s.cancelled.load(Ordering::SeqCst) {
            clock.release();
            return;
        }
        if !clock.valid(elapsed(s)) || screen::monitors().get(s.monitor.index) != Some(&s.monitor) {
            fail(
                app,
                s,
                "Session expirée ou écran modifié : aucun résultat publié.".into(),
            );
            clock.release();
            return;
        }
        // Timer posts are periodic; acquisition completion timestamps are not.
        // Skip early posts without grabbing, taking WORKER, or losing Stop intent.
        if s.busy || !s.core.as_ref().is_some_and(|c| c.due(elapsed(s))) {
            clock.release();
            return;
        }
        if WORKER
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            clock.release();
            return;
        }
        s.busy = true;
        (
            region(s.rect),
            s.started,
            s.core.take().unwrap(),
            s.cancelled.clone(),
            s.stop_at,
            if s.view.is_some() { s.preview_at.saturating_add(PREVIEW_MS) } else { 0 },
        )
    };
    let a = app.clone();
    let id = id.to_string();
    let owner = owner.to_string();
    let c = clock.clone();
    let queue_clock = clock.clone();
    let spawn = std::thread::Builder::new()
        .name("scroll-register".into())
        .spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                if cancel.load(Ordering::SeqCst) {
                    return Err("Annulé".to_string());
                }
                // Acquisition GDI sur ce worker (handles locaux au thread), horodatée après la copie.
                let rgb = scroll_gdi::grab(rect)?;
                let at = started.elapsed().as_millis() as u64;
                process_sample(&mut core, at, rgb, stop_at)?;
                if cancel.load(Ordering::SeqCst) {
                    return Err("Annulé".to_string());
                }
                // C5 : aperçu encodé ici (thread de travail), jamais sur le thread GUI.
                let view = if at >= preview_after { preview_json(&core) } else { None };
                Ok::<_, String>((core, view, at))
            }))
            .unwrap_or_else(|_| Err("Assemblage interrompu : aucun résultat publié".into()));
            let b = a.clone();
            if a.run_on_main_thread(move || {
                join_worker();
                let st = b.state::<CaptureState>();
                let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                let mut publish = false;
                if let Some(s) = guard.as_mut().filter(|s| is_current(s, &id, &owner)) {
                    s.busy = false;
                    if !s.cancelled.load(Ordering::SeqCst) && !s.failed {
                        if !c.valid(elapsed(s)) {
                            fail(&b, s, "Délai dépassé : aucun résultat publié.".into());
                        } else {
                            match result {
                                Ok((mut core, view, at)) => {
                                    let fresh = view.is_some();
                                    if let Some(view) = view {
                                        s.view = Some(view);
                                        s.preview_at = at;
                                    }
                                    // Stop admitted during an in-flight pre-stop sample:
                                    // invalidate that tail and require the next fresh grab.
                                    if stop_at.is_none() {
                                        if let Some(t) = s.stop_at {
                                            let _ = core.request_stop(t.max(at.saturating_add(1)));
                                        }
                                    }
                                    // Taille maximale atteinte : arrêt implicite. Sans lui, la
                                    // publication serait refusée (« Queue expirée ») faute de
                                    // queue arrêtée, d'où « La capture a expiré ».
                                    if core.full() && s.stop_at.is_none() {
                                        let now = elapsed(s);
                                        s.stop_at = Some(now);
                                        s.clock.stop(now);
                                    }
                                    publish = core.ready();
                                    let status = status_of(s, &core);
                                    c.set_next(core.next_due());
                                    s.core = Some(core);
                                    if fresh || status != s.emitted {
                                        s.emitted = status;
                                        progress(&b, s, status, None);
                                    }
                                }
                                Err(e) => fail(&b, s, e),
                            }
                        }
                    }
                }
                drop(guard);
                WORKER.store(false, Ordering::SeqCst);
                c.release();
                if publish {
                    if let Some(w) = b.get_webview_window(&owner) {
                        crate::logging::check("défilante : publication", publish_ready(&b, &w, id));
                    }
                }
            })
            .is_err()
            {
                queue_clock.cancelled.store(true, Ordering::SeqCst);
                queue_clock.release();
                WORKER.store(false, Ordering::SeqCst);
            }
        });
    if let Ok(handle) = spawn {
        *THREAD.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(handle);
    } else if let Err(e) = spawn {
        WORKER.store(false, Ordering::SeqCst);
        clock.release();
        if let Some(s) = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
            log::error!("défilante : assemblage : {e}");
            fail(app, s, "La capture défilante n’a pas pu démarrer. Annulez puis recommencez.".into());
        }
    }
}
pub(super) fn stop(app: &AppHandle, window: &WebviewWindow, id: String) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    gui(&st)?;
    let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let s = guard
        .as_mut()
        .filter(|s| is_current(s, &id, window.label()))
        .ok_or("Session défilante périmée")?;
    if !s.active || s.failed || !s.clock.valid(elapsed(s)) {
        return Err("Session refusée ou expirée".into());
    }
    let now = elapsed(s);
    s.stop_at.get_or_insert(now);
    s.clock.stop(now);
    // This call never encodes cached pixels. Tick must acquire a fresh tail.
    progress(app, s, "finishing", None);
    Ok(())
}
fn publish_ready(app: &AppHandle, window: &WebviewWindow, id: String) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    gui(&st)?;
    let (core, cancel, origin) = {
        let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let s = guard
            .as_mut()
            .filter(|s| is_current(s, &id, window.label()))
            .ok_or("Session défilante périmée")?;
        if s.busy || s.failed || !s.clock.valid(elapsed(s)) {
            return Err("Session occupée ou refusée".into());
        }
        if s.started.elapsed().as_secs() >= 300 {
            s.failed = true;
            progress(
                app,
                s,
                "error",
                Some("Session expirée : aucune publication. Annulez cette session.".into()),
            );
            return Ok(());
        }
        if WORKER
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("Assemblage déjà en cours : patientez un instant.".into());
        }
        if !s.core.as_ref().is_some_and(|core| core.ready()) {
            WORKER.store(false, Ordering::SeqCst);
            return Err("Aucune queue stable disponible".into());
        }
        // Atomic with the timer watchdog; never renew an expired tail lease.
        if !s.clock.begin_encode(elapsed(s)) {
            WORKER.store(false, Ordering::SeqCst);
            fail(app, s, "Queue expirée : aucun résultat publié.".into());
            return Err("Queue expirée".into());
        }
        let Some(core) = s.core.take() else {
            WORKER.store(false, Ordering::SeqCst);
            return Err("Aucune queue stable disponible".into());
        };
        s.busy = true;
        (core, s.cancelled.clone(), s.rect)
    };
    let a = app.clone();
    let owner = window.label().to_string();
    let spawn = std::thread::Builder::new()
        .name("scroll-encode".into())
        .spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                if cancel.load(Ordering::SeqCst) {
                    return Err("Annulé".into());
                }
                let raster = core.finish()?;
                let rect = Rect {
                    x: origin.x,
                    y: origin.y,
                    w: raster.width as i32,
                    h: raster.height as i32,
                };
                let (png, thumb) = scroll_codec::encode_delivery(raster)?;
                Ok::<_, String>((rect, png, thumb))
            }))
            .unwrap_or_else(|_| Err("Encodage interrompu : aucune publication".into()));
            let b = a.clone();
            let queued = a.run_on_main_thread(move || {
                join_worker();
                let st = b.state::<CaptureState>();
                let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                let Some(s) = guard.as_mut().filter(|s| is_current(s, &id, &owner)) else {
                    WORKER.store(false, Ordering::SeqCst);
                    return;
                };
                if s.cancelled.load(Ordering::SeqCst) || !s.clock.valid(elapsed(s)) {
                    s.busy = false;
                    fail(&b, s, "Publication périmée : aucun résultat publié.".into());
                    WORKER.store(false, Ordering::SeqCst);
                    return;
                }
                s.busy = false;
                match result {
                    Err(error) => {
                        fail(&b, s, error);
                        WORKER.store(false, Ordering::SeqCst);
                    }
                    Ok((rect, png, thumb)) => {
                        // GUI linearization point: cancellation before here removes
                        // this exact slot. There is exactly one final Quick insertion.
                        let session = guard.take().unwrap();
                        session.clock.cancelled.store(true, Ordering::SeqCst);
                        drop(guard);
                        if let Some(w) = b.get_webview_window(&session.owner) {
                            hide_hud(&w);
                        }
                        crate::capture::shutter(&b);
                        flow(&b, json!({"type":"CONFIRM"}));
                        crate::quick::push_encoded_with_presentation(
                            &b,
                            Mode::Scroll,
                            rect,
                            png,
                            thumb,
                            None,
                        );
                        WORKER.store(false, Ordering::SeqCst);
                        crate::logging::check("événement « scroll-ended »", b.emit("scroll-ended", json!({"sessionId":id})));
                        crate::logging::check("événement « capture-done »", b.emit("capture-done", json!({"mode":"scroll","rect":rect})));
                    }
                }
            });
            if queued.is_err() {
                WORKER.store(false, Ordering::SeqCst);
            }
        });
    if let Ok(handle) = spawn {
        *THREAD.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(handle);
    } else if let Err(e) = spawn {
        WORKER.store(false, Ordering::SeqCst);
        let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(s) = guard.as_mut() {
            s.busy = false;
            log::error!("défilante : assemblage : {e}");
            fail(app, s, "La capture défilante n’a pas pu démarrer. Annulez puis recommencez.".into());
        }
    }
    Ok(())
}
// Called only after retiring the matching generation/caller on the GUI thread.
// Raw Win32 hide alone leaves Tao's cached VISIBLE bit set after the first
// scroll show; the next show then has an empty flag diff and never shows HWND.
fn hide_hud(window: &WebviewWindow) {
    let _ = window.hide(); // keep the framework's visibility state in sync
    if let Ok(h) = window.hwnd() {
        screen::hide(h.0 as _); // retain immediate native hiding/failure fallback
    }
}

pub(super) fn cancel(app: &AppHandle, window: &WebviewWindow, id: String) -> Result<(), String> {
    let st = app.state::<CaptureState>();
    gui(&st)?;
    let mut guard = st.scroll.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if !guard
        .as_ref()
        .is_some_and(|s| is_current(s, &id, window.label()))
    {
        return Err("Session défilante périmée".into());
    }
    let s = guard.take().unwrap();
    s.cancelled.store(true, Ordering::SeqCst);
    s.clock.cancelled.store(true, Ordering::SeqCst);
    drop(guard);
    hide_hud(window);
    flow(app, json!({"type":"CANCEL"}));
    crate::logging::check("événement « scroll-ended »", app.emit("scroll-ended", json!({"sessionId":id})));
    Ok(())
}
