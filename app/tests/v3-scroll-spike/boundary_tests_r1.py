"""Real Windows IO/owned child tests; no Tk, capture, activation or input."""
import ctypes as C
import gc
import json
from pathlib import Path
import subprocess
import sys
import threading
import time
import traceback
from state_protocol import publish_state, read_state, close_popen
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from native_window_owner import Win32, launch_owned
out=HERE.parent/'out/v3-scroll-spike/r1-boundaries'
out.mkdir(exist_ok=False)
results={}
k=C.WinDLL('kernel32',use_last_error=True)
k.CreateFileW.argtypes=[C.c_wchar_p,C.c_uint,C.c_uint,C.c_void_p,C.c_uint,C.c_uint,C.c_void_p]
k.CreateFileW.restype=C.c_void_p
k.CloseHandle.argtypes=[C.c_void_p];k.CloseHandle.restype=C.c_int
def lock(path):
    h=k.CreateFileW(str(path),0x80000000,0,None,3,0,None)
    assert h != C.c_void_p(-1).value, C.get_last_error()
    return h
try:
    # Reproduce a mechanism, NOT the unobserved historical lock holder.
    old=out/'old';old.mkdir();(old/'state.json').write_text('{"n":0}')
    h=lock(old/'state.json')
    try:
        try:(old/'state.json').read_text();raise AssertionError('expected sharing denial')
        except PermissionError as e:results['old_read_sharing_denial']=repr(e)
        (old/'state.tmp').write_text('{"n":1}')
        try:(old/'state.tmp').replace(old/'state.json');raise AssertionError('expected replacement denial')
        except PermissionError as e:results['old_replace_sharing_denial']=repr(e)
    finally:k.CloseHandle(h)
    d=out/'snapshots';d.mkdir()
    (d/'state-999999.tmp').write_text('{unfinished')
    try:read_state(d,timeout=.03);raise AssertionError('temporary file admitted')
    except TimeoutError:results['unpublished_temp_ignored']='PASS'
    publish_state(d,{'n':0},0)
    h=lock(d/'state-000000.json')
    try:
        publish_state(d,{'n':1},1)
        assert read_state(d)=={'n':1}
        results['publish_while_prior_snapshot_locked']='PASS'
    finally:k.CloseHandle(h)
    h=lock(d/'state-000001.json');events=[]
    thread=threading.Thread(target=lambda:(time.sleep(.06),k.CloseHandle(h)))
    thread.start();assert read_state(d,events,timeout=.5)=={'n':1};thread.join()
    assert any(e['event']=='state_unavailable' for e in events)
    results['transient_read_denial']=events
    h=lock(d/'state-000001.json');events=[];t=time.perf_counter()
    try:
        try:read_state(d,events,timeout=.05);raise AssertionError('unbounded lock accepted')
        except TimeoutError:results['permanent_denial_bounded']={'elapsed_ms':(time.perf_counter()-t)*1000,'observations':events}
    finally:k.CloseHandle(h)
    failures=[]
    def writer():
        try:
            for i in range(2,202):publish_state(d,{'n':i,'payload':'x'*2048},i)
        except BaseException:failures.append(traceback.format_exc())
    thread=threading.Thread(target=writer);thread.start();reads=0
    while thread.is_alive():
        value=read_state(d);assert isinstance(value['n'],int);reads+=1
    thread.join();assert not failures;assert read_state(d)['n']==201
    results['concurrent_io']={'publications':200,'complete_reads':reads,'failures':failures}
    for mode in ['natural','forced']:
        api=Win32()
        def popen(argv,**kw):
            return subprocess.Popen([sys.executable,'-B','-c','pass' if mode=='natural' else 'import time; time.sleep(60)'],**kw)
        owner,p=launch_owned(api,sys.executable,popen=popen)
        if mode=='natural':p.wait(timeout=3)
        proof=owner.cleanup()
        code=close_popen(p);assert p.returncode is not None;assert api.job_active(owner.job)==0
        for handle in reversed(list(api.owned)):api.close(handle)
        del p;gc.collect()
        results['cleanup_'+mode]={'proof':proof,'returncode':code,'remaining_api_handles':len(api.owned)}
    results['status']='PASS'
except BaseException:
    results['status']='FAIL';results['traceback']=traceback.format_exc()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results,indent=2));sys.exit(0 if results['status']=='PASS' else 1)
