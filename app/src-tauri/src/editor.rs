//! Fenêtre de l'éditeur (étape 6).
//!
//! L'éditeur tourne dans un processus WebView distinct, avec processus GPU séparé : c'est ce qui rend l'édition
//! fluide sur une image 4K (avec le GPU intégré au processus, comme pour les overlays, on tombe à 30 images/s).
//! Créer ce processus coûte ~350 ms ; une fenêtre d'éditeur cachée est donc préparée dès qu'une capture arrive
//! dans la pile d'accès rapide, et détruite quand la pile se vide sans éditeur ouvert : la mémoire au repos
//! n'est pas concernée.
use crate::screen;
use serde_json::json;
use std::{collections::HashMap, sync::Mutex, time::Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
#[path = "output_names.rs"]
pub(crate) mod output_names;
#[path = "editor_phase.rs"]
pub(crate) mod phase;
#[path = "editor_pool.rs"]
mod pool_protocol;

struct OpenRequest {
    id: u64,
    snapshot: std::sync::Arc<crate::quick::EditorSnapshot>,
    trace: phase::Trace,
    request_started: Instant,
    snapshot_ms: f64,
    reply: std::sync::mpsc::Sender<Result<(), String>>,
}

struct Opening {
    trace: phase::Trace,
    started: Instant,
    request_started: Instant,
    snapshot_ms: f64,
    capture_id: u64,
    pooled: bool,
}

#[derive(Default)]
pub struct EditorState {
    /// Heure de la demande d'ouverture, par fenêtre : mesure « Annoter -> éditeur prêt ».
    opening: Mutex<HashMap<String, Opening>>,
    /// Fenêtre préparée, cachée, pas encore attribuée à une capture.
    pool: pool_protocol::Pool<OpenRequest>,
    /// Capture -> fenêtre d'éditeur.
    by_id: Mutex<HashMap<u64, String>>,
    seq: Mutex<u64>,
}

const EDITOR_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

fn assignment_payload(label:&str,id:u64,diagnostic:bool)->serde_json::Value {
    if diagnostic { json!({"id":id,"opening_trace_id":format!("{label}:{id}")}) } else { json!(id) }
}
fn correlated_trace<'a>(value:Option<&'a serde_json::Value>,label:&str,id:u64)->Option<&'a serde_json::Value> {
    value.filter(|v| v["correlation_id"].as_str()==Some(format!("{label}:{id}").as_str()) && v["capture_id"].as_u64()==Some(id))
}

/// Conservative quit policy: never bypass the per-editor save/cancel guard.
pub fn request_quit(app:&AppHandle){
    let pool=app.state::<EditorState>().pool.ready();
    let open=app.webview_windows().keys().any(|l|l.starts_with("editor-")&&Some(l)!=pool.as_ref());
    if !open{app.exit(0);return;}
    // S10 : dialogue natif homogène (titre PromptShot, boutons nommés), modal à un éditeur ouvert.
    let parent=app.webview_windows().into_iter()
        .filter(|(l,w)|l.starts_with("editor-")&&Some(l)!=pool.as_ref()&&w.is_visible().unwrap_or(false))
        .find_map(|(_,w)|crate::dialogs::Parent::of(&w));
    let app=app.clone();
    std::thread::spawn(move||{
        let choice=crate::dialogs::choose(parent,crate::dialogs::Level::Warning,
            "Des captures sont encore ouvertes dans l’éditeur",
            "Enregistrez ou abandonnez leurs modifications, puis choisissez à nouveau « Quitter PromptShot ».",
            &["Afficher les éditeurs","Plus tard"],1);
        if choice==0 {
            let pool=app.state::<EditorState>().pool.ready();
            for (label,w) in app.webview_windows() {
                if label.starts_with("editor-")&&Some(&label)!=pool.as_ref() { let _=w.unminimize(); let _=w.set_focus(); }
            }
        }
    });
}

fn editor_data_dir(app: &AppHandle) -> std::path::PathBuf {
    app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir()).join("EditorWebView")
}

