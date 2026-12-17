"""Compile exact production Timer/cancel functions; OS/main queue/clock doubled, no app."""
from pathlib import Path
import os, sys, subprocess, hashlib, json
R=Path(__file__).resolve().parents[1]; O=Path(sys.argv[1]).resolve(); O.mkdir(parents=True,exist_ok=True)
phase=sys.argv[2] if len(sys.argv)>2 else 'final'
c=(R/'src-tauri/src/capture.rs').read_text(encoding='utf8')
def fn(name):
 a=c.index(name); b=c.index('{',a); e=b+1; d=1
 while d: d+=(c[e]=='{')-(c[e]=='}'); e+=1
 return c[a:e]
names=['fn label(', 'fn hide_window_overlays(', 'pub fn timer_fire(', 'pub fn cancel_capture(', 'fn all_in_one_choice(', 'pub fn all_in_one_choose(']
for n in ['fn timer_complete(', 'fn session_overlays(']:
 if n in c: names.append(n)
parts=[fn(n) for n in names]
src=r'''
#![allow(dead_code,unused_variables,private_interfaces)]
use ::std::{sync::{Arc,Mutex,atomic::{AtomicU64,AtomicBool,Ordering}},collections::BTreeMap};
mod std {pub use ::std::time;pub mod thread {use super::super::*;
 pub fn sleep(d:std::time::Duration){CLOCK.fetch_add(d.as_millis() as u64,Ordering::SeqCst);}
 pub fn spawn<F:FnOnce()+Send+'static>(f:F){QUEUE.lock().unwrap().push(Box::new(f));}
 pub struct Builder;impl Builder{pub fn new()->Self{Self}pub fn name(self,_:String)->Self{self}pub fn spawn<F:FnOnce()+Send+'static>(self,f:F)->Result<(),String>{if FAIL.load(Ordering::SeqCst){Err("SYNTH spawn refused".into())}else{spawn(f);Ok(())}}}
}}
static CLOCK:AtomicU64=AtomicU64::new(0);static FAIL:AtomicBool=AtomicBool::new(false);
static MAIN_HOLD:AtomicBool=AtomicBool::new(false);static MAIN_QUEUE:Mutex<Vec<Box<dyn FnOnce()+Send>>>=Mutex::new(vec![]);
static QUEUE:Mutex<Vec<Box<dyn FnOnce()+Send>>>=Mutex::new(vec![]);
static HIDDEN:Mutex<Vec<usize>>=Mutex::new(vec![]);static GRABS:Mutex<Vec<u64>>=Mutex::new(vec![]);
static DELIVERED:Mutex<Vec<u64>>=Mutex::new(vec![]);static MONS:Mutex<Vec<Monitor>>=Mutex::new(vec![]);
macro_rules! json{($($t:tt)*)=>{stringify!($($t)*).to_string()}}
#[derive(Clone,Debug,PartialEq)]struct Monitor{index:usize,x:i32,y:i32,w:i32,h:i32}
struct Frame{mon:Monitor,stamp:u64}impl Frame{fn grab(m:&Monitor)->Self{let t=CLOCK.load(Ordering::SeqCst);GRABS.lock().unwrap().push(t);Self{mon:m.clone(),stamp:t}}fn read(&self,_:i32,_:i32,_:i32,_:i32)->u64{self.stamp}}
#[derive(Clone,Copy,PartialEq)]enum Mode{Timer,Area,Window,Screen}
impl Mode{fn parse(s:&str)->Option<Self>{match s{"timer"=>Some(Self::Timer),"window"=>Some(Self::Window),"screen"=>Some(Self::Screen),_=>None}}}
struct Session{frames:Vec<Frame>,active:usize,mode:Mode,ocr_generation:u64,timer_pending:bool,timer_monitor:Option<Monitor>,timings:BTreeMap<String,f64>,timer_seconds:u32,t0: ::std::time::Instant,painted:Vec<String>,all_in_one:bool,expect_paint:usize,windows:Vec<String>,window_targets:Vec<String>}
mod settings{pub struct Settings{pub timer_seconds:u32}pub fn snapshot(_:&super::AppHandle)->Settings{Settings{timer_seconds:3}}}
fn start_payload(_:Mode,_:usize,_:String,s:&settings::Settings)->String{s.timer_seconds.to_string()}
static PAYLOAD:Mutex<Vec<String>>=Mutex::new(vec![]);
fn emit_start(a:&AppHandle,p:String){PAYLOAD.lock().unwrap().push(p);let id=a.st.selection_id.fetch_add(1,Ordering::SeqCst)+1;if let Some(s)=a.st.session.lock().unwrap().as_mut(){s.ocr_generation=id;}}
#[derive(Default)]struct Requests{busy:bool}impl Requests{fn busy(&self)->bool{self.busy}fn discard_prepared(&mut self){}}
struct CaptureState{session:Mutex<Option<Session>>,selection_id:AtomicU64,transparent:Mutex<Requests>}
#[derive(Clone)]struct AppHandle{st:Arc<CaptureState>}
impl AppHandle{fn state<T>(&self)->&CaptureState{&self.st}fn get_webview_window(&self,l:&str)->Option<tauri::WebviewWindow>{Some(tauri::WebviewWindow{label:l.into()})}fn run_on_main_thread<F:FnOnce()+Send+'static>(&self,f:F)->Result<(),()>{if MAIN_HOLD.load(Ordering::SeqCst){MAIN_QUEUE.lock().unwrap().push(Box::new(f));}else{f();}Ok(())}fn emit(&self,_:&str,_:String)->Result<(),()>{Ok(())}}
type State<'a,T>=&'a T;
mod tauri{#[derive(Clone)]pub struct WebviewWindow{pub label:String}pub struct H(pub usize);impl WebviewWindow{pub fn label(&self)->&str{&self.label}pub fn hwnd(&self)->Result<H,()>{Ok(H(self.label.rsplit('-').next().unwrap().parse::<usize>().unwrap()+1))}}}
mod screen{pub fn monitors()->Vec<super::Monitor>{super::MONS.lock().unwrap().clone()}pub fn hide(h:usize){super::HIDDEN.lock().unwrap().push(h);}}
mod frozen{pub fn close_all(){}}
fn show_overlay(_:&AppHandle,_:&Monitor){}
fn webview_memory(_:&tauri::WebviewWindow,_:bool){}fn flow(_:&AppHandle,_:String){}
fn hide_overlays(_:&AppHandle){HIDDEN.lock().unwrap().extend([1,2]);}
fn end_session(a:&AppHandle)->Option<Session>{hide_overlays(a);a.st.session.lock().unwrap().take()}
#[derive(Clone,Copy)]struct Rect{x:i32,y:i32,w:i32,h:i32}
fn deliver(_:&AppHandle,_:Mode,_:Rect,px:u64,_:BTreeMap<String,f64>){DELIVERED.lock().unwrap().push(px);}
'''+ '\n'.join(parts)+r'''
fn mon()->Monitor{Monitor{index:1,x:-100,y:0,w:100,h:100}}
fn app()->AppHandle{CLOCK.store(0,Ordering::SeqCst);FAIL.store(false,Ordering::SeqCst);QUEUE.lock().unwrap().clear();HIDDEN.lock().unwrap().clear();GRABS.lock().unwrap().clear();DELIVERED.lock().unwrap().clear();*MONS.lock().unwrap()=vec![Monitor{index:0,..mon()},mon()];let a=AppHandle{st:Arc::new(CaptureState{session:Mutex::new(None),selection_id:AtomicU64::new(71),transparent:Mutex::new(Requests::default())})};session(&a,71);a}
fn session(a:&AppHandle,id:u64){a.st.selection_id.store(id,Ordering::SeqCst);*a.st.session.lock().unwrap()=Some(Session{frames:vec![],active:1,mode:Mode::Timer,ocr_generation:id,timer_pending:false,timer_monitor:Some(mon()),timings:BTreeMap::new(),timer_seconds:7,t0: ::std::time::Instant::now(),painted:vec![],all_in_one:false,expect_paint:1,windows:vec![],window_targets:vec![]});}
fn fire(a:&AppHandle,id:Option<&str>,caller:&str)->Result<(),String>{FIRE_CALL}
fn queued(){let f=QUEUE.lock().unwrap().remove(0);f();}
#[test]fn double_admission_is_refused_and_fresh_pixels_only_after_delay(){let a=app();fire(&a,Some("71"),"overlay-1").unwrap();assert!(GRABS.lock().unwrap().is_empty());assert!(fire(&a,Some("71"),"overlay-1").is_err());assert_eq!(QUEUE.lock().unwrap().len(),1);queued();assert_eq!(*GRABS.lock().unwrap(),vec![150]);assert_eq!(*DELIVERED.lock().unwrap(),vec![150]);assert!(a.st.session.lock().unwrap().is_none());}
#[test]fn cancel_before_fire_never_schedules(){let a=app();cancel_capture(a.clone(),Some("71".into())).unwrap();assert!(fire(&a,Some("71"),"overlay-1").is_err());assert!(QUEUE.lock().unwrap().is_empty());}
#[test]fn cancel_between_admission_and_callback_prevents_capture(){let a=app();fire(&a,Some("71"),"overlay-1").unwrap();cancel_capture(a.clone(),Some("71".into())).unwrap();HIDDEN.lock().unwrap().clear();queued();assert!(GRABS.lock().unwrap().is_empty());assert!(DELIVERED.lock().unwrap().is_empty());assert!(HIDDEN.lock().unwrap().is_empty());}
#[test]fn old_callback_never_hides_or_consumes_retrigger(){let a=app();fire(&a,Some("71"),"overlay-1").unwrap();cancel_capture(a.clone(),Some("71".into())).unwrap();session(&a,72);HIDDEN.lock().unwrap().clear();queued();assert!(GRABS.lock().unwrap().is_empty());assert!(HIDDEN.lock().unwrap().is_empty());assert_eq!(a.st.session.lock().unwrap().as_ref().unwrap().ocr_generation,72);}
#[test]fn stale_or_wrong_caller_refused(){for (id,caller) in [("70","overlay-1"),("71","overlay-0"),("071","overlay-1"),("71","editor-1")]{let a=app();assert!(fire(&a,Some(id),caller).is_err());assert!(HIDDEN.lock().unwrap().is_empty());assert!(QUEUE.lock().unwrap().is_empty());}}
#[test]fn scoped_cancel_without_frames_hides_only_owned_active_overlay(){let a=app();cancel_capture(a.clone(),Some("71".into())).unwrap();assert_eq!(*HIDDEN.lock().unwrap(),vec![2]);}
#[test]fn stale_cancel_cannot_hide_new_generation_or_cancel_foreign_wgc(){let a=app();session(&a,72);a.st.transparent.lock().unwrap().busy=true;cancel_capture(a.clone(),Some("71".into())).unwrap();assert!(cancel_capture(a.clone(),Some("72".into())).is_err());assert!(a.st.session.lock().unwrap().is_some());assert!(HIDDEN.lock().unwrap().is_empty());assert!(a.st.transparent.lock().unwrap().busy);}
#[test]fn topology_changed_refuses_capture_without_global_cancel(){let a=app();fire(&a,Some("71"),"overlay-1").unwrap();MONS.lock().unwrap().clear();HIDDEN.lock().unwrap().clear();queued();assert!(DELIVERED.lock().unwrap().is_empty());assert!(GRABS.lock().unwrap().is_empty());assert!(!HIDDEN.lock().unwrap().contains(&1));}
#[test]fn same_index_replacement_monitor_is_not_captured(){let a=app();fire(&a,Some("71"),"overlay-1").unwrap();MONS.lock().unwrap()[1].x=999;queued();assert!(GRABS.lock().unwrap().is_empty());}
#[test]fn aio_transition_retains_duration_even_when_preferences_change(){let a=app();{let mut g=a.st.session.lock().unwrap();let s=g.as_mut().unwrap();s.mode=Mode::Area;s.all_in_one=true;s.frames=vec![Frame{mon:mon(),stamp:10}];}all_in_one_choose(a.clone(),"timer".into(),0,&a.st).unwrap();assert_eq!(*PAYLOAD.lock().unwrap(),vec!["7"]);let g=a.st.session.lock().unwrap();let s=g.as_ref().unwrap();assert_eq!(s.timer_seconds,7);assert!(s.frames.is_empty());assert!(s.timer_monitor.as_ref()==Some(&mon()));assert!(GRABS.lock().unwrap().is_empty());}
#[test]fn aio_screen_off_delivers_frozen_pixels_without_timer(){let a=app();{let mut g=a.st.session.lock().unwrap();let s=g.as_mut().unwrap();s.mode=Mode::Area;s.all_in_one=true;s.frames=vec![Frame{mon:mon(),stamp:10}];}all_in_one_choose(a.clone(),"screen".into(),0,&a.st).unwrap();assert_eq!(*DELIVERED.lock().unwrap(),vec![10]);assert!(QUEUE.lock().unwrap().is_empty());assert!(GRABS.lock().unwrap().is_empty());}
#[test]fn unpublished_replacement_cannot_be_cancelled_by_previous_global_id(){let a=app();a.st.session.lock().unwrap().as_mut().unwrap().ocr_generation=0;cancel_capture(a.clone(),Some("71".into())).unwrap();assert!(a.st.session.lock().unwrap().is_some());assert!(HIDDEN.lock().unwrap().is_empty());}
#[test]fn unpublished_timer_never_admits_legacy_fire(){let a=app();a.st.session.lock().unwrap().as_mut().unwrap().ocr_generation=0;assert!(fire(&a,None,"overlay-1").is_err());assert!(HIDDEN.lock().unwrap().is_empty());}
#[test]fn queued_main_callback_cannot_capture_or_hide_new_pending_timer(){let a=app();MAIN_HOLD.store(true,Ordering::SeqCst);fire(&a,Some("71"),"overlay-1").unwrap();queued();assert_eq!(CLOCK.load(Ordering::SeqCst),150);assert!(GRABS.lock().unwrap().is_empty());cancel_capture(a.clone(),Some("71".into())).unwrap();session(&a,72);fire(&a,Some("72"),"overlay-1").unwrap();HIDDEN.lock().unwrap().clear();let f=MAIN_QUEUE.lock().unwrap().remove(0);f();assert!(GRABS.lock().unwrap().is_empty());assert!(HIDDEN.lock().unwrap().is_empty());assert!(a.st.session.lock().unwrap().as_ref().unwrap().timer_pending);assert_eq!(a.st.session.lock().unwrap().as_ref().unwrap().ocr_generation,72);MAIN_HOLD.store(false,Ordering::SeqCst);queued();assert_eq!(*DELIVERED.lock().unwrap(),vec![300]);}
#[test]fn worker_refusal_is_retryable_without_capture(){let a=app();FAIL.store(true,Ordering::SeqCst);assert!(fire(&a,Some("71"),"overlay-1").is_err());assert!(!a.st.session.lock().unwrap().as_ref().unwrap().timer_pending);assert!(GRABS.lock().unwrap().is_empty());FAIL.store(false,Ordering::SeqCst);fire(&a,Some("71"),"overlay-1").unwrap();queued();assert_eq!(DELIVERED.lock().unwrap().len(),1);}
#[test]fn legacy_no_token_still_requires_correct_overlay_and_claims_once(){let a=app();fire(&a,None,"overlay-1").unwrap();assert!(fire(&a,None,"overlay-1").is_err());queued();assert_eq!(DELIVERED.lock().unwrap().len(),1);}
'''
call='timer_fire(a.clone(),'+('tauri::WebviewWindow{label:caller.into()},id.map(str::to_string),' if 'session_id: Option<String>' in parts[2] else '')+'&a.st)'
src=src.replace('FIRE_CALL',call)
(O/'tmp').mkdir(exist_ok=True); rs=O/f'timer-exact-{phase}.rs';rs.write_text(src,encoding='utf8');exe=rs.with_suffix('.exe')
env=os.environ.copy();env['TEMP']=env['TMP']=str(O/'tmp')
records=[]
commands=[['rustc','--edition=2021','--test',str(rs),'-o',str(exe)]]
p=subprocess.run(commands[0],capture_output=True,text=True,env=env); print(p.stdout,p.stderr); records.append({'command':commands[0],'exit':p.returncode})
if p.returncode == 0:
 listing=subprocess.run([str(exe),'--list'],capture_output=True,text=True,env=env)
 for line in listing.stdout.splitlines():
  if not line.endswith(': test'): continue
  cmd=[str(exe),line[:-6],'--exact','--test-threads=1']
  result=subprocess.run(cmd,capture_output=True,text=True,env=env); print(result.stdout,result.stderr); records.append({'command':cmd,'exit':result.returncode})
exit_code=next((r['exit'] for r in records if r['exit']),0)
(O/f'timer-exact-{phase}.json').write_text(json.dumps({'commands':records,'captureSHA256':hashlib.sha256((R/'src-tauri/src/capture.rs').read_bytes()).hexdigest(),'witnessSHA256':hashlib.sha256(rs.read_bytes()).hexdigest(),'boundaries':'OS, frames, thread scheduling, main queue, visibility, delivery doubled; exact extracted production functions'},indent=2))
sys.exit(exit_code)
