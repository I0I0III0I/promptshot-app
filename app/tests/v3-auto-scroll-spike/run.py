"""Offline only. python app/tests/v3-auto-scroll-spike/run.py [fresh-run-name]"""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import time

APP = Path(__file__).resolve().parents[2]
NAME = sys.argv[1] if len(sys.argv) > 1 else time.strftime('run-%Y%m%d-%H%M%S')
if not NAME or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_' for c in NAME):
    raise SystemExit('invalid fresh run name')
OUT = APP / 'tests/out/v3-auto-scroll-spike' / NAME
OUT.mkdir(parents=True, exist_ok=False)
SOURCES = [Path(__file__).resolve(), APP/'tests/v3-auto-scroll-spike/main.rs', APP/'tests/v3-auto-scroll-spike/auto.rs', APP/'src-tauri/src/scroll_stitch.rs']
def hashes():
    return {str(p.relative_to(APP)): hashlib.sha256(p.read_bytes()).hexdigest() for p in SOURCES}
manifest = {'before': hashes(), 'commands': [], 'desktop_used': False}
(OUT/'sources').mkdir()
for p in SOURCES:
    (OUT/'sources'/p.name).write_bytes(p.read_bytes())
def run(label, command):
    start = time.perf_counter()
    p = subprocess.run(command, cwd=APP, capture_output=True, text=True)
    (OUT/(label+'.stdout.txt')).write_text(p.stdout, encoding='utf-8')
    (OUT/(label+'.stderr.txt')).write_text(p.stderr, encoding='utf-8')
    manifest['commands'].append({'label':label, 'argv':command, 'exit':p.returncode, 'seconds':time.perf_counter()-start})
    (OUT/'receipt.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(label, 'exit', p.returncode)
    if p.returncode:
        print(p.stdout, p.stderr)
        raise SystemExit(p.returncode)
    return p.stdout
run('rustc-version',['rustc','--version'])
run('compile-tests',['rustc','--edition=2021','-O','--test',str(SOURCES[1]),'-o',str(OUT/'tests.exe')])
text = run('tests',[str(OUT/'tests.exe'),'--test-threads=1'])
print(text)
run('compile-demo',['rustc','--edition=2021','-O',str(SOURCES[1]),'-o',str(OUT/'demo.exe')])
text = run('demo',[str(OUT/'demo.exe'),str(OUT)])
metrics = [json.loads(line) for line in text.splitlines()]
(OUT/'metrics.json').write_text(json.dumps(metrics, indent=2), encoding='utf-8')
manifest['after'] = hashes()
manifest['source_unchanged_during_run'] = manifest['before'] == manifest['after']
assert manifest['source_unchanged_during_run']
manifest['artifact_sha256'] = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in OUT.glob('*.ppm')}
(OUT/'receipt.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
print(json.dumps(metrics, indent=2))
print('evidence:', OUT)
