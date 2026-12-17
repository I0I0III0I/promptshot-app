"""Exact product functions, OS/Tauri/codec/time doubled. No UI or release build."""
from pathlib import Path
import subprocess,json,hashlib,sys
APP=Path(__file__).resolve().parents[2]
OUT=APP/'tests/out/v3-auto-scroll-p1-fix';OUT.mkdir(parents=True,exist_ok=True)
phase=sys.argv[1] if len(sys.argv)>1 else 'green'
def extract(s,n):
 start=s.index('fn '+n+'(');opening=s.index('{',start);end=opening+1;depth=1
 while depth:
  depth+=(s[end]=='{')-(s[end]=='}');end+=1
 return s[start:end].replace('fn ','pub(super) fn ',1)
s=(APP/'src-tauri/src/scroll_capture.rs').read_text()
paths='\n'.join('#[path="'+(APP/'src-tauri/src'/f).as_posix()+'"] mod '+m+';' for f,m in [('scroll_auto.rs','auto'),('scroll_clock.rs','clock'),('scroll_stitch.rs','scroll_stitch')])
names=['is_current','gui','region','fail','process_sample','tick','stop','publish_ready','cancel','hide_hud','join_worker','worker_busy']
fixture=Path(__file__).with_name('p1_boundary.rs.in').read_text().replace('__PATHS__',paths).replace('__PRODUCT__','\n'.join(extract(s,n) for n in names))
rs=OUT/(phase+'-boundary.rs');rs.write_text(fixture)
commands=[]
def run(args,name):
 p=subprocess.run([str(a) for a in args],cwd=APP,capture_output=True,text=True,timeout=180)
 (OUT/name).write_text(p.stdout+p.stderr,encoding='utf-8');commands.append({'args':[str(a)for a in args],'exit':p.returncode,'log':name});print(name,p.returncode,p.stdout+p.stderr);return p.returncode
exe=OUT/(phase+'-boundary.exe')
c=run(['rustc','--edition=2021','--test',rs,'-o',exe],phase+'-compile.log')
r=run([exe,'--nocapture','--test-threads=1'],phase+'-tests.log') if c==0 else c
(OUT/(phase+'-receipt.json')).write_text(json.dumps({'native':False,'commands':commands,'sha256':{f:hashlib.sha256((APP/'src-tauri/src'/f).read_bytes()).hexdigest() for f in ['scroll_capture.rs','scroll_clock.rs','scroll_auto.rs','scroll_stitch.rs','scroll_codec.rs']}},indent=2))
sys.exit(r)
