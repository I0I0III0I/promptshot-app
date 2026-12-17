from pathlib import Path
import subprocess,json,hashlib,time
APP=Path(__file__).resolve().parents[2];OUT=APP/'tests/out/v3-auto-scroll-p1-fix'
commands=[]
def run(args,log,cwd=APP):
 t=time.monotonic();p=subprocess.run([str(x)for x in args],cwd=cwd,capture_output=True,text=True,timeout=300)
 (OUT/log).write_text(p.stdout+p.stderr,encoding='utf-8');commands.append({'args':[str(x)for x in args],'cwd':str(cwd),'exit':p.returncode,'seconds':time.monotonic()-t,'log':log});print(log,p.returncode,p.stdout+p.stderr);return p.returncode
run(['cargo','check','--offline'],'cargo-check.log',APP/'src-tauri')
run(['node','node_modules/typescript/bin/tsc','--noEmit'],'tsc.log')
exe=OUT/'policy.exe'
if run(['rustc','--edition=2021','--test','tests/v3-auto-scroll-integration/main.rs','-o',exe],'policy-compile.log')==0:run([exe,'--nocapture'],'policy.log')
# Relocate the existing start/stop/cancel/join corpus; leave historical outputs untouched.
s=(APP/'tests/v3-auto-scroll-integration/native_boundary.py').read_text()
s=s.replace("APP=Path(__file__).resolve().parents[2]",'APP=Path('+repr(str(APP))+')').replace("OUT=APP/'tests/out/v3-auto-scroll-integration'",'OUT=Path('+repr(str(OUT))+')')
for f in ['scroll_auto.rs','scroll_stitch.rs','scroll_clock.rs']:
 s=s.replace('../../../src-tauri/src/'+f,(APP/'src-tauri/src'/f).as_posix())
runner=OUT/'original_boundary_replay.py';runner.write_text(s)
run(['python',runner],'original-boundary.log')
# Existing codec, existing debug PNG dependency: no release/performance certification.
s=(APP/'tests/out/v3-auto-scroll-review/codec_probe.rs').read_text();rs=OUT/'codec_probe.rs';rs.write_text(s)
lib=json.loads((APP/'tests/out/v3-auto-scroll-review/receipt.json').read_text())['codec_available_rlibs'][0]
exe=OUT/'codec_probe.exe'
if run(['rustc','--edition=2021',rs,'--extern','png='+lib,'-L','dependency='+str(Path(lib).parent),'-o',exe],'codec-compile.log')==0:run([exe],'codec.log')
(OUT/'checks-receipt.json').write_text(json.dumps({'native':False,'commands':commands,'png_rlib':lib,'sha256':{f:hashlib.sha256((APP/f).read_bytes()).hexdigest() for f in ['src-tauri/src/scroll_capture.rs','src-tauri/src/scroll_clock.rs','src-tauri/src/scroll_auto.rs','src-tauri/src/scroll_codec.rs']}},indent=2))
raise SystemExit(int(any(c['exit'] for c in commands)))
