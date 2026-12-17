"""Execute exact product admission/assignment/retirement with doubled native IO."""
from pathlib import Path
import subprocess,json,hashlib,os,argparse
from datetime import datetime, timezone
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('output',nargs='?',type=Path)
args=parser.parse_args()
out=args.output or Path(os.environ.get('LOCALAPPDATA',str(Path.home())))/'hermes/cache/scratch/v3-editor-pool-product'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
out.mkdir(parents=True,exist_ok=False)
s=(root/'src-tauri/src/editor.rs').read_text();q=(root/'src-tauri/src/quick.rs').read_text()
def block(source,token):
 a=source.index(token);b=source.index('{',a);i=b+1;depth=1
 while depth:depth+=(source[i]=='{')-(source[i]=='}');i+=1
 return source[a:i]
code=r'''
#![allow(dead_code,private_interfaces)]
use std::{sync::{Arc,Mutex},collections::{HashMap,HashSet},time::Instant};
#[path="__POOL__"] mod pool_protocol;
mod phase {#[derive(Clone,Default)]pub struct Trace;impl Trace{pub fn for_task(_:u64)->Self{Self}pub fn phase(&self,_:&str,_:Option<bool>){}pub fn label(&self,_:&str)->Self{Self} }}
mod project{pub fn forget(_: &super::AppHandle,_:&str){}}
mod quick{
 use super::*;
 pub struct Item{pub id:u64}
 pub struct EditorSnapshot{pub id:u64,pub png:Arc<Vec<u8>>}
 #[derive(Default)]pub struct QuickState{pub items:Mutex<Vec<Item>>,pub closed:Mutex<Vec<Item>>,pub editors:Mutex<HashMap<String,Arc<EditorSnapshot>>>}
 impl QuickState{pub fn pin_editor(&self,l:&str,s:Arc<EditorSnapshot>){self.editors.lock().unwrap().insert(l.into(),s);}pub fn forget_editor(&self,l:&str){self.editors.lock().unwrap().remove(l);}}
 fn remember_closed(s:&QuickState,it:Item){s.closed.lock().unwrap().push(it);}
 fn changed(_: &AppHandle){}
 __ANNOTATED__
 pub fn consume(a:&AppHandle,id:u64){annotated(a,id);}
}
trait AppState{fn state(a:&AppHandle)->&Self;}
impl AppState for EditorState{fn state(a:&AppHandle)->&Self{&a.0.editor}}
impl AppState for quick::QuickState{fn state(a:&AppHandle)->&Self{&a.0.quick}}
#[derive(Clone)]struct AppHandle(Arc<Inner>);
#[derive(Default)]struct Inner{editor:EditorState,quick:quick::QuickState,windows:Mutex<HashSet<String>>,replies:Mutex<Vec<(u64,std::sync::mpsc::Receiver<Result<(),String>>)>>,builds:Mutex<u32>,fail:bool,close:bool,emit_fail:bool,dispatch_fail:bool}
impl AppHandle{
 fn state<T:AppState>(&self)->&T{T::state(self)}
 fn get_webview_window(&self,l:&str)->Option<Window>{self.0.windows.lock().unwrap().contains(l).then(||Window(self.clone(),l.into()))}
 fn run_on_main_thread(&self,f:impl FnOnce()+Send+'static)->Result<(),String>{if self.0.dispatch_fail{Err("dispatch refusal".into())}else{f();Ok(())}}
 fn emit_to(&self,_:&str,_:&str,_:u64)->Result<(),String>{if self.0.emit_fail{Err("emit refusal".into())}else{Ok(())}}
}
struct Window(AppHandle,String);impl Window{fn show(&self)->Result<(),String>{Ok(())}fn unminimize(&self)->Result<(),String>{Ok(())}fn set_focus(&self)->Result<(),String>{Ok(())}fn destroy(&self)->Result<(),String>{self.0.0.windows.lock().unwrap().remove(&self.1);forget(&self.0,&self.1);Ok(())}}
fn assignment_payload(_:&str,id:u64,_:bool)->u64{id}
fn build_traced(a:&AppHandle,label:&str,_:&phase::Trace)->Result<(),String>{
 let n={let mut n=a.0.builds.lock().unwrap();*n+=1;*n};
 assert!(a.0.editor.pool.try_inspect());
 if n==1{for id in [7,7,8]{
 let snapshot=Arc::new(quick::EditorSnapshot{id,png:Arc::new(vec![id as u8,33])});
 let receiver=submit_open(a,id,snapshot,&phase::Trace,Instant::now(),0.0)?;
 assert!(matches!(receiver.try_recv(),Err(std::sync::mpsc::TryRecvError::Empty)),"pending falsely completed during build");
 a.0.replies.lock().unwrap().push((id,receiver));
 } }
 if a.0.close{forget(a,label);}
 if a.0.fail{return Err("injected build refusal".into());}
 a.0.windows.lock().unwrap().insert(label.into());Ok(())
}
__PRODUCT__
fn scenario(fail:bool,close:bool,emit_fail:bool){
 let a=AppHandle(Arc::new(Inner{fail,close,emit_fail,..Default::default()}));
 a.0.quick.items.lock().unwrap().extend([quick::Item{id:7},quick::Item{id:8}]);
 prewarm(&a,7);
 let replies=std::mem::take(&mut *a.0.replies.lock().unwrap());assert_eq!(replies.len(),3);
 for (id,r) in replies{let result=r.try_recv().expect("lost request completion");assert_eq!(result.is_ok(),!fail&&!close&&!emit_fail);if result.is_ok(){quick::consume(&a,id);}}
 if fail||close||emit_fail{assert_eq!(a.0.quick.items.lock().unwrap().len(),2);assert!(a.0.editor.by_id.lock().unwrap().is_empty());assert!(a.0.quick.editors.lock().unwrap().is_empty());assert!(a.0.windows.lock().unwrap().is_empty());}
 else{assert!(a.0.quick.items.lock().unwrap().is_empty());assert_eq!(a.0.quick.closed.lock().unwrap().len(),2);let owners=a.0.editor.by_id.lock().unwrap();assert_eq!(owners.len(),2);assert_ne!(owners[&7],owners[&8]);let pins=a.0.quick.editors.lock().unwrap();for id in [7,8]{assert_eq!(pins[&owners[&id]].png.as_slice(),[id as u8,33]);}}
}
#[test]fn product_reentrant_success_consumes_each_capture_once(){scenario(false,false,false)}
#[test]fn product_reentrant_build_error_preserves_cards(){scenario(true,false,false)}
#[test]fn product_close_during_creation_rejects_owner(){scenario(false,true,false)}
#[test]fn product_emit_error_cleans_pins_and_preserves_cards(){scenario(false,false,true)}
#[test]fn product_dispatch_refusal_does_not_queue_or_consume(){let a=AppHandle(Arc::new(Inner{dispatch_fail:true,..Default::default()}));let snapshot=Arc::new(quick::EditorSnapshot{id:7,png:Arc::new(vec![7])});assert!(submit_open(&a,7,snapshot,&phase::Trace,Instant::now(),0.0).is_err());assert!(a.0.editor.by_id.lock().unwrap().is_empty());assert_eq!(*a.0.builds.lock().unwrap(),0);}
'''
parts=[block(s,'struct OpenRequest'),block(s,'struct Opening'),'#[derive(Default)]\n'+block(s,'pub struct EditorState')]
parts += [block(s,token) for token in ['fn next_label(','pub fn prewarm(','fn submit_open(','fn destroy_editor(','fn drain_pool(','fn assign_request(','pub fn forget(']]
code=code.replace('__POOL__',str(root/'src-tauri/src/editor_pool.rs').replace('\\','/')).replace('__ANNOTATED__',block(q,'fn annotated(')).replace('__PRODUCT__','\n'.join(parts))
rs=out/'product-extracted.rs';exe=out/'product-extracted.exe';rs.write_text(code)
rows=[]
for args in [['rustc','--edition=2021','--test',str(rs),'-o',str(exe)],[str(exe),'--nocapture']]:
 p=subprocess.run(args,capture_output=True,text=True);rows.append(dict(command=args,exit=p.returncode,stdout=p.stdout,stderr=p.stderr));print(p.stdout,p.stderr,'exit',p.returncode)
 if p.returncode:break
(out/'product-results.json').write_text(json.dumps({'editor_sha256':hashlib.sha256(s.encode()).hexdigest(),'quick_sha256':hashlib.sha256(q.encode()).hexdigest(),'runs':rows},indent=2))
raise SystemExit(rows[-1]['exit'])
