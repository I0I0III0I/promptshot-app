"""Source-bound editor visibility regression; no app launch or desktop IO.

Replay actual ready/reopen/deduplication Rust slices with doubled window/OS
and Tao visibility-cache transitions. This does not qualify a physical HWND.
Usage: python tests/editor_window_visibility.py [unique-evidence-directory]
"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import subprocess
from datetime import datetime, timezone

APP = Path(__file__).resolve().parents[1]
p = argparse.ArgumentParser(description=__doc__)
p.add_argument('output', nargs='?', type=Path)
p.add_argument('--source', type=Path, help='Frozen editor.rs for baseline RED replay')
args = p.parse_args()
OUT = args.output or Path(os.environ.get('LOCALAPPDATA', str(Path.home()))) / 'hermes/cache/scratch/v3-i05-window-restore' / datetime.now(timezone.utc).strftime('visibility-%Y%m%dT%H%M%S%fZ')
OUT.mkdir(parents=True, exist_ok=False)
src = (args.source or APP / 'src-tauri/src/editor.rs').read_bytes()
(OUT / 'editor.rs').write_bytes(src)
s = src.decode().replace('\r\n', '\n')

def block(text, token):
    a = text.index(token)
    b = text.index('{', a)
    i = b + 1
    depth = 1
    while depth:
        depth += (text[i] == '{') - (text[i] == '}')
        i += 1
    return text[a:i]

ready = block(s, 'pub fn editor_ready(')
ready = ready[ready.index('    let hwnd ='):ready.index('    opening.trace.phase("show.returned"')]
existing = block(s, 'pub(crate) async fn open_traced(')
existing = existing[existing.index('    if let Some(w) = existing.and_then'):existing.index('    // Une seule copie')]
drain = block(s, 'fn drain_pool(')
drain = drain[drain.index('            if let Some(w)=existing.and_then'):drain.index('\n        });')]
code = r'''
#![allow(dead_code)]
use std::{cell::Cell,rc::Rc};
#[derive(Default)]struct State {visible:Cell<bool>,cached:Cell<bool>,max:Cell<bool>,fail:Cell<bool>}
#[derive(Clone)]struct Window(Rc<State>);
impl Window {
 fn show(&self)->Result<(),String>{if self.0.fail.get(){return Err("show refused".into())}self.0.cached.set(true);self.0.visible.set(true);Ok(())}
 fn hwnd(&self)->Result<Hwnd,String>{Ok(Hwnd(Rc::as_ptr(&self.0) as usize))}
 fn unminimize(&self)->Result<(),String>{Ok(())}
 fn set_focus(&self)->Result<(),String>{Ok(())}
 // Tao 0.37.2 set_maximized -> apply_diff: hidden cache suppresses maximize,
 // and every nonempty diff with VISIBLE false calls ShowWindow(SW_HIDE).
 fn toggle_maximize(&self){self.0.max.set(!self.0.max.get());self.0.visible.set(self.0.cached.get());}
}
struct Hwnd(usize);
struct App(Window);impl App{fn get_webview_window(&self,_:&str)->Option<Window>{Some(self.0.clone())}}
#[derive(Clone)]struct Trace;impl Trace{fn label(&self,_:&str)->Self{Self}fn phase(&self,_:&str,_:Option<bool>){}}
impl Window{fn label(&self)->&str{"editor-1"}}
fn mark(_:&str){}struct Opening{trace:Trace}
mod screen{use super::*;pub fn place_rect(w:usize,_:i32,_:i32,_:i32,_:i32,_:bool){unsafe{(*(w as *const State)).visible.set(true)}}}
fn ready(window:Window)->Result<(),String>{let(wl,wt,wr,wb,w,h)=(0,0,1000,800,800,640);let opening=Opening{trace:Trace};
__READY__
Ok(())}
fn reopen(app:&App)->Result<(),String>{let existing=Some("editor-1".to_string());let trace=Trace;
__EXISTING__
Err("no owner".into())}
fn deduplicate(app:&App)->bool{let existing=Some("editor-1".to_string());
__DRAIN__
}
fn window()->Window{Window(Rc::new(State::default()))}
#[test]fn ready_then_maximize_keeps_editor_visible(){let w=window();ready(w.clone()).unwrap();assert!(w.0.visible.get());w.toggle_maximize();assert!(w.0.visible.get(),"Agrandir hid an assigned editor: framework VISIBLE was false");}
#[test]fn restore_existing_hidden_owner_shows_before_success(){let w=window();reopen(&App(w.clone())).unwrap();assert!(w.0.visible.get(),"restore falsely succeeded on hidden owner; Quick would be consumed");}
#[test]fn queued_duplicate_existing_owner_is_shown(){let w=window();assert!(deduplicate(&App(w.clone())));assert!(w.0.visible.get(),"queued existing owner remains hidden");}
#[test]fn existing_show_refusal_is_not_success(){let w=window();w.0.fail.set(true);assert!(reopen(&App(w.clone())).is_err(),"show refusal consumed Quick as success");}
#[test]fn ready_show_refusal_is_reported(){let w=window();w.0.fail.set(true);assert!(ready(w).is_err());}
#[test]fn queued_show_refusal_is_not_deduplicated(){let w=window();w.0.fail.set(true);assert!(!deduplicate(&App(w)));}
'''.replace('__READY__', ready).replace('__EXISTING__', existing).replace('__DRAIN__', drain)
rs = OUT / 'visibility.rs'
exe = OUT / 'visibility.exe'
rs.write_text(code)
rows = []
for cmd in [['rustc', '--edition=2021', '--test', str(rs), '-o', str(exe)], [str(exe), '--nocapture']]:
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    rows.append(dict(command=cmd, exit=r.returncode, stdout=r.stdout, stderr=r.stderr))
    print(r.stdout, r.stderr, 'exit', r.returncode)
    if r.returncode:
        break
(OUT / 'results.json').write_text(json.dumps({'editor_sha256': hashlib.sha256(src).hexdigest(), 'boundaries_doubled': ['window API', 'OS visibility', 'Tao visibility cache transition; source checked 0.37.2'], 'runs': rows}, indent=2))
print('Evidence:', OUT)
raise SystemExit(rows[-1]['exit'])
