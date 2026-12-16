"""Bounded owned-SYNTH-only launcher. No desktop/window capture APIs here.
Create suspended -> attest HANDLE/PID/FILETIME/image -> assign kill-on-close Job -> resume.
Cancellation: create CANCEL in the fresh campaign directory (exact owned HANDLE termination).
"""
import ctypes as C
from ctypes import wintypes as T
import hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
import _winapi
from oracle import analyze

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'tests/out/v2-window-alpha-spike'
EXE=OUT/'target/debug/v2-window-alpha-spike.exe'
k=C.WinDLL('kernel32',use_last_error=True); u=C.WinDLL('user32',use_last_error=True)
def bind(d,n,args,rest):
    f=getattr(d,n);f.argtypes=args;f.restype=rest;return f
H=T.HANDLE; D=T.DWORD; P=C.c_void_p; B=T.BOOL
close=bind(k,'CloseHandle',[H],B)
create_job=bind(k,'CreateJobObjectW',[P,T.LPCWSTR],H)
set_job=bind(k,'SetInformationJobObject',[H,C.c_int,P,D],B)
assign=bind(k,'AssignProcessToJobObject',[H,H],B)
terminate_job=bind(k,'TerminateJobObject',[H,T.UINT],B)
in_job=bind(k,'IsProcessInJob',[H,H,C.POINTER(B)],B)
query_job=bind(k,'QueryInformationJobObject',[H,C.c_int,P,D,C.POINTER(D)],B)
resume=bind(k,'ResumeThread',[H],D)
wait=bind(k,'WaitForSingleObject',[H,D],D)
terminate=bind(k,'TerminateProcess',[H,T.UINT],B)
times=bind(k,'GetProcessTimes',[H,C.POINTER(T.FILETIME),C.POINTER(T.FILETIME),C.POINTER(T.FILETIME),C.POINTER(T.FILETIME)],B)
image=bind(k,'QueryFullProcessImageNameW',[H,D,T.LPWSTR,C.POINTER(D)],B)
exitcode=bind(k,'GetExitCodeProcess',[H,C.POINTER(D)],B)
is_window=bind(u,'IsWindow',[H],B)
window_pid=bind(u,'GetWindowThreadProcessId',[H,C.POINTER(D)],D)
get_cursor=bind(u,'GetCursorPos',[C.POINTER(T.POINT)],B)
set_dpi=bind(u,'SetThreadDpiAwarenessContext',[P],P)
class BASIC(C.Structure):
    _fields_=[('PerProcessUserTimeLimit',C.c_int64),('PerJobUserTimeLimit',C.c_int64),('LimitFlags',D),('MinimumWorkingSetSize',C.c_size_t),('MaximumWorkingSetSize',C.c_size_t),('ActiveProcessLimit',D),('Affinity',C.c_size_t),('PriorityClass',D),('SchedulingClass',D)]
class IO(C.Structure):_fields_=[(n,C.c_uint64)for n in ('ReadOperationCount','WriteOperationCount','OtherOperationCount','ReadTransferCount','WriteTransferCount','OtherTransferCount')]
class EXT(C.Structure):_fields_=[('BasicLimitInformation',BASIC),('IoInfo',IO),('ProcessMemoryLimit',C.c_size_t),('JobMemoryLimit',C.c_size_t),('PeakProcessMemoryUsed',C.c_size_t),('PeakJobMemoryUsed',C.c_size_t)]
class ACCOUNT(C.Structure):_fields_=[(n,C.c_int64)for n in ('TotalUserTime','TotalKernelTime','ThisPeriodTotalUserTime','ThisPeriodTotalKernelTime')]+[(n,D)for n in ('TotalPageFaultCount','TotalProcesses','ActiveProcesses','TotalTerminatedProcesses')]
CB=C.WINFUNCTYPE(B,H,H,C.POINTER(T.RECT),T.LPARAM)
enum_mon=bind(u,'EnumDisplayMonitors',[H,C.POINTER(T.RECT),CB,T.LPARAM],B)
def ok(value):
    if not value:raise C.WinError(C.get_last_error())
    return value

