import sys, importlib, pathlib, hashlib, json, subprocess, time
ROOT=pathlib.Path(__file__).resolve().parents[3]
OUT=ROOT/'app/tests/out/v3-scroll-spike'
OUT.mkdir(parents=True,exist_ok=True)
print('python',sys.executable,sys.version)
for name in ['tkinter','PIL','numpy']:
 m=importlib.import_module(name); print(name,getattr(m,'__version__','stdlib'))
for exe in ['rustc','cargo']:
 p=subprocess.run([exe,'--version'],capture_output=True,text=True); print(p.stdout,p.stderr)
paths=['C:/Users/<utilisateur>/AGENTS.md','C:/Users/<utilisateur>/Documents/AGENTS.md',str(ROOT/'AGENTS.md'),str(ROOT/'app/AGENTS.md')]
for p in paths:
 q=pathlib.Path(p)
 if q.exists(): print('RULE',p,q.read_text())
files=['app/src-tauri/src/lib.rs','app/src-tauri/src/quick.rs','app/src/main.tsx','app/src/route.ts','app/tests/capture_harness.py','app/tests/native_window_owner.py']
data={'time':time.time(),'python':sys.executable,'hashes':{f:hashlib.sha256((ROOT/f).read_bytes()).hexdigest() for f in files}}
(OUT/'preflight.json').write_text(json.dumps(data,indent=2))
print(json.dumps(data,indent=2))
