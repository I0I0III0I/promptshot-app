"""Fresh, source-bound SYNTH evidence; never launches native app or reads user pixels."""
from pathlib import Path
import sys, subprocess, hashlib, json
APP=Path(__file__).resolve().parents[2]
phase=sys.argv[1]
OUT=APP/'tests/out/v3-i06-scroll-failure'/phase
OUT.mkdir(parents=True,exist_ok=False)
SRC=APP/'src-tauri/src'
names=['scroll_auto.rs','scroll_capture.rs','scroll_stitch.rs','scroll_clock.rs','scroll_codec.rs','scroll_gdi.rs']
hashes={name:hashlib.sha256((SRC/name).read_bytes()).hexdigest() for name in names}
for name in names:(OUT/name).write_bytes((SRC/name).read_bytes())
s=(SRC/'scroll_capture.rs').read_text(encoding='utf-8')
def extract(s,n):
    start=s.index('fn '+n+'(');opening=s.index('{',start);end=opening+1;depth=1
    while depth:
        depth+=(s[end]=='{')-(s[end]=='}');end+=1
    return s[start:end]
paths='\n'.join('#[path="'+(OUT/f).as_posix()+'"] mod '+m+';' for f,m in [('scroll_auto.rs','auto'),('scroll_stitch.rs','scroll_stitch')])
fixture=Path(__file__).with_name('i06_failure.rs.in').read_text(encoding='utf-8').replace('__PATHS__',paths).replace('__PROCESS__',extract(s,'process_sample'))
rs=OUT/'failure.rs';rs.write_text(fixture,encoding='utf-8')
commands=[]
def run(args,name):
    p=subprocess.run([str(a)for a in args],cwd=APP,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=180)
    (OUT/name).write_text(p.stdout+p.stderr,encoding='utf-8')
    commands.append({'args':[str(a)for a in args],'exit':p.returncode,'log':name})
    print(name,p.returncode,p.stdout+p.stderr);return p.returncode
exe=OUT/'failure.exe'
c=run(['rustc','--edition=2021','--test',rs,'-o',exe],'compile.log')
r=run([exe,'--nocapture','--test-threads=1'],'tests.log')if c==0 else c
(OUT/'receipt.json').write_text(json.dumps({'native':False,'private_capture_read':False,'sha256':hashes,'commands':commands},indent=2),encoding='utf-8')
sys.exit(r)
