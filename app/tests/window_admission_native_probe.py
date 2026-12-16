"""Exact Requests/cancel/dismiss/admission witness; all App/OS/WGC boundaries doubled."""
from pathlib import Path
import os,subprocess,hashlib,json
R=Path(__file__).resolve().parents[1];O=Path(__import__('sys').argv[1]).resolve();O.mkdir(parents=True,exist_ok=True)
c=(R/'src-tauri/src/capture.rs').read_text(encoding='utf8');w=(R/'src-tauri/src/window_wgc.rs').read_text(encoding='utf8')
def fn(name):
 a=c.index(name);b=c.index('{',a);d=1;e=b+1
 while d:d+=(c[e]=='{')-(c[e]=='}');e+=1
 return c[a:e]
requests=w[w.index('#[derive(Default)]\npub struct Requests'):w.index('struct CloseOnce<T>')]
parts=[fn(n) for n in ['fn window_hud_matches(', 'fn hide_window_overlays(', 'pub fn cancel_window_transparent(', 'pub fn finish_window_transparent(', 'pub fn cancel_capture(']]
if 'fn check_window_selection(' in c: parts.append(fn('fn check_window_selection('))
parts.append(fn('pub fn reserve_window_transparent('))
parts.append(fn('pub fn finish_window('))
source=r'''
#![allow(dead_code,unused_imports,private_interfaces,unused_variables,unused_must_use)]
use ::std::sync::{Arc,Mutex,atomic::{AtomicBool,AtomicU64,Ordering}};
use ::std::collections::BTreeMap;
mod std {pub use ::std::{sync,panic};pub mod thread {
 pub struct Builder;impl Builder {pub fn new()->Self{Self}pub fn name(self,_:String)->Self{self}
 pub fn spawn<F:FnOnce()+Send+'static>(self,f:F)->Result<(),String>{if super::super::SPAWN_FAIL.load(super::super::Ordering::SeqCst){Err("SYNTH spawn refusal".into())}else{if super::super::HOLD.load(super::super::Ordering::SeqCst){*super::super::QUEUED.lock().unwrap()=Some(Box::new(f));}else{f();}Ok(())}}}
}}
static SPAWN_FAIL:AtomicBool=AtomicBool::new(false);static CAPTURE_FAIL:AtomicBool=AtomicBool::new(false);
static HOLD:AtomicBool=AtomicBool::new(false);static QUEUED:Mutex<Option<Box<dyn FnOnce()+Send>>>=Mutex::new(None);
#[derive(Clone,Copy,Debug,PartialEq)]pub struct Target{pub hwnd:isize,pub x:i32,pub y:i32,pub w:u32,pub h:u32}
#[derive(Debug,PartialEq)]pub enum Error{Busy,InvalidTarget}
fn validate_target(_:Target,_:Target,_:u32,_:u32)->Result<(),Error>{Ok(())}
macro_rules! json {($($t:tt)*)=>{stringify!($($t)*).to_string()}}
'''+requests+r'''
#[derive(Clone,Copy,PartialEq)]enum Mode{Window,Area}
struct Mon{index:usize}struct Frame{mon:Mon}struct Win{hwnd:isize,x:i32,y:i32,w:i32,h:i32}struct Session{mode:Mode,frames:Vec<Frame>,window_targets:Vec<Target>,windows:Vec<Win>,timings:BTreeMap<String,f64>}
struct CaptureState{session:Mutex<Option<Session>>,transparent:Mutex<Requests>,window_hud:Mutex<Option<(u64,u64,String)>>,selection_id:AtomicU64}
#[derive(Clone)]struct AppHandle{st:Arc<CaptureState>,events:Arc<Mutex<Vec<String>>>}
impl AppHandle {fn state<T>(&self)->&CaptureState{&self.st} fn get_webview_window(&self,l:&str)->Option<tauri::WebviewWindow>{Some(tauri::WebviewWindow{label:l.into()})}
 fn emit(&self,n:&str,_:String)->Result<(),()>{self.events.lock().unwrap().push(n.into());Ok(())}
 fn clone(&self)->Self{Self{st:self.st.clone(),events:self.events.clone()}}
 fn run_on_main_thread<F:FnOnce()>(&self,f:F)->Result<(),()>{f();Ok(())}}
type State<'a,T>=&'a T;
mod tauri{#[derive(Clone)]pub struct WebviewWindow{pub label:String}pub struct H(pub usize);impl WebviewWindow{pub fn label(&self)->&str{&self.label}pub fn hwnd(&self)->Result<H,()>{Ok(H(if self.label=="overlay-0"{1}else{2}))}}}
static HIDDEN:Mutex<Vec<usize>>=Mutex::new(Vec::new());
static PRESENTATION:Mutex<Vec<bool>>=Mutex::new(Vec::new());
mod screen{pub fn hide(h:usize){super::HIDDEN.lock().unwrap().push(h);}pub fn clip_to_monitors<'a>(r:super::Rect,_:impl Iterator<Item=&'a super::Mon>)->Option<super::Rect>{Some(r)}}
fn webview_memory(_: &tauri::WebviewWindow,_:bool){}
fn label(i:usize)->String{format!("overlay-{i}")}
fn flow(_: &AppHandle,_:String){}
mod frozen{pub fn close_all(){}}
mod window_wgc{use super::*;pub fn capture(_:Target,_:&Arc<AtomicBool>)->Result<(),String>{if CAPTURE_FAIL.load(Ordering::SeqCst){Err("SYNTH WGC failure".into())}else{Ok(())}}}
mod window_pixels{pub fn transparent_png(_:&())->Result<(),String>{Ok(())}pub fn thumbnail_png(_:&())->Result<(),String>{Ok(())}}
#[derive(Clone,Copy)]struct Rect{x:i32,y:i32,w:i32,h:i32}
fn compose(_:&[Frame],_:Rect)->Vec<u8>{vec![7;16]}
fn deliver_with_presentation(_:&AppHandle,_:Mode,_:Rect,pixels:Vec<u8>,_:BTreeMap<String,f64>,shadow:Option<bool>){assert_eq!(pixels,vec![7;16]);PRESENTATION.lock().unwrap().push(shadow.unwrap_or(false));}
mod quick{pub fn push_encoded(_: &super::AppHandle,_:super::Mode,_:super::Rect,_:(),_:()){super::PRESENTATION.lock().unwrap().push(false);}pub fn push_encoded_with_presentation(_: &super::AppHandle,_:super::Mode,_:super::Rect,_:(),_:(),shadow:Option<bool>){super::PRESENTATION.lock().unwrap().push(shadow.unwrap_or(false));}}
fn end_session(a:&AppHandle)->Option<Session>{a.st.transparent.lock().unwrap().discard_prepared();HIDDEN.lock().unwrap().extend([1,2]);a.st.session.lock().unwrap().take()}
'''+ '\n'.join(parts)+r'''
fn app()->AppHandle{HIDDEN.lock().unwrap().clear();SPAWN_FAIL.store(false,Ordering::SeqCst);CAPTURE_FAIL.store(false,Ordering::SeqCst);AppHandle{st:Arc::new(CaptureState{session:Mutex::new(Some(Session{mode:Mode::Window,frames:vec![Frame{mon:Mon{index:0}},Frame{mon:Mon{index:1}}]})),transparent:Mutex::new(Requests::default()),window_hud:Mutex::new(None),selection_id:AtomicU64::new(11)}),events:Arc::new(Mutex::new(vec![]))}}
fn reserve(a:&AppHandle)->u64{a.st.transparent.lock().unwrap().reserve(Target{hwnd:73,x:0,y:0,w:192,h:96}).unwrap()}
fn win()->tauri::WebviewWindow{tauri::WebviewWindow{label:"overlay-0".into()}}
fn finish(a:&AppHandle,id:u64)->Result<(),String>{FINISH_CALL}
fn close(a:&AppHandle,g:&str)->Result<(),String>{CLOSE_CALL}
#[test]fn cancel_before_accept_refuses_without_consuming_and_scoped_close_finishes_selection(){let a=app();let id=reserve(&a);cancel_window_transparent(win(),id,None,&a.st);assert!(finish(&a,id).is_err());assert!(a.st.session.lock().unwrap().is_some());assert!(a.st.window_hud.lock().unwrap().is_none());cancel_window_transparent(win(),id,Some(true),&a.st);assert!(HIDDEN.lock().unwrap().is_empty());close(&a,"11").unwrap();assert!(a.st.session.lock().unwrap().is_none());assert_eq!(*HIDDEN.lock().unwrap(),vec![1,2]);}
#[test]fn stale_close_must_not_hide_replacement_selection(){let a=app();close(&a,"10").unwrap();assert!(a.st.session.lock().unwrap().is_some());assert!(HIDDEN.lock().unwrap().is_empty());}
#[test]fn foreign_busy_job_refuses_close_without_cancel(){let a=app();let id=reserve(&a);let (_,flag)=a.st.transparent.lock().unwrap().dispatch(id).unwrap();let _=close(&a,"11");assert!(!flag.load(Ordering::Acquire));assert!(a.st.session.lock().unwrap().is_some());assert!(HIDDEN.lock().unwrap().is_empty());}
#[test]fn success_consumes_exact_overlays_duplicate_dispatch_refused(){let a=app();let id=reserve(&a);finish(&a,id).unwrap();assert!(a.st.session.lock().unwrap().is_none());assert_eq!(*a.events.lock().unwrap(),vec!["window-transparent-started","capture-done"]);assert_eq!(*HIDDEN.lock().unwrap(),vec![2,1,2]);assert!(finish(&a,id).is_err());}
#[test]fn accepted_error_retains_only_hud_and_exact_dismiss_hides_it(){let a=app();CAPTURE_FAIL.store(true,Ordering::SeqCst);let id=reserve(&a);finish(&a,id).unwrap();assert_eq!(*a.events.lock().unwrap(),vec!["window-transparent-started","window-transparent-error"]);assert_eq!(*HIDDEN.lock().unwrap(),vec![2]);cancel_window_transparent(tauri::WebviewWindow{label:"overlay-1".into()},id,Some(true),&a.st);assert_eq!(*HIDDEN.lock().unwrap(),vec![2]);cancel_window_transparent(win(),id,Some(true),&a.st);assert_eq!(*HIDDEN.lock().unwrap(),vec![2,1]);}
#[test]fn spawn_refusal_after_accept_is_terminal_error_not_ipc_rejection(){let a=app();SPAWN_FAIL.store(true,Ordering::SeqCst);let id=reserve(&a);assert!(finish(&a,id).is_ok());assert_eq!(*a.events.lock().unwrap(),vec!["window-transparent-started","window-transparent-error"]);assert!(a.st.session.lock().unwrap().is_none());}
'''
source += r'''
fn dismiss(a:&AppHandle,id:u64)->Result<(),String>{DISMISS_CALL}
#[test]fn pending_hud_dismissal_cannot_acknowledge_a_noop_close(){let a=app();let id=reserve(&a);a.st.transparent.lock().unwrap().dispatch(id).unwrap();*a.st.window_hud.lock().unwrap()=Some((id,11,"overlay-0".into()));a.st.session.lock().unwrap().take();assert!(dismiss(&a,id).is_err());assert!(HIDDEN.lock().unwrap().is_empty());}
#[test]fn accepted_pending_cancel_waits_for_retirement_and_closes_consumed_set(){let a=app();HOLD.store(true,Ordering::SeqCst);let id=reserve(&a);finish(&a,id).unwrap();assert_eq!(*HIDDEN.lock().unwrap(),vec![2]);assert_eq!(*a.events.lock().unwrap(),vec!["window-transparent-started"]);let _=cancel_window_transparent(win(),id,None,&a.st);assert!(a.st.transparent.lock().unwrap().busy());let f=QUEUED.lock().unwrap().take().unwrap();f();HOLD.store(false,Ordering::SeqCst);assert_eq!(*a.events.lock().unwrap(),vec!["window-transparent-started","window-transparent-cancelled"]);assert_eq!(*HIDDEN.lock().unwrap(),vec![2,1,2]);}
#[test]fn old_dispatch_generation_cannot_consume_replacement(){let a=app();let id=reserve(&a);a.st.selection_id.store(12,Ordering::SeqCst);assert!(finish(&a,id).is_err());assert!(a.st.session.lock().unwrap().is_some());assert!(a.events.lock().unwrap().is_empty());}
'''
source=source.replace('frames:vec![Frame{mon:Mon{index:0}},Frame{mon:Mon{index:1}}]','frames:vec![Frame{mon:Mon{index:0}},Frame{mon:Mon{index:1}}],window_targets:vec![Target{hwnd:73,x:0,y:0,w:192,h:96}],windows:vec![Win{hwnd:73,x:0,y:0,w:2,h:2}],timings:BTreeMap::new()')
source += r'''
#[test]fn reserve_rejects_stale_generation_before_allocating_id(){let a=app();assert!(reserve_window_transparent(73,Some("10".into()),&a.st).is_err());assert!(!a.st.transparent.lock().unwrap().busy());assert!(reserve_window_transparent(73,Some("11".into()),&a.st).is_ok());}
'''
source=source.replace('DISMISS_CALL','cancel_window_transparent(win(),id,Some(true),&a.st)' if '-> Result<(), String>' in parts[2] else '{cancel_window_transparent(win(),id,Some(true),&a.st);Ok(())}')
source += r'''
#[test]fn accepted_shadow_is_bound_to_request_and_cancel_does_not_publish_metadata(){PRESENTATION.lock().unwrap().clear();let a=app();let id=reserve(&a);finish(&a,id).unwrap();assert_eq!(PRESENTATION.lock().unwrap().clone(),vec![true]);PRESENTATION.lock().unwrap().clear();let a=app();let id=reserve(&a);HOLD.store(true,Ordering::SeqCst);finish(&a,id).unwrap();cancel_window_transparent(win(),id,None,&a.st).unwrap();QUEUED.lock().unwrap().take().unwrap()();HOLD.store(false,Ordering::SeqCst);assert!(PRESENTATION.lock().unwrap().is_empty());}
#[test]fn opaque_legacy_and_explicit_options_deliver_exactly_once_and_stale_session_refuses(){for shadow in [None,Some(false),Some(true)]{PRESENTATION.lock().unwrap().clear();let a=app();assert!(finish_window(a.clone(),73,Some("10".into()),shadow,&a.st).is_err());assert!(finish_window(a.clone(),999,Some("11".into()),shadow,&a.st).is_err());assert!(a.st.session.lock().unwrap().is_some());assert!(PRESENTATION.lock().unwrap().is_empty());finish_window(a.clone(),73,Some("11".into()),shadow,&a.st).unwrap();assert_eq!(PRESENTATION.lock().unwrap().clone(),vec![shadow.unwrap_or(false)]);assert!(a.st.session.lock().unwrap().is_none());assert!(finish_window(a.clone(),73,None,shadow,&a.st).is_err());}}
#[test]fn transparent_legacy_and_explicit_off_remain_unshadowed(){for shadow in [None,Some(false)]{PRESENTATION.lock().unwrap().clear();let a=app();let id=reserve(&a);finish_window_transparent(a.clone(),win(),id,Some("11".into()),shadow,&a.st).unwrap();assert_eq!(PRESENTATION.lock().unwrap().clone(),vec![false]);}}
'''
source=source.replace('FINISH_CALL','finish_window_transparent(a.clone(),win(),id,'+('Some("11".into()),' if 'session_id: Option<String>' in parts[3] else '')+('Some(true),' if 'presentation_shadow: Option<bool>' in parts[3] else '')+'&a.st)').replace('CLOSE_CALL','cancel_capture(a.clone(),Some(g.into()))' if 'session_id: Option<String>' in parts[4] else '{cancel_capture(a.clone());Ok(())}')
phase=__import__('sys').argv[2] if len(__import__('sys').argv)>2 else 'final'
rs=O/f'native-exact-{phase}.rs';rs.write_text(source,encoding='utf8');exe=rs.with_suffix('.exe');(O/'tmp').mkdir(exist_ok=True)
env=os.environ.copy();env['TEMP']=env['TMP']=str(O/'tmp')
records=[]
for cmd in [['rustc','--edition=2021','--test',str(rs),'-o',str(exe)],[str(exe),'--test-threads=1']]:
 p=subprocess.run(cmd,capture_output=True,text=True,env=env);print(p.stdout,p.stderr);records.append({'command':cmd,'exit':p.returncode})
 if p.returncode:break
(O/f'native-exact-{phase}-binding.json').write_text(json.dumps({'commands':records,'sourceSHA256':hashlib.sha256((R/'src-tauri/src/capture.rs').read_bytes()).hexdigest(),'requestsSourceSHA256':hashlib.sha256((R/'src-tauri/src/window_wgc.rs').read_bytes()).hexdigest(),'testSourceSHA256':hashlib.sha256(rs.read_bytes()).hexdigest(),'executableSHA256':hashlib.sha256(exe.read_bytes()).hexdigest(),'extractionNewlineNormalizedSHA256':hashlib.sha256((requests+''.join(parts)).encode()).hexdigest(),'appOSWGCThreadMainQueueDoubled':True,'schedulingInjected':True},indent=2))
raise SystemExit(p.returncode)
