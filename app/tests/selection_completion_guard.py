"""Offline exact native relay predicates; no App, HWND or desktop input."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
root = Path(__file__).resolve().parents[2]
out = root / 'tests/out/v3-selection-completion'
out.mkdir(parents=True, exist_ok=True)
path = root / 'app/src-tauri/src/capture.rs'
source = path.read_text(encoding='utf-8')
baseline = '--baseline' in sys.argv
if baseline:
    source = json.loads((out / 'baseline.json').read_text(encoding='utf-8'))['app/src-tauri/src/capture.rs']['content']
def extract(name):
    start = source.index('fn ' + name + '(')
    end = source.index('\n}\n', start) + 2
    return source[start:end]
functions = extract('selection_relay_allowed')
if 'fn window_selection_relay_allowed(' in source:
    functions += '\n' + extract('window_selection_relay_allowed')
else:
    # Baseline command had only the AIO gate: Window all_in_one=false.
    functions += '\nfn window_selection_relay_allowed(c:&str,id:&str,g:u64,i:usize,a:usize,p:usize,_w:bool,op:&str)->bool {selection_relay_allowed(c,id,g,i,a,p,false,op)}'
tests = r'''
fn label(i:usize)->String{format!("overlay-{i}")}
#[test] fn window_domain_owner_primary_and_negatives(){
 for op in ["read","claim","snapshot","window-source","window-shadow","confirm","cancel"] {
  assert!(window_selection_relay_allowed("overlay-1","602",602,1,1,0,true,op),"missing window intent {op}");
  for id in ["601","0602","602.0","9007199254740993"] {
   assert!(!window_selection_relay_allowed("overlay-1",id,602,1,1,0,true,op));
  }
  for caller in ["overlay-0","editor-1","overlay-01"] {
   assert!(!window_selection_relay_allowed(caller,"602",602,1,1,0,true,op));
  }
  assert!(!window_selection_relay_allowed("overlay-1","602",602,1,1,0,false,op));
 }
 for op in ["confirm","cancel","window-source","window-shadow"] {
  assert!(window_selection_relay_allowed("overlay-0","602",602,0,1,0,true,op));
  assert!(!window_selection_relay_allowed("overlay-2","602",602,2,1,0,true,op));
 }
 assert!(!window_selection_relay_allowed("overlay-0","602",602,0,1,0,true,"snapshot"));
 for op in ["edit","dimension","timer","axis","previous","scroll_start","all_in_one_ocr","finish_window","arbitrary"] {
  assert!(!window_selection_relay_allowed("overlay-1","602",602,1,1,0,true,op));
 }
}
#[test] fn aio_not_widened(){
 for op in ["window-source","window-shadow","finish_area","scroll_start","all_in_one_ocr"] {
  assert!(!selection_relay_allowed("overlay-0","602",602,0,1,0,true,op));
 }
 assert!(selection_relay_allowed("overlay-0","602",602,0,1,0,true,"confirm"));
 assert!(!selection_relay_allowed("overlay-0","602",602,0,1,0,false,"confirm"));
}
'''
stem = 'native-baseline' if baseline else 'native-guard'
harness = out / (stem + '.rs')
harness.write_text(functions + '\n' + tests, encoding='utf-8')
print('source sha256', hashlib.sha256(source.encode()).hexdigest(), 'baseline', baseline, flush=True)
subprocess.run(['rustc','--edition=2021','--test',str(harness),'-o',str(out/(stem+'.exe'))],check=True)
subprocess.run([str(out/(stem+'.exe')),'--nocapture'],check=True)
print('Exact relay predicate evidence only. Frame membership, target and mode wiring reviewed in command; no Tauri/HWND qualification.')
