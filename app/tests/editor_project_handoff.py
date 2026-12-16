"""Source-bound handoff regression: real product bodies, explicit native/codec doubles.
No UI. Each run has a fresh evidence leaf; baseline and corrected source are pinned.
"""
from pathlib import Path
import argparse, hashlib, json, subprocess
APP = Path(__file__).resolve().parents[1]
p = argparse.ArgumentParser(); p.add_argument('phase'); p.add_argument('--baseline', type=Path); args = p.parse_args()
OUT = APP / 'tests/out/v3-editor-project-handoff-fix' / args.phase
OUT.mkdir(parents=True, exist_ok=False)
def block(src, token):
    a = src.index(token); b = src.index('{', a); i = b + 1; depth = 1
    while depth:
        depth += (src[i] == '{') - (src[i] == '}'); i += 1
    return src[a:i]
source_root = args.baseline if args.baseline else APP / 'src-tauri/src'
sources = {name: (source_root / name).read_bytes() for name in ['editor.rs','editor_pool.rs','project.rs','quick.rs']}
(OUT / 'runner.executed.py').write_bytes(Path(__file__).read_bytes())
for name, data in sources.items(): (OUT / name).write_bytes(data)
s = sources['editor.rs'].decode().replace('\r\n','\n'); project = sources['project.rs'].decode().replace('\r\n','\n')
# Reuse explicit doubles/nominal scenarios from the permanent probe template,
# not generated historical evidence or a retained product implementation.
import ast
probe = ast.parse((APP / 'tests/editor_pool_product_probe.py').read_text())
base = next(ast.literal_eval(n.value) for n in probe.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='code' for t in n.targets) and isinstance(n.value,ast.Constant))
code = base[:base.index('__PRODUCT__')]
code = code.replace('__ANNOTATED__', block(sources['quick.rs'].decode().replace('\r\n','\n'),'fn annotated('))
code = code.replace('__POOL__', str(OUT / 'editor_pool.rs').replace('\\','/'))
code = code.replace('pub fn for_task(_:u64)->Self{Self}', 'pub fn new(_:Option<u64>)->Self{Self}pub fn for_task(_:u64)->Self{Self}')
code = code.replace('editor:EditorState,quick:', 'editor:EditorState,projects:project::ProjectState,quick:')
code = code.replace('dispatch_fail:bool}', 'dispatch_fail:bool,external_mode:bool,close_external:bool,close_notify:bool,external_fail:bool,capture_fail:bool,published:Mutex<Vec<String>>}')
code = code.replace('fn emit_to(&self,_:&str,_:&str,_:u64)->Result<(),String>{', '''fn emit_to<T>(&self,l:&str,_:&str,_:T)->Result<(),String>{
 assert!(self.0.editor.pool.try_inspect(),"native emit under protocol lock");
 if l=="editor-1" && self.0.close_notify {destroy_editor(self,l);}
''')
code = code.replace('assert!(a.0.editor.pool.try_inspect());', '''assert!(a.0.editor.pool.try_inspect());
 if a.0.external_mode {
   if n==1 {
     a.0.quick.items.lock().unwrap().push(quick::Item{id:7});
     let snap=Arc::new(quick::EditorSnapshot{id:7,png:Arc::new(vec![7,33])});
     let r=submit_open(a,7,snap,&phase::Trace,Instant::now(),0.0)?;
     assert!(matches!(r.try_recv(),Err(std::sync::mpsc::TryRecvError::Empty)));
     assert_eq!(a.0.quick.items.lock().unwrap().len(),1,"premature Quick consumption");
     a.0.replies.lock().unwrap().push((7,r));
     if a.0.close {forget(a,label);}
     if a.0.external_fail {return Err("external build refusal".into());}
   } else if n==2 {
     assert!(a.0.projects.windows.lock().unwrap().is_empty(),"project published before admission/drain");
     if a.0.close_external {destroy_editor(a,"editor-1");}
     if a.0.capture_fail {return Err("capture build refusal".into());}
   }
   a.0.windows.lock().unwrap().insert(label.into());return Ok(());
 }
''')
# Always extract CURRENT product bodies, not retained implementations.
parts=[block(s,'struct OpenRequest'),block(s,'struct Opening'),'#[derive(Default)]\n'+block(s,'pub struct EditorState')]
parts += [block(s,t) for t in ['fn next_label(','pub fn prewarm(','fn submit_open(','fn destroy_editor(','fn drain_pool(','fn assign_request(','pub fn forget(','pub(crate) fn create(','pub(crate) fn prepare_project(']]
code += '\n'.join(parts) + '\n' + base[base.index('fn scenario('):]
proj = '''mod project {use super::*;use std::path::Path;
#[derive(Clone)]pub struct Assignment{pub json:String,pub path:String}
pub struct Project{pub assignment:Assignment,pub accepted:bool}
#[derive(Default)]pub struct ProjectState{pub windows:Mutex<HashMap<String,Project>>}
// Codec boundary doubled; real private bytes read and checked unchanged.
fn read_project(p:&Path)->Result<String,String>{std::fs::read_to_string(p).map_err(|e|e.to_string())}
''' + block(project,'pub fn forget(') + '\n' + block(project,'fn open_path(').replace('fn open_path(', 'pub fn open_path(') + '\n}'
code = code.replace('mod project{pub fn forget(_: &super::AppHandle,_:&str){}}', proj)
code += '\nimpl AppState for project::ProjectState{fn state(a:&AppHandle)->&Self{&a.0.projects}}\nmod editor{pub(crate) use super::{create,prepare_project};}\n'
# Same assertions on both APIs; baseline wrapper reproduces its caller handoff.
if 'publish:' in block(s,'pub(crate) fn create('):
    call = 'create(a,|l|{a.0.published.lock().unwrap().push(l.into());},|l|a.emit_to(l,"editor-load",0))'