def topology():
    rects=[]
    @CB
    def cb(mon,dc,rect,unused):
        r=rect.contents;rects.append([r.left,r.top,r.right,r.bottom]);return True
    ok(enum_mon(None,None,cb,0));return sorted(rects)
def cursor():
    p=T.POINT();ok(get_cursor(C.byref(p)));return [p.x,p.y]
def identity(handle):
    fs=[T.FILETIME()for _ in range(4)];ok(times(handle,*[C.byref(f)for f in fs]));n=D(32768);buf=C.create_unicode_buffer(n.value);ok(image(handle,0,buf,C.byref(n)))
    return {'creation_filetime':fs[0].dwLowDateTime+(fs[0].dwHighDateTime<<32),'image':buf.value}
def job_counts(job):
    a=ACCOUNT();ok(query_job(job,1,C.byref(a),C.sizeof(a),None));return {n:getattr(a,n)for n in ('TotalProcesses','ActiveProcesses','TotalTerminatedProcesses')}
def dump(path,value):path.write_text(json.dumps(value,indent=2),encoding='utf-8')
def main():
    OUT.mkdir(parents=True,exist_ok=True)
    prior=ok(set_dpi(P(-4)))
    try:before=topology();start_cursor=cursor()
    finally:ok(set_dpi(prior))
    candidates=[r for r in before if r[2]-r[0]>=288 and r[3]-r[1]>=192]
    if not candidates:raise RuntimeError('No monitor can contain fully owned SYNTH area')
    chosen=next((r for r in candidates if r[0]<-288 or r[1]<-192),candidates[0]);xy=[chosen[0]+48,chosen[1]+48]
    preflight={'python':sys.executable,'exe':str(EXE),'exe_sha256':hashlib.sha256(EXE.read_bytes()).hexdigest(),'topology':before,'origin':xy,'negative_placement_available':any(r[0]<-288 or r[1]<-192 for r in candidates),'ctypes_sizes':{'EXT':C.sizeof(EXT),'ACCOUNT':C.sizeof(ACCOUNT)},'screen_pixels_read':False}
    if '--preflight' in sys.argv:print(json.dumps(preflight,indent=2));return
    campaign=OUT/(sys.argv[1] if len(sys.argv)>1 else 'campaign-01')
    if campaign.parent!=OUT or campaign.exists():raise RuntimeError('Fresh direct campaign leaf required')
    campaign.mkdir();dump(campaign/'preflight.json',preflight)
    receipt={'status':'FAILED','before_topology':before,'before_cursor':start_cursor,'cursor_moved_by_harness':False,'display_changes_by_harness':False}
    ph=th=job=None;log=None;null=None
    try:
        job=ok(create_job(None,None));limits=EXT();limits.BasicLimitInformation.LimitFlags=0x2000;ok(set_job(job,9,C.byref(limits),C.sizeof(limits)))
        log=open(campaign/'native.log','wb',buffering=0);null=open(os.devnull,'rb')
        import msvcrt
        lh=msvcrt.get_osfhandle(log.fileno());nh=msvcrt.get_osfhandle(null.fileno());os.set_handle_inheritable(lh,True);os.set_handle_inheritable(nh,True)
        si=subprocess.STARTUPINFO();si.dwFlags=subprocess.STARTF_USESTDHANDLES;si.hStdOutput=lh;si.hStdError=lh;si.hStdInput=nh;si.lpAttributeList={'handle_list':[lh,nh]}
        env=os.environ.copy();private=str(OUT/'private-temp');env.update(TEMP=private,TMP=private)
        ph,th,pid,tid=_winapi.CreateProcess(str(EXE),subprocess.list2cmdline([str(EXE),str(campaign),*map(str,xy)]),None,None,True,0x4|0x08000000|0x400,env,str(campaign),si)
        receipt.update(pid=pid,tid=tid,process_handle=ph,thread_handle=th,job_handle=int(job),identity=identity(ph))
        if Path(receipt['identity']['image']).resolve()!=EXE.resolve():raise RuntimeError('image mismatch')
        ok(assign(job,ph));member=B();ok(in_job(ph,job,C.byref(member)));assert member.value
        receipt['job_before_resume']=job_counts(job);receipt['assigned_before_resume']=True;dump(campaign/'custody-start.json',receipt)
        if resume(th)==0xffffffff:raise C.WinError(C.get_last_error())
        ok(close(th));th=None;receipt['thread_handle_closed']=True
        deadline=time.monotonic()+22
        while wait(ph,100)==258:
            if (campaign/'CANCEL').exists():receipt['cancelled']=True;break
            if time.monotonic()>deadline:receipt['timeout_22s']=True;break
        if wait(ph,0)!=0:ok(terminate(ph,0xE001));receipt['exact_handle_terminated']=True
        receipt['original_handle_exit_wait']=wait(ph,5000)
        code=D();ok(exitcode(ph,C.byref(code)));receipt['exit_code']=code.value
        fs=[T.FILETIME()for _ in range(4)];ok(times(ph,*[C.byref(f)for f in fs]));receipt['creation_filetime_after_exit']=fs[0].dwLowDateTime+(fs[0].dwHighDateTime<<32);receipt['same_creation_filetime']=receipt['creation_filetime_after_exit']==receipt['identity']['creation_filetime']
        receipt['job_after_exit']=job_counts(job)
        text=(campaign/'native.log').read_text(errors='replace')
        hwnds=[int(v)for v in re.findall(r'^HWND role=\S+ handle=(\d+)',text,re.M)]
        receipt['owned_hwnds']=hwnds;receipt['hwnd_absent_after_exit']={str(h):not bool(is_window(h)) for h in hwnds}
        result={}
        for label in ('baseline','occluded'):
            raw=campaign/f'{label}.bgra';san=campaign/f'{label}.sanitized.rgba'
            if raw.exists() and san.exists():result[label]=analyze(raw.read_bytes(),san.read_bytes(),label=='occluded')
            else:result[label]={'pass':False,'reason':'acquisition not reached or failed'}
        result['native_exit_code']=code.value
        result['status']='PASS' if code.value==0 and all(result[x]['pass']for x in ('baseline','occluded')) else 'FAILED'
        dump(campaign/'oracle.json',result)
        receipt['status']=result['status']
    except BaseException as e:receipt['exception']=repr(e)
    finally:
        if ph and wait(ph,0)!=0:
            receipt['finally_terminate']=bool(terminate(ph,0xE002));receipt['finally_exit_wait']=wait(ph,5000)
        if job:
            end=time.monotonic()+2
            while job_counts(job)['ActiveProcesses'] and time.monotonic()<end:time.sleep(.05)
            receipt['job_before_close']=job_counts(job)
            if receipt['job_before_close']['ActiveProcesses']:
                receipt['owned_job_terminate_ok']=bool(terminate_job(job,0xE003))
                end=time.monotonic()+3
                while job_counts(job)['ActiveProcesses'] and time.monotonic()<end:time.sleep(.05)
            receipt['job_verified_final']=job_counts(job)
        for label,h in [('thread',th),('process',ph),('job',job)]:
            if h:receipt[label+'_close_ok']=bool(close(h))
        if log:log.close()
        if null:null.close()
        prior=ok(set_dpi(P(-4)))
        try:receipt['after_topology']=topology();receipt['after_cursor']=cursor()
        finally:ok(set_dpi(prior))
        receipt['topology_unchanged']=receipt['after_topology']==before
        receipt['cursor_unchanged']=receipt['after_cursor']==start_cursor
        receipt['cleanup_verified']=receipt.get('original_handle_exit_wait')==0 and receipt.get('job_verified_final',{}).get('ActiveProcesses')==0 and all(receipt.get('hwnd_absent_after_exit',{}).values()) and all(receipt.get(k) for k in ('process_close_ok','job_close_ok','thread_handle_closed'))
        if not receipt['cleanup_verified'] or not receipt['topology_unchanged']:receipt['status']='FAILED'
        dump(campaign/'custody-final.json',receipt)
    print(json.dumps(receipt,indent=2));print((campaign/'native.log').read_text(errors='replace'))
    if (campaign/'oracle.json').exists():print((campaign/'oracle.json').read_text())
    if receipt['status']!='PASS':sys.exit(1)
if __name__=='__main__':main()
