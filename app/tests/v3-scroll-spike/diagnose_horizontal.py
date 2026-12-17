"""One owned HWHEEL diagnostic; no screen capture, no stitcher."""
import ctypes as C, json, subprocess, sys, time, traceback
from pathlib import Path
from probe import H, Win32, launch_owned, read_state, close_popen, HERE
out=HERE.parent/'out/v3-horizontal-01/callback-diagnostic'
out.mkdir(parents=True,exist_ok=False)
r={'status':'FAIL','capture':False,'command':sys.argv}
a=Win32();u=a.u;owner=None;p=None;saved=H.cursor();point=None
log=(out/'target.stderr.txt').open('w')
try:
 def popen(argv,**kw):
  kw['stderr']=log
  return subprocess.Popen([sys.executable,'-B',str(HERE/'target.py'),str(out),'horizontal','--content'],**kw)
 owner,p=launch_owned(a,sys.executable,popen=popen)
 s=read_state(out,timeout=5);hwnd=s['hwnd'];rect=s['screen'];owner.attest(hwnd)
 assert s['pid']==p.pid and rect[2:]==[640,480] and s['offset']==0
 u.GetAncestor.argtypes=[C.c_void_p,C.c_uint];u.GetAncestor.restype=C.c_void_p
 u.WindowFromPoint.argtypes=[H.wintypes.POINT];u.WindowFromPoint.restype=C.c_void_p
 point=(rect[0]+320,rect[1]+240)
 def guard(foreground=True):
  owner.attest(hwnd)
  assert u.GetAncestor(u.WindowFromPoint(H.wintypes.POINT(*point)),2)==hwnd
  if foreground:assert a.front()==hwnd
 u.SetForegroundWindow(hwnd);time.sleep(.1);guard(False)
 assert H.place(*point,lambda s:time.sleep(s));guard(False)
 H.button(H.DOWN);H.button(H.UP);time.sleep(.08);guard()
 inp=H.INPUT(type=0,mi=H.MOUSEINPUT(0,0,120,0x1000,0,None))
 r['sendinput_return']=u.SendInput(1,C.byref(inp),C.sizeof(H.INPUT));assert r['sendinput_return']==1
 deadline=time.perf_counter()+3
 while time.perf_counter()<deadline:
  assert p.poll() is None,'target exited'
  s=read_state(out)
  if s['events']:break
  time.sleep(.01)
 e=s['events'][-1];r['state']=s
 assert s['offset']==240 and e['kind']=='WM_MOUSEHWHEEL' and e['native_message']==0x20e and e['delta']==120
 assert e['received_thread']==e['gui_thread']==e['applied_thread']
 r['identity']=owner.proof;r['status']='PASS'
except BaseException:
 r['traceback']=traceback.format_exc()
finally:
 if point is not None and H.cursor()==point:u.SetCursorPos(*saved)
 r['cursor_restored']=H.cursor()==saved
 if owner:
  try:
   if a.alive(owner.root):
    if 'hwnd' in locals():owner.attest(hwnd);a.post_close(hwnd)
    try:p.wait(timeout=3)
    except subprocess.TimeoutExpired:pass
   r['cleanup']=owner.cleanup();r['cleanup']['popen_returncode']=close_popen(p)
   r['cleanup']['owned_visible_hwnds']=[h for h in a.windows() if a.window(h)[0]==p.pid]
   assert a.job_active(owner.job)==0 and not r['cleanup']['owned_visible_hwnds']
  except BaseException:
   r['cleanup_error']=traceback.format_exc();r['status']='FAIL'
  finally:
   for h in reversed(list(a.owned)):a.close(h)
 log.close()
 (out/'report.json').write_text(json.dumps(r,indent=2))
print(json.dumps(r,indent=2))
sys.exit(0 if r['status']=='PASS' else 1)
