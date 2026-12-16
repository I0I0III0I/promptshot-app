"""Offline: execute the exact native authorization predicate, without an App/HWND."""
from pathlib import Path
import subprocess
import hashlib
root=Path(__file__).resolve().parents[2]
source=(root/'app/src-tauri/src/capture.rs').read_text(encoding='utf-8')
start=source.index('fn selection_relay_allowed(')
end=source.index('\n}\n',start)+2
function=source[start:end]
out=root/'tests/out/v3-selection-feedback'
out.mkdir(parents=True,exist_ok=True)
tests=r'''
fn label(i:usize)->String{format!("overlay-{i}")}
#[test] fn exact_owner_and_generation(){
 for op in ["read","claim","snapshot","edit","dimension","timer","axis","confirm","cancel","previous"] {
  assert!(selection_relay_allowed("overlay-1","501",501,1,1,0,true,op));
  assert!(!selection_relay_allowed("overlay-1","500",501,1,1,0,true,op));
  assert!(!selection_relay_allowed("editor-1","501",501,1,1,0,true,op));
  assert!(!selection_relay_allowed("overlay-0","501",501,1,1,0,true,op));
  assert!(!selection_relay_allowed("overlay-1","501",501,1,1,0,false,op));
 }
}
#[test] fn primary_can_send_intent_but_cannot_publish_owner_state(){
 assert!(selection_relay_allowed("overlay-0","501",501,0,1,0,true,"confirm"));
 assert!(!selection_relay_allowed("overlay-0","501",501,0,1,0,true,"snapshot"));
 assert!(!selection_relay_allowed("overlay-2","501",501,2,1,0,true,"confirm"));
 for op in ["scroll_start","finish_area","all_in_one_ocr","arbitrary"] {
  assert!(!selection_relay_allowed("overlay-0","501",501,0,1,0,true,op));
 }
}
'''
harness=out/'relay_guard.rs'
harness.write_text(function+'\n'+tests,encoding='utf-8')
print('capture.rs sha256',hashlib.sha256((root/'app/src-tauri/src/capture.rs').read_bytes()).hexdigest(),flush=True)
subprocess.run(['rustc','--edition=2021','--test',str(harness),'-o',str(out/'relay_guard.exe')],check=True)
subprocess.run([str(out/'relay_guard.exe'),'--nocapture'],check=True)
print('Scope: exact authorization predicate only; no native event/HWND behavior.')