/// Publish memory bookkeeping under the generation guard; notify outside all
/// protocol locks. The guard survives both queued native builders and emit.
pub(crate) fn create(app: &AppHandle, publish: impl FnOnce(&str),
    notify: impl FnOnce(&str) -> Result<(), String>) -> Result<String, String> {
    let label=next_label(app);
    let st=app.state::<EditorState>();
    if !st.pool.begin_external(label.clone()){return Err("création éditeur déjà en cours".into());}
    let mut result=build_traced(app,&label,&phase::Trace::new(None));
    st.pool.release_external_builder(&label);
    drain_pool(app,&phase::Trace::new(None));
    if result.is_ok() {
        result = if st.pool.admit_external(&label, || publish(&label)) {
            notify(&label)
        } else { Err("fenêtre fermée pendant création".into()) };
    }
    let valid=st.pool.finish_external(&label);
    if !valid && result.is_ok() { result=Err("fenêtre fermée pendant création".into()); }
    if result.is_err() { destroy_editor(app,&label); }
    result.map(|()|label)
}
fn next_label(app: &AppHandle)->String {
    let st = app.state::<EditorState>();
    let mut s=st.seq.lock().unwrap_or_else(std::sync::PoisonError::into_inner);*s+=1;format!("editor-{}",*s)
}
fn build_traced(app: &AppHandle,l:&str, trace: &phase::Trace) -> Result<(), String> {
    let trace=trace.label(&l);
    trace.bind_creation();
    trace.phase("create.label_reserved",None);
    trace.phase("webview_create.entered",None);
    let built=WebviewWindowBuilder::new(app, l, WebviewUrl::App("index.html?w=editor".into()))
        .title("PromptShot — éditeur")
        .decorations(false)
        .shadow(true)
        .resizable(true)
        // Windows HTML5 File drops must reach the editor's local FileReader path.
        .disable_drag_drop_handler()
        .visible(false)
        .min_inner_size(720.0, 480.0)
        .additional_browser_args(EDITOR_ARGS)
        .data_directory(editor_data_dir(app))
        .build()
        .map_err(|e| e.to_string());
    trace.phase("webview_create.returned",Some(built.is_ok()));
    if let Err(error)=&built { trace.error("webview_create.error",error); }
    built?;
    Ok(())
}

/// Prépare une fenêtre d'éditeur cachée (sans effet si une est déjà prête).
pub fn prewarm(app: &AppHandle, id:u64) {
    let trace=phase::Trace::for_task(id);
    trace.phase("prewarm.entered",None);
    if let Some(label)=app.state::<EditorState>().pool.ready(){
        if app.get_webview_window(&label).is_none(){app.state::<EditorState>().pool.forget(&label);}
    }
    app.state::<EditorState>().pool.warm();
    drain_pool(app,&trace);
}

/// La pile est vide : la fenêtre préparée est libérée.
pub fn release_pool(app: &AppHandle) {
    let l = app.state::<EditorState>().pool.release();
    if let Some(w) = l.and_then(|l| app.get_webview_window(&l)) { let _ = w.destroy(); }
}

pub(crate) async fn open_traced(app: &AppHandle, id: u64, trace:&phase::Trace) -> Result<(), String> {
    trace.phase("open.entered",None);
    let request_started = Instant::now();
    let st = app.state::<EditorState>();
    let existing = st.by_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&id).cloned();
    if let Some(w) = existing.and_then(|l| app.get_webview_window(&l)) {
        trace.label(w.label()).phase("open.existing",Some(true));
        w.show().map_err(|e| e.to_string())?;
        w.unminimize().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    // Une seule copie des octets à l'ouverture ; les réouvertures partagent le snapshot.
    // Le conserver localement avant de créer la fenêtre protège aussi de l'éviction concurrente.
    let quick = app.state::<crate::quick::QuickState>();
    let snapshot = quick.editor_snapshot(id);
    trace.phase("open.snapshot_returned",Some(snapshot.is_some()));
    let snapshot=snapshot.ok_or("capture introuvable")?;
    let snapshot_ms=request_started.elapsed().as_secs_f64()*1000.0;
    let receiver=submit_open(app,id,snapshot,trace,request_started,snapshot_ms)?;
    tauri::async_runtime::spawn_blocking(move ||receiver.recv().unwrap_or_else(|_|Err("ouverture éditeur interrompue".into())))
        .await.map_err(|e|e.to_string())?
}
fn submit_open(app:&AppHandle,id:u64,snapshot:std::sync::Arc<crate::quick::EditorSnapshot>,trace:&phase::Trace,
    request_started:Instant,snapshot_ms:f64)->Result<std::sync::mpsc::Receiver<Result<(),String>>,String>{
    let (reply,receiver)=std::sync::mpsc::channel();
    let request=OpenRequest{id,snapshot,trace:trace.clone(),request_started,snapshot_ms,reply};
    let a=app.clone();let task_trace=trace.clone();
    // Enqueue inside the dispatched closure: dispatch refusal cannot strand a request.
    app.run_on_main_thread(move || {
        a.state::<EditorState>().pool.enqueue(request);
        drain_pool(&a,&task_trace);
    }).map_err(|e|e.to_string())?;
    Ok(receiver)
}

