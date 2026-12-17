"""Offline source-bound regression. No app, HWND or desktop is created.
Runs exact product start/cancel and stop-success visibility block with doubled
Tauri/OS boundaries. The double models Tao 0.34.8's cached VISIBLE diff.
"""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

APP = Path(__file__).resolve().parents[1]
OUT = APP / 'tests/out/v3-scroll-repeat-fix'
OUT.mkdir(parents=True, exist_ok=True)
SOURCE = APP / 'src-tauri/src/scroll_capture.rs'

def function(text, name):
    start = text.index('fn ' + name + '(')
    start = text.rfind('\n', 0, start) + 1
    opening = text.index('{', start)
    depth = 1
    end = opening + 1
    while depth:
        depth += (text[end] == '{') - (text[end] == '}')
        end += 1
    return text[start:end].replace('pub(super) ', '')

source = SOURCE.read_text(encoding='utf-8')
parts = [function(source, n) for n in ['is_current', 'gui', 'region', 'bounds', 'start', 'cancel']]
if 'fn hide_hud(' in source:
    parts.append(function(source, 'hide_hud'))
start = source.index('                        if let Some(w) = b.get_webview_window(&session.owner)')
end = source.index('                        flow(&b,', start)
stop_visibility = source[start:end]
fixture = r'''
#![allow(dead_code,unused_variables)]
use std::sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}};
use std::time::Instant;
use std::cell::RefCell;
macro_rules! json { ($($token:tt)*) => { () }; }
#[derive(Clone,PartialEq,Debug)] struct Monitor { index:usize,x:i32,y:i32,w:i32,h:i32,scale:f64 }
#[derive(Clone,Copy)] struct Rect { x:i32,y:i32,w:i32,h:i32 }
#[derive(Clone,Copy)] enum ScrollAxis { Vertical, Horizontal }
struct Manual;
struct Live { id:String,owner:String,rect:Rect,axis:ScrollAxis,monitor:Monitor,gui:std::thread::ThreadId,started:Instant,core:Option<Manual>,busy:bool,failed:bool,cancelled:Arc<AtomicBool> }
struct Session { all_in_one:bool,ocr_generation:u64,frames:Vec<Frame> }
struct Frame { mon:Monitor }
struct Transparent; impl Transparent { fn busy(&self)->bool {false} }
struct CaptureState { gui_thread:Mutex<Option<std::thread::ThreadId>>,scroll:Mutex<Option<Live>>,transparent:Mutex<Transparent>,session:Mutex<Option<Session>> }
struct Native { cached:bool,visible:bool,fail_show:bool,ops:Vec<&'static str> }
thread_local! { static WINDOWS:RefCell<Vec<Native>>=const {RefCell::new(Vec::new())}; }
#[derive(Clone)] struct WebviewWindow { index:usize }
impl WebviewWindow {
 fn label(&self)->&str {if self.index==0 {"overlay-0"} else {"overlay-1"}}
 fn set_size(&self,_:tauri::PhysicalSize)->Result<(),String>{Ok(())}
 fn set_position(&self,_:tauri::PhysicalPosition)->Result<(),String>{Ok(())}
 fn hwnd(&self)->Result<Hwnd,String>{Ok(Hwnd(self.index))}
 fn show(&self)->Result<(),String>{WINDOWS.with(|ws|{let mut ws=ws.borrow_mut();let w=&mut ws[self.index]; w.ops.push("framework.show");if w.fail_show{return Err("injected show refusal".into())} if !w.cached { w.cached=true;w.visible=true;} Ok(())})}
 fn hide(&self)->Result<(),String>{WINDOWS.with(|ws|{let mut ws=ws.borrow_mut();let w=&mut ws[self.index];w.ops.push("framework.hide");if w.cached {w.cached=false;w.visible=false;}Ok(())})}
 fn set_focus(&self)->Result<(),String>{Ok(())}
}
struct Hwnd(usize);
struct AppHandle { st:CaptureState,events:RefCell<Vec<String>> }
impl AppHandle {
 fn state<T>(&self)->&CaptureState {&self.st}
 fn emit(&self,name:&str,_:())->Result<(),String>{self.events.borrow_mut().push(name.into());Ok(())}
 fn get_webview_window(&self,label:&str)->Option<WebviewWindow>{Some(WebviewWindow{index:if label=="overlay-0" {0}else{1}})}
}
mod tauri {pub struct PhysicalSize;impl PhysicalSize {pub fn new(_:u32,_:u32)->Self{Self}} pub struct PhysicalPosition; impl PhysicalPosition {pub fn new(_:i32,_:i32)->Self{Self}}}
mod screen {
 use super::*;
 pub fn monitors()->Vec<Monitor>{vec![Monitor{index:0,x:0,y:0,w:1920,h:1080,scale:1.0}]}
 pub fn hide(index:usize){WINDOWS.with(|ws|{let mut ws=ws.borrow_mut();ws[index].visible=false;ws[index].ops.push("win32.hide");})}
 pub fn place(index:usize,_:&Monitor,show:bool){WINDOWS.with(|ws|{ws.borrow_mut()[index].visible=show;})}
}
mod scroll_session {pub fn validate_region(_:[i32;4],_:[i32;4])->Result<(),String>{Ok(())} pub fn hud_region(_:[i32;4],_:[i32;4],w:i32,h:i32)->Result<[i32;4],String>{Ok([0,560,w,h])}}
fn worker_busy()->bool {false}
fn label(i:usize)->String{format!("overlay-{i}")}
fn flow(_:&AppHandle,_:()){}
fn end_session(app:&AppHandle){for i in 0..2 {screen::hide(i);}app.st.session.lock().unwrap().take();}
fn selection(app:&AppHandle,id:u64){*app.st.session.lock().unwrap()=Some(Session{all_in_one:true,ocr_generation:id,frames:vec![Frame{mon:screen::monitors()[0].clone()}]});for i in 0..2{screen::place(i,&screen::monitors()[0],true);}}
fn setup()->(AppHandle,WebviewWindow){WINDOWS.with(|ws|*ws.borrow_mut()=(0..2).map(|_|Native{cached:false,visible:false,fail_show:false,ops:vec![]}).collect());(AppHandle{st:CaptureState{gui_thread:Mutex::new(Some(std::thread::current().id())),scroll:Mutex::new(None),transparent:Mutex::new(Transparent),session:Mutex::new(None)},events:RefCell::new(vec![])},WebviewWindow{index:0})}
fn start_id(app:&AppHandle,w:&WebviewWindow,id:u64){selection(app,id);product::start(app,w,id.to_string(),0,Rect{x:80,y:80,w:640,h:480},ScrollAxis::Vertical).unwrap();}
fn visible()->(bool,bool){WINDOWS.with(|ws|{let ws=ws.borrow();(ws[0].visible,ws[1].visible)})}
mod product {use super::*; __PRODUCT__ }
fn stop_success_visibility(b:&AppHandle,session:Live){__STOP__}
#[test] fn repeat_after_stop_shows_only_current_hud(){let(a,w)=setup();start_id(&a,&w,1);assert_eq!(visible(),(true,false));let retired=a.st.scroll.lock().unwrap().take().unwrap();stop_success_visibility(&a,retired);assert_eq!(visible(),(false,false));start_id(&a,&w,2);assert_eq!(visible(),(true,false),"second HUD hidden despite scroll-started");println!("{:?}",WINDOWS.with(|ws|ws.borrow()[0].ops.clone()));}
#[test] fn repeat_after_cancel_shows_only_current_hud(){let(a,w)=setup();start_id(&a,&w,1);product::cancel(&a,&w,"1".into()).unwrap();start_id(&a,&w,2);assert_eq!(visible(),(true,false),"second HUD hidden after cancel");}
#[test] fn stale_cancel_does_not_hide_new_generation(){let(a,w)=setup();start_id(&a,&w,2);assert!(product::cancel(&a,&w,"1".into()).is_err());assert_eq!(visible(),(true,false));assert_eq!(a.st.scroll.lock().unwrap().as_ref().unwrap().id,"2");}
#[test] fn foreign_caller_cannot_hide_current_hud(){let(a,w)=setup();start_id(&a,&w,2);assert!(product::cancel(&a,&WebviewWindow{index:1},"2".into()).is_err());assert_eq!(visible(),(true,false));}
#[test] fn show_refusal_retires_only_admitted_generation(){let(a,w)=setup();selection(&a,1);WINDOWS.with(|ws|ws.borrow_mut()[0].fail_show=true);assert!(product::start(&a,&w,"1".into(),0,Rect{x:80,y:80,w:640,h:480},ScrollAxis::Horizontal).is_err());assert!(a.st.scroll.lock().unwrap().is_none());assert_eq!(visible(),(false,false));assert_eq!(&*a.events.borrow(),&["scroll-started","scroll-ended"]);}
'''
# Make extracted items accessible to the outer witness, without changing bodies.
parts = [p.replace('fn ', 'pub(super) fn ', 1) for p in parts]
fixture = fixture.replace('__PRODUCT__', '\n'.join(parts)).replace('__STOP__', stop_visibility.replace('hide_hud(', 'product::hide_hud('))
phase = sys.argv[1] if len(sys.argv)>1 else 'run'
rs = OUT / f'{phase}-boundary.rs'
rs.write_text(fixture, encoding='utf-8')
exe = OUT / f'{phase}-boundary.exe'
compile = subprocess.run(['rustc','--edition=2021','--test',str(rs),'-o',str(exe)],capture_output=True,text=True)
result = subprocess.run([str(exe),'--nocapture','--test-threads=1'],capture_output=True,text=True) if compile.returncode==0 else compile
log = compile.stdout+compile.stderr+result.stdout+result.stderr
(OUT/f'{phase}.txt').write_text(log,encoding='utf-8')
(OUT/f'{phase}.json').write_text(json.dumps({'source':str(SOURCE),'source_sha256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),'compile_exit':compile.returncode,'test_exit':result.returncode,'native_qualification':False,'boundaries':'Tauri, cached visibility, HWND, geometry and OS doubled; actual start/cancel and stop-success visibility extracted'},indent=2),encoding='utf-8')
print(log)
sys.exit(result.returncode)
