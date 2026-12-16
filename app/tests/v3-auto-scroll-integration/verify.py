"""Source-only verification, no app launch or candidate build."""
from pathlib import Path
import subprocess,json,hashlib,sys
APP=Path(__file__).resolve().parents[2]
OUT=APP/'tests/out/v3-auto-scroll-integration/final3'
OUT.mkdir(exist_ok=False)
commands=[
 ['rustfmt','--edition','2021','src-tauri/src/scroll_capture.rs','src-tauri/src/scroll_auto.rs','src-tauri/src/scroll_clock.rs'],
 ['cargo','check','--offline','--locked','--manifest-path','src-tauri/Cargo.toml'],
 ['node','node_modules/typescript/bin/tsc','--noEmit'],
 ['node','node_modules/vitest/vitest.mjs','run','src/capture/ScrollCapture.test.tsx','src/capture/ScrollHorizontal.test.tsx','src/capture/ScrollRepeat.test.tsx'],
 ['rustc','--edition','2021','--test','tests/v3-auto-scroll-integration/main.rs','-o',str(OUT/'policy.exe')],
 [str(OUT/'policy.exe')],
 ['rustc','--edition','2021','--test','src-tauri/src/scroll_clock.rs','-o',str(OUT/'clock.exe')],
 [str(OUT/'clock.exe')],
 [sys.executable,'tests/v3-auto-scroll-integration/native_boundary.py'],
]
results=[]
for i,c in enumerate(commands):
 r=subprocess.run(c,cwd=APP,capture_output=True,text=True,encoding='utf-8',errors='replace')
 (OUT/f'{i:02d}.log').write_text(r.stdout+r.stderr,encoding='utf-8')
 results.append({'command':c,'exit':r.returncode,'log':f'{i:02d}.log'})
 print(i,r.returncode,flush=True)
files=['src-tauri/src/capture.rs','src-tauri/src/scroll_capture.rs','src-tauri/src/scroll_auto.rs','src-tauri/src/scroll_clock.rs','src/capture/api.ts','src/capture/ScrollCapture.tsx','src/capture/ScrollCapture.test.tsx','src/capture/ScrollHorizontal.test.tsx','src/capture/ScrollRepeat.test.tsx','tests/v3-auto-scroll-integration/main.rs','tests/v3-auto-scroll-integration/native_boundary.py']
(OUT/'receipt.json').write_text(json.dumps({'source_only':True,'commands':results,'sha256':{f:hashlib.sha256((APP/f).read_bytes()).hexdigest() for f in files}},indent=2),encoding='utf-8')
sys.exit(any(r['exit'] for r in results))