fn destroy_editor(app:&AppHandle,label:&str){
    forget(app,label);
    if let Some(w)=app.get_webview_window(label){let _=w.destroy();}
}
fn drain_pool(app:&AppHandle,trace:&phase::Trace){
    let st=app.state::<EditorState>();
    st.pool.drive(||next_label(app),|label|build_traced(app,label,trace),
        |label|app.get_webview_window(label).is_some(),
        |request,label,pooled|assign_request(app,request,label,pooled),
        |request,result|{let _=request.reply.send(result);},
        |label|destroy_editor(app,label),
        |request|{
            let existing=st.by_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&request.id).cloned();
            if let Some(w)=existing.and_then(|l|app.get_webview_window(&l)){
                w.show().is_ok() && w.unminimize().is_ok() && w.set_focus().is_ok()
            }else{false}
        });
}
fn assign_request(app:&AppHandle,request:&OpenRequest,label:&str,used_pool:bool)->Result<(),String>{
    let st=app.state::<EditorState>();
    let quick=app.state::<crate::quick::QuickState>();
    let id=request.id;
    let l=label.to_string();
    let trace=&request.trace;
    let t=Instant::now();
    let trace=trace.label(&l);
    {
        // Sérialise l'attribution avec Destroyed/forget, sans création ni destruction sous verrou.
        let mut owners = st.by_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if app.get_webview_window(&l).is_none() { return Err("fenêtre absente".into()); }
        quick.pin_editor(&l, request.snapshot.clone());
        trace.phase("open.pin_returned",Some(true));
        st.opening.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(l.clone(), Opening { trace:trace.clone(),started:t,request_started:request.request_started,snapshot_ms:request.snapshot_ms,capture_id:id,pooled:used_pool });
        owners.insert(id, l.clone());
        trace.phase("open.bookkeeping",Some(true));
    }
    // La page reçoit la capture à afficher ; si elle n'est pas encore chargée, elle la demandera par
    // editor_pending au démarrage.
    let diagnostic=crate::qa::var("PROMPTSHOT_TEST_OUT").is_ok();
    if let Err(e) = app.emit_to(&l, "editor-load", assignment_payload(&l,id,diagnostic)) {
        trace.phase("open.emit_returned",Some(false));
        forget(app, &l);
        if let Some(w) = app.get_webview_window(&l) { let _ = w.destroy(); }
        return Err(e.to_string());
    }
    trace.phase("open.emit_returned",Some(true));
    trace.phase("open.returned",Some(true));
    Ok(())
}

/// Au chargement de la page : capture déjà attribuée à cette fenêtre (aucune si elle est en réserve).
pub(crate) fn prepare_project(app: &AppHandle, label: &str) {
    let now=Instant::now();
    app.state::<EditorState>().opening.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(label.into(),Opening{trace:phase::Trace::default(),started:now,request_started:now,snapshot_ms:0.0,capture_id:0,pooled:false});
}
#[tauri::command]
pub fn editor_pending(app: AppHandle, window: tauri::WebviewWindow) -> Option<serde_json::Value> {
    let trace=phase::Trace::new(None).label(window.label());
    trace.phase("pending.entered",None);
    if let Some(project)=crate::project::pending(&app,window.label()){
        trace.phase("pending.project_returned",Some(true));
        return Some(project);
    }
    let st = app.state::<EditorState>();
    let r = st.by_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().find(|(_, l)| *l == window.label()).map(|(id, _)| *id);
    trace.phase("pending.assignment_present",Some(r.is_some()));
    r.map(|id|assignment_payload(window.label(),id,crate::qa::var("PROMPTSHOT_TEST_OUT").is_ok()))
}

/// Fenêtre fermée : on oublie son attribution.
pub fn forget(app: &AppHandle, label: &str) {
    let st = app.state::<EditorState>();
    // Invalidate before removing publications. admit_external uses this same
    // lock, so cleanup cannot be followed by a late project resurrection.
    st.pool.forget(label);
    crate::project::forget(app,label);
    let mut owners = st.by_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    owners.retain(|_, l| l != label);
    app.state::<crate::quick::QuickState>().forget_editor(label);
    st.opening.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(label);
    drop(owners);
}