else:
    call = 'create(a).and_then(|l|{a.0.published.lock().unwrap().push(l.clone());a.emit_to(&l,"editor-load",0)?;Ok(l)})'
code += '\nfn direct(a:&AppHandle)->Result<String,String>{' + call + '}\n'
fixture = OUT / 'SYNTH-project.pshot'; fixture.write_bytes(b'{"SYNTH":"private lifecycle; codec doubled"}')
code += r'''
fn capture_reply(a:&AppHandle,ok:bool){
 let replies=std::mem::take(&mut *a.0.replies.lock().unwrap());assert_eq!(replies.len(),1);
 assert_eq!(a.0.quick.items.lock().unwrap().len(),1,"card removed before caller consumed completion");
 for(id,r)in replies{let result=r.try_recv().expect("unresolved capture");assert_eq!(result.is_ok(),ok);if result.is_ok(){quick::consume(a,id);}}
 assert_eq!(a.0.quick.items.lock().unwrap().len(),if ok{0}else{1});
 if ok{assert_eq!(a.0.editor.by_id.lock().unwrap()[&7],"editor-2");assert_eq!(a.0.quick.editors.lock().unwrap()["editor-2"].png.as_slice(),[7,33]);}
}
#[test]fn create_close_during_drain_is_error_without_publication(){
 let a=AppHandle(Arc::new(Inner{external_mode:true,close_external:true,..Default::default()}));
 let result=direct(&a);capture_reply(&a,true);
 assert!(result.is_err(),"false create success: {result:?}");assert!(a.0.published.lock().unwrap().is_empty(),"published dead generation");
}
fn project_case(close:bool,fail:bool,notify_close:bool,emit_fail:bool,capture_fail:bool){
 let a=AppHandle(Arc::new(Inner{external_mode:true,close_external:close,external_fail:fail,close_notify:notify_close,emit_fail,capture_fail,..Default::default()}));
 let path=std::path::Path::new("__FIXTURE__");let before=std::fs::read(path).unwrap();
 let result=project::open_path(&a,path);capture_reply(&a,!capture_fail&&!emit_fail);
 assert_eq!(std::fs::read(path).unwrap(),before,"original changed");
 let failed=close||fail||notify_close||emit_fail;
 assert_eq!(result.is_err(),failed,"incorrect project result {result:?}");
 let pending=a.0.projects.windows.lock().unwrap();
 assert_eq!(pending.len(),if failed{0}else{1},"orphan project attribution");
 assert_eq!(a.0.editor.opening.lock().unwrap().contains_key("editor-1"),!failed,"orphan opening");
 if !failed{let v=&pending["editor-1"];assert_eq!(v.assignment.json,String::from_utf8(before).unwrap());assert_eq!(v.assignment.path,path.to_string_lossy());assert!(!v.accepted);assert!(a.get_webview_window("editor-1").is_some());}
}
#[test]fn project_close_during_drain_has_no_orphan(){project_case(true,false,false,false,false)}
#[test]fn project_normal_handoff(){project_case(false,false,false,false,false)}
#[test]fn project_build_failure_drains_capture(){project_case(false,true,false,false,false)}
#[test]fn project_close_during_notify_is_error(){project_case(false,false,true,false,false)}
#[test]fn project_emit_failure_cleans_all_bookkeeping(){project_case(false,false,false,true,false)}
#[test]fn project_capture_failure_is_explicit_but_project_survives(){project_case(false,false,false,false,true)}
#[test]fn create_build_failure_does_not_publish_and_resolves_capture(){
 let a=AppHandle(Arc::new(Inner{external_mode:true,external_fail:true,..Default::default()}));
 assert_eq!(direct(&a).unwrap_err(),"external build refusal");capture_reply(&a,true);
 assert!(a.0.published.lock().unwrap().is_empty());assert!(a.get_webview_window("editor-1").is_none());
}
#[test]fn create_close_inside_builder_does_not_publish(){
 let a=AppHandle(Arc::new(Inner{external_mode:true,close:true,..Default::default()}));
 assert!(direct(&a).is_err());capture_reply(&a,true);assert!(a.0.published.lock().unwrap().is_empty());
}
#[test]fn create_close_inside_notify_is_not_success(){
 let a=AppHandle(Arc::new(Inner{external_mode:true,close_notify:true,..Default::default()}));
 assert!(direct(&a).is_err());capture_reply(&a,true);
}
#[test]fn create_normal_and_next_generation(){
 let a=AppHandle(Arc::new(Inner{external_mode:true,..Default::default()}));
 assert_eq!(direct(&a).unwrap(),"editor-1");capture_reply(&a,true);
 assert_eq!(direct(&a).unwrap(),"editor-3");
 assert_eq!(*a.0.published.lock().unwrap(),vec!["editor-1","editor-3"]);
}
'''.replace('__FIXTURE__',str(fixture).replace('\\','/'))
rs=OUT/'extracted.rs'; exe=OUT/'handoff-tests.exe';rs.write_text(code)
rows=[]
for cmd in [['rustc','--edition=2021','--test',str(rs),'-o',str(exe)],[str(exe),'--nocapture','--test-threads=1']]:
    r=subprocess.run(cmd,capture_output=True,text=True);rows.append(dict(command=cmd,exit=r.returncode,stdout=r.stdout,stderr=r.stderr));print(r.stdout,r.stderr,'exit',r.returncode)
    if r.returncode:break
(OUT/'results.json').write_text(json.dumps({'sources':{n:hashlib.sha256(b).hexdigest() for n,b in sources.items()},'boundaries_doubled':['WebView build','window inventory/destruction','inline main-thread dispatch','emit','trace','project codec','Quick state transport; real annotated body in retained witness'],'runs':rows},indent=2))
raise SystemExit(rows[-1]['exit'])
