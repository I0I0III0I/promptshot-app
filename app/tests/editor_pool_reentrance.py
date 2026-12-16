"""Compile source-bound editor orchestration with native boundaries doubled; no GUI."""
from pathlib import Path
import subprocess, json, hashlib, sys
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'tests/out/v3-editor-pool-fix'
OUT.mkdir(parents=True,exist_ok=True)
source=(ROOT/'src-tauri/src/editor.rs').read_text()
def function(name):
    start=source.index('pub fn '+name+'(') if 'pub fn '+name+'(' in source else source.index('fn '+name+'(')
    brace=source.index('{',start); depth=1; end=brace+1
    while depth:
        depth += (source[end]=='{')-(source[end]=='}'); end+=1
    return source[start:end]
# Exact baseline prewarm and real admission boundary. The doubled builder probes the
# actual mutex first, never hangs a console test intentionally.
if 'pool: Mutex<Option<String>>' in source:
    prelude=r'''
use std::{cell::Cell,sync::Mutex};
#[derive(Default)] struct EditorState{pool:Mutex<Option<String>>}
struct AppHandle{st:EditorState,admitted:Cell<bool>}
impl AppHandle{fn state<T>(&self)->&EditorState{&self.st}fn get_webview_window(&self,_:&str)->Option<()>{None}}
mod phase{pub struct Trace;impl Trace{pub fn for_task(_:u64)->Self{Self}pub fn phase(&self,_:&str,_:Option<bool>){}}}
fn create_traced(app:&AppHandle,_:&phase::Trace)->Result<String,String>{
 let admission=app.st.pool.try_lock();
 assert!(admission.is_ok(),"reentrant Annoter admission cannot acquire product pool during create; would deadlock before attribution");
 app.admitted.set(true); Ok("editor-1".into())
}
#[test]fn reentrant_request_is_admitted_during_prewarm(){let app=AppHandle{st:EditorState::default(),admitted:Cell::new(false)};prewarm(&app,7);assert!(app.admitted.get());}
'''
    code=prelude+function('prewarm')
else:
    code=(ROOT/'tests/editor_pool_harness.rs').read_text().replace('__POOL_SOURCE__',str(ROOT/'src-tauri/src/editor_pool.rs').replace('\\','/'))
stage=sys.argv[1] if len(sys.argv)>1 else 'run'
rs=OUT/f'{stage}.rs'; exe=OUT/f'{stage}.exe'; rs.write_text(code)
results=[]
for args in [['rustc','--edition=2021','--test',str(rs),'-o',str(exe)],[str(exe),'--nocapture']]:
    p=subprocess.run(args,capture_output=True,text=True)
    results.append({'command':args,'exit':p.returncode,'stdout':p.stdout,'stderr':p.stderr})
    if p.returncode: break
(OUT/f'{stage}.json').write_text(json.dumps({'editor_sha256':hashlib.sha256(source.encode()).hexdigest(),'runs':results},indent=2))
for row in results: print(row['command'], '\n',row['stdout'],row['stderr'],'exit',row['exit'])
sys.exit(results[-1]['exit'])