/// La page a dessiné l'image : la fenêtre est placée (80 % de la zone de travail de l'écran du curseur,
/// centrée), montrée et activée.
#[tauri::command]
pub fn editor_ready(app: AppHandle, window: tauri::WebviewWindow, marks: Option<serde_json::Value>, opening_trace:Option<serde_json::Value>) -> Result<(), String> {
    let ready_trace=phase::Trace::new(None).label(window.label());
    ready_trace.phase("ready.entered",None);
    let diagnostic=crate::qa::var("PROMPTSHOT_TEST_OUT").is_ok();
    let entered=diagnostic.then(Instant::now);
    let t = app.state::<EditorState>().opening.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(window.label());
    ready_trace.phase("ready.bookkeeping",Some(t.is_some()));
    let Some(opening) = t else { let _ = window.set_focus(); return Ok(()); };
    opening.trace.phase("ready.correlated",Some(true));
    let t=opening.started;
    let page_ready_ms=t.elapsed().as_secs_f64()*1000.0;
    let mut native_marks=diagnostic.then(serde_json::Map::new);
    let mut mark=|name:&str| {if let Some(ref mut m)=native_marks {m.insert(name.into(),json!(t.elapsed().as_secs_f64()*1000.0));}};
    mark("placement_prepare_begin");
    let mons = screen::monitors();
    let (cx, cy) = screen::cursor();
    let m = mons.iter().find(|m| m.contains(cx, cy)).or_else(|| mons.iter().find(|m| m.primary)).cloned()
        .ok_or("aucun écran")?;
    let (wl, wt, wr, wb) = screen::work_area(&m);
    let (w, h) = (((wr - wl) as f64 * 0.8) as i32, ((wb - wt) as f64 * 0.8) as i32);
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as _;
    mark("place_show_begin");
    opening.trace.phase("show.entered",None);
    screen::place_rect(hwnd, wl + (wr - wl - w) / 2, wt + (wb - wt - h) / 2, w, h, true);
    // place_rect shows the HWND directly; also update Tao's VISIBLE cache.
    // Otherwise maximize applies hidden flags and hides the assigned editor.
    window.show().map_err(|e| e.to_string())?;
    opening.trace.phase("show.returned",Some(true));
    mark("place_show_end");
    let placed_ms=t.elapsed().as_secs_f64()*1000.0;
    // Fenêtre normale (pas « toujours au-dessus ») : place_rect l'a mise au premier plan.
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        mark("notopmost_begin");
        SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        mark("notopmost_end");
    }
    let topmost_cleared_ms=t.elapsed().as_secs_f64()*1000.0;
    if diagnostic { screen::force_foreground_traced(hwnd,&mut mark); } else { screen::force_foreground(hwnd); }
    let foreground_ms=t.elapsed().as_secs_f64()*1000.0;
    mark("tauri_focus_begin");
    let _ = window.set_focus();
    mark("tauri_focus_end");
    mark("ready_work_end");
    crate::capture::test_hook_pub("editor_open.json", &json!({
        "label": window.label(), "page_marks_ms": marks, "page_ready_ms":page_ready_ms,"placed_ms":placed_ms,
        "capture_id":opening.capture_id,"used_pool":opening.pooled,"snapshot_ms":opening.snapshot_ms,
        "topmost_cleared_ms":topmost_cleared_ms,"foreground_ms":foreground_ms,
        "request_ms":opening.request_started.elapsed().as_secs_f64()*1000.0,
        "open_ms": (t.elapsed().as_secs_f64() * 10000.0).round() / 10.0,
        "opening_trace": if diagnostic { Some(json!({
            "correlation_id":format!("{}:{}",window.label(),opening.capture_id),
            "capture_id":opening.capture_id,
            "thread_id":unsafe {windows_sys::Win32::System::Threading::GetCurrentThreadId()},
            "ready_enter_ms":entered.map(|v|v.duration_since(t).as_secs_f64()*1000.0),
            "native_marks_ms":native_marks,
            "renderer":correlated_trace(opening_trace.as_ref(),window.label(),opening.capture_id),
        })) } else { None },
    }));
    Ok(())
}

/// État publié par l'éditeur pour les bancs de test (seulement si PROMPTSHOT_TEST_OUT est défini) :
/// on y ajoute l'origine de la zone cliente et l'échelle, pour convertir en pixels physiques absolus.
#[tauri::command]
pub fn editor_report(window: tauri::WebviewWindow, data: serde_json::Value) {
    if crate::qa::var("PROMPTSHOT_TEST_OUT").is_err() { return; }
    let pos = window.inner_position().map(|p| (p.x, p.y)).unwrap_or((0, 0));
    let scale = window.scale_factor().unwrap_or(1.0);
    crate::capture::test_hook_pub("editor.json", &json!({ "client": [pos.0, pos.1], "scale": scale, "page": data }));
}

#[cfg(test)]
mod opening_trace_tests {
    use super::*;
    #[test]
    fn diagnostic_assignment_preserves_normal_payload() {
        assert_eq!(assignment_payload("editor-1",7,false),json!(7));
        assert_eq!(assignment_payload("editor-1",7,true),json!({"id":7,"opening_trace_id":"editor-1:7"}));
    }
    #[test]
    fn stale_trace_is_not_joined_to_current_opening() {
        let value=json!({"correlation_id":"editor-1:7","capture_id":7,"marks_ms":{"raf_2":23.0}});
        assert!(correlated_trace(Some(&value),"editor-1",7).is_some());
        assert!(correlated_trace(Some(&value),"editor-2",7).is_none());
        assert!(correlated_trace(Some(&value),"editor-1",8).is_none());
        assert!(correlated_trace(None,"editor-1",7).is_none());
    }
}
