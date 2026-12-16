"""Offline execution of the exact native hide helper, Win32/WebView boundaries doubled.
No App, window, screen capture or process campaign is created.
"""
from pathlib import Path
import hashlib,json,os,subprocess,sys
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(sys.argv[1]).resolve()
SOURCE=ROOT/'src-tauri/src/capture.rs'
text=SOURCE.read_text(encoding='utf8')
start=text.index('fn hide_window_overlays(')
brace=text.index('{',start);depth=1;end=brace+1
while depth:
    depth += (text[end]=='{')-(text[end]=='}');end+=1
helper=text[start:end]
start=text.index('fn window_hud_matches(');brace=text.index('{',start);depth=1;end=brace+1
while depth:
    depth += (text[end]=='{')-(text[end]=='}');end+=1
helper += '\n'+text[start:end]
OUT.mkdir(exist_ok=True,parents=True)
probe=r'''
use std::sync::{Arc,Mutex};
mod tauri {
    use super::*;
    #[derive(Clone)] pub struct WebviewWindow {pub label: String,pub state: Arc<Mutex<(bool,bool)>>,pub id: usize}
    pub struct Handle(pub usize);
    impl WebviewWindow {
        pub fn label(&self)->&str {&self.label}
        pub fn hwnd(&self)->Result<Handle,()> {Ok(Handle(self.id))}
    }
}
static HIDDEN: Mutex<Vec<usize>>=Mutex::new(Vec::new());
mod screen {pub fn hide(id:usize) {super::HIDDEN.lock().unwrap().push(id);}}
fn webview_memory(w:&tauri::WebviewWindow, low:bool) {w.state.lock().unwrap().1=low;}
'''+helper+r'''
fn window(id:usize,name:&str)->tauri::WebviewWindow {tauri::WebviewWindow {label:name.into(),state:Arc::new(Mutex::new((true,false))),id}}
#[test] fn dismissal_requires_request_caller_and_selection_generation() {
    let hud=(101,11,String::from("overlay-0"));
    assert!(window_hud_matches(Some(&hud),101,11,"overlay-0"));
    assert!(!window_hud_matches(Some(&hud),102,11,"overlay-0"));
    assert!(!window_hud_matches(Some(&hud),101,12,"overlay-0"));
    assert!(!window_hud_matches(Some(&hud),101,11,"overlay-1"));
    assert!(!window_hud_matches(None,101,11,"overlay-0"));
}
#[test] fn preserves_only_initiating_hud_then_closes_exact_consumed_set() {
    let overlays=vec![window(68090,"overlay-1"),window(68110,"overlay-0")];
    let foreign=window(99,"quick");
    hide_window_overlays(&overlays,Some("overlay-0"));
    assert_eq!(*HIDDEN.lock().unwrap(),vec![68090]);
    assert!(overlays[0].state.lock().unwrap().1);
    assert!(!overlays[1].state.lock().unwrap().1);
    HIDDEN.lock().unwrap().clear();
    // A retrigger's windows are not discovered/enumerated by a terminal action.
    let new_overlay=window(123,"overlay-0");
    hide_window_overlays(&overlays,None);
    assert_eq!(*HIDDEN.lock().unwrap(),vec![68090,68110]);
    assert!(!foreign.state.lock().unwrap().1);
    assert!(!new_overlay.state.lock().unwrap().1);
}
'''
rs=OUT/'native-visibility-probe.rs';rs.write_text(probe,encoding='utf8')
exe=OUT/'native-visibility-probe.exe'
env=os.environ.copy();env['TEMP']=env['TMP']=str(OUT/'tmp')
for cmd in [['rustc','--edition=2021','--test',str(rs),'-o',str(exe)],[str(exe),'--test-threads=1']]:
    result=subprocess.run(cmd,env=env,capture_output=True,text=True)
    print(result.stdout,result.stderr);assert result.returncode==0,cmd
(OUT/'native-visibility-probe-binding.json').write_text(json.dumps({'source':str(SOURCE),'sourceSHA256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),'exactHelperSHA256':hashlib.sha256(helper.encode()).hexdigest(),'testExecutableSHA256':hashlib.sha256(exe.read_bytes()).hexdigest(),'nativeBoundariesDoubled':True,'appLaunched':False},indent=2))
