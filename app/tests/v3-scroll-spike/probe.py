"""S00 native capture -> exact Rust overlap -> independent full-pixel oracle.
No product launch; no capture_harness.main; no foreign HWND input.
"""
import argparse, ctypes as C, json, subprocess, sys, time, traceback, hashlib, re
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
import capture_harness as H
from native_window_owner import Win32, launch_owned
import numpy as np
from PIL import Image
from state_protocol import read_state, close_popen
OUTROOT=HERE.parent/'out/v3-scroll-spike'
CLI=OUTROOT/'stitch-cli-final.exe'

def oracle(w,h):
 # Independent implementation: broadcast channel coordinates, not fixture helper.
 x=np.arange(w,dtype=np.uint16);y=np.arange(h,dtype=np.uint16)
 a=np.empty((h,w,3),dtype=np.uint8)
 a[:,:,0]=x%256; a[:,:,1]=y[:,None]%256
 a[:,:,2]=(x//256)[None,:]+16*(y//256)[:,None]
 return a

def native(args):
 output_root=HERE.parent/'out/v3-scroll-content' if args.content else OUTROOT
 out=Path(args.out).resolve()
 horizontal_root=(HERE.parent/'out/v3-horizontal-01').resolve()
 assert out.is_relative_to(output_root.resolve()) or (args.content and args.axis=='horizontal' and out.is_relative_to(horizontal_root)), 'output outside exclusive scope'
 out.mkdir(parents=True,exist_ok=False)
 api=Win32(); owner=None; process=None; saved=H.cursor(); intended=None; target_log=None
 report={'axis':args.axis,'status':'FAIL','steps':[],'command':sys.argv,'memory':'NON MESURÉ','capture':'GDI visible / capture_harness.screen_truth','started_ns':time.perf_counter_ns()}
 report['availability']=[]
 for name in ['probe.py','target.py','state_protocol.py','stitch_cli.rs']:
  (out/name).write_bytes((HERE/name).read_bytes())
 (out/'scroll_stitch.rs').write_bytes((HERE.parents[1]/'src-tauri/src/scroll_stitch.rs').read_bytes())
 U=api.u
 U.GetAncestor.argtypes=[C.c_void_p,C.c_uint];U.GetAncestor.restype=C.c_void_p
 U.WindowFromPoint.argtypes=[H.wintypes.POINT];U.WindowFromPoint.restype=C.c_void_p
 deadline=time.perf_counter()+args.timeout_s
 def wait_state():
  while time.perf_counter()<deadline:
   try:return read_state(out,report['availability'],timeout=min(1,max(.01,deadline-time.perf_counter())))
   except TimeoutError:
    if process.poll() is not None:raise RuntimeError('target exited before readiness')
  raise TimeoutError('target readiness')
 def attest(hwnd,rect,foreground=True):
  owner.attest(hwnd)
  if foreground:assert api.front()==hwnd,'owned target is not foreground'
  x,y,w,h=rect
  for px,py in [(x,y),(x+w-1,y),(x,y+h-1),(x+w-1,y+h-1),(x+w//2,y+h//2)]:
   hit=U.WindowFromPoint(H.wintypes.POINT(px,py))
   hit_root=U.GetAncestor(hit,2)
   if hit_root!=hwnd:
    report['guard_failure']={'point':[px,py],'expected_root':hwnd,'observed_hwnd':hit,'observed_root':hit_root,'foreground':api.front()}
    raise AssertionError('target occluded at capture/input guard')
 def snap(hwnd,rect):
  attest(hwnd,rect)
  return H.screen_truth(*rect)
 try:
  target_log=(out/'target.stderr.txt').open('w')
  def popen(_argv,**kw):
   kw['stderr']=target_log
   return subprocess.Popen([sys.executable,'-B',str(HERE/'target.py'),str(out),args.axis,*(['--content'] if args.content else [])],**kw)
  owner,process=launch_owned(api,sys.executable,popen=popen)
  state=wait_state();hwnd=state['hwnd'];rect=state['screen']
  assert state['pid']==process.pid
  assert rect[2:]==[640,480],f'physical viewport mismatch {rect}'
  if args.content:
   U.GetClientRect.argtypes=[C.c_void_p,C.POINTER(H.wintypes.RECT)]
   U.ClientToScreen.argtypes=[C.c_void_p,C.POINTER(H.wintypes.POINT)]
   def physical_client(handle):
    box=H.wintypes.RECT();origin=H.wintypes.POINT(0,0)
    assert U.GetClientRect(handle,C.byref(box));assert U.ClientToScreen(handle,C.byref(origin))
    return [origin.x,origin.y,box.right-box.left,box.bottom-box.top]
   canvas_rect=physical_client(state['canvas']);root_rect=physical_client(hwnd)
   margins=[canvas_rect[0]-root_rect[0],canvas_rect[1]-root_rect[1],root_rect[0]+root_rect[2]-canvas_rect[0]-canvas_rect[2],root_rect[1]+root_rect[3]-canvas_rect[1]-canvas_rect[3]]
   report['physical_client']={'canvas':canvas_rect,'root':root_rect,'margins_ltrb':margins,'method':'GetClientRect + ClientToScreen; per-monitor DPI aware v2'}
   assert canvas_rect==rect and root_rect[2:]==[704,544] and margins==[32,32,32,32], 'content physical geometry mismatch'
  owner.attest(hwnd);report['identity']=owner.proof;report['rect']=rect
  activation_return=U.SetForegroundWindow(hwnd);time.sleep(.1)
  intended=(rect[0]+320,rect[1]+240)
  hit=U.WindowFromPoint(H.wintypes.POINT(*intended));hit_root=U.GetAncestor(hit,2)
  report['activation']={'return':bool(activation_return),'target':hwnd,'foreground_before_owned_click':api.front(),'point':list(intended),'observed_hwnd':hit,'observed_root':hit_root}
  attest(hwnd,rect,foreground=False)
  assert H.place(*intended,lambda s:time.sleep(s))
  # Activation click is allowed only on identity + hit-tested owned client.
  attest(hwnd,rect,foreground=False);H.button(H.DOWN);H.button(H.UP);time.sleep(.08);attest(hwnd,rect)
  report['identity']=owner.proof;report['rect']=rect
  first=snap(hwnd,rect);frames=[first];paths=[]
  def retain(frame,i):
   p=out/f'frame-{i:02}.rgb';p.write_bytes(frame.tobytes());Image.fromarray(frame).save(out/f'frame-{i:02}.png');paths.append(str(p))
  retain(first,0);known=oracle(state['width'],state['height']);Image.fromarray(known).save(out/'oracle.png')
  report['initial_comparison']={'oracle_offset':state['offset'],'compared_pixels':640*480,'bad_pixels':int(np.count_nonzero(np.any(first!=known[:480,:640],axis=2)))}
  assert np.array_equal(first,known[:480,:640]),'initial acquisition is not exact synthetic viewport'
  initial=state['offset']; assert initial==0
  no_motion=0
  for step in range(1,args.max_steps+1):
   if time.perf_counter()>deadline:raise TimeoutError('campaign')
   attest(hwnd,rect);before=read_state(out,report['availability']);t=time.perf_counter_ns()
   inp=H.INPUT(type=0,mi=H.MOUSEINPUT(0,0,(-120 if args.axis=='vertical' else 120)&0xffffffff,0x800 if args.axis=='vertical' else 0x1000,0,None))
   sent=U.SendInput(1,C.byref(inp),C.sizeof(H.INPUT));assert sent==1
   previous=frames[-1];last=previous;stable_since=None;changed=False; samples=0
   while (time.perf_counter_ns()-t)<1_200_000_000:
    time.sleep(.025);current=snap(hwnd,rect);samples+=1
    changed=changed or not np.array_equal(current,previous)
    if np.array_equal(current,last):
     if stable_since is None:stable_since=time.perf_counter_ns()
    else:stable_since=None
    last=current
    if changed and stable_since and time.perf_counter_ns()-stable_since>=80_000_000:break
   elapsed=(time.perf_counter_ns()-t)/1e6
   # Preserve the physical evidence BEFORE stability/state/oracle assertions.
   retain(last,step)
   if changed and (not stable_since or time.perf_counter_ns()-stable_since<80_000_000):raise RuntimeError('no stable frame')
   after=read_state(out,report['availability']);off=after['offset']
   expected=known[off:off+480,:] if args.axis=='vertical' else known[:,off:off+640]
   bad=int(np.count_nonzero(np.any(last!=expected,axis=2)))
   record={'step':step,'input_sent':sent,'offset_before_oracle':before['offset'],'offset_after_oracle':off,'changed_pixels':int(np.count_nonzero(np.any(last!=previous,axis=2))),'input_to_stability_ms':elapsed if changed else None,'no_motion_observation_ms':elapsed if not changed else None,'samples':samples,'frame_oracle_bad_pixels':bad,'target_event':after['events'][-1] if after['events'] else None,'observed_state':'MOVED' if changed else 'NO_MOTION_UNKNOWN'}
   report['steps'].append(record);(out/'partial.json').write_text(json.dumps(report,indent=2))
   assert bad==0,'acquisition mismatch'
   frames.append(last)
   no_motion=0 if changed else no_motion+1
   if no_motion>=2:break
  # Stitcher is a separate process: receives axis/dimensions and RGB paths ONLY.
  cmd=[str(CLI),args.axis,'640','480',str(out/'result.rgb'),*paths]
  report['stitch_command']=cmd;t=time.perf_counter_ns()
  r=subprocess.run(cmd,capture_output=True,text=True,timeout=15)
  report['stitch_returncode']=r.returncode
  report['stitch_wall_ms']=(time.perf_counter_ns()-t)/1e6
  (out/'stitch.stdout.txt').write_text(r.stdout);(out/'stitch.stderr.txt').write_text(r.stderr)
  assert r.returncode==0,r.stderr
  result_size=re.search(r'result=(\d+)x(\d+)',r.stdout);rw,rh=map(int,result_size.groups())
  result=np.frombuffer((out/'result.rgb').read_bytes(),np.uint8).reshape(rh,rw,3)
  t=time.perf_counter_ns();Image.fromarray(result).save(out/'result.png');report['encode_ms']=(time.perf_counter_ns()-t)/1e6
  assert (out/'result.png').stat().st_size<=8*1024*1024,'PNG > historical bound'
  assert result.shape==known.shape,f'dimensions {result.shape} != {known.shape}'
  diff=np.any(result!=known,axis=2);Image.fromarray((diff*255).astype(np.uint8)).save(out/'diff.png')
  report['comparison']={'dimensions':[rw,rh],'compared_pixels':int(diff.size),'bad_pixels':int(diff.sum()),'full_rgb_byte_equal':result.tobytes()==known.tobytes(),'png_bytes':(out/'result.png').stat().st_size}
  inferred=[int(x) for x in re.findall(r'progress=Moved\((\d+)\)',r.stdout)]
  oracle_deltas=[s['offset_after_oracle']-s['offset_before_oracle'] for s in report['steps'] if s['offset_after_oracle']!=s['offset_before_oracle']]
  report['inferred_shifts']=inferred;report['oracle_deltas']=oracle_deltas
  assert inferred==oracle_deltas;assert not diff.any();assert no_motion>=2
  report['terminal']='ExplicitCallerStop; oracle verifies SYNTH end only; core NO_MOTION_UNKNOWN never certain end'
  report['status']='PASS'
 except BaseException as e:
  report['error']=repr(e);report['traceback']=traceback.format_exc()
 finally:
  if intended is not None:
   if H.cursor()==intended:
    U.SetCursorPos(*saved);report['cursor_restored']=H.cursor()==saved
   else:report['cursor_restored']='NOT MOVED: concurrent cursor change'
  if owner:
   try:
    if api.alive(owner.root):
     if 'hwnd' in locals():owner.attest(hwnd);api.post_close(hwnd)
     try:process.wait(timeout=3)
     except subprocess.TimeoutExpired:pass
    report['cleanup']=owner.cleanup()
    report['cleanup']['popen_returncode']=close_popen(process)
    report['cleanup']['owned_visible_hwnds']=[h for h in api.windows() if api.window(h)[0]==process.pid]
    assert not report['cleanup']['owned_visible_hwnds']
    assert api.job_active(owner.job)==0
   except BaseException as e:report['cleanup_error']=repr(e);report['status']='FAIL'
   finally:
    for handle in reversed(list(api.owned)):api.close(handle)
  if target_log:target_log.close()
  report['elapsed_ms']=(time.perf_counter_ns()-report['started_ns'])/1e6
  pins=[HERE/'probe.py',HERE/'target.py',HERE/'state_protocol.py',HERE/'stitch_cli.rs',HERE.parents[1]/'src-tauri/src/scroll_stitch.rs',CLI]
  report['hashes']={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in pins}
  (out/'report.json').write_text(json.dumps(report,indent=2))
 print(json.dumps(report,indent=2));return 0 if report['status']=='PASS' else 1

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--armed',action='store_true');p.add_argument('--offline-selftest',action='store_true');p.add_argument('--axis',choices=['vertical','horizontal'],default='vertical');p.add_argument('--out');p.add_argument('--timeout-s',type=int,default=60);p.add_argument('--max-steps',type=int,default=12)
 p.add_argument('--content',action='store_true',help='S01-P: fixed 32px inner margin; exact full canvas')
 args=p.parse_args()
 if args.offline_selftest:
  assert np.array_equal(oracle(640,1800),H.pattern(0,0,640,1800));assert np.array_equal(oracle(1800,480),H.pattern(0,0,1800,480));print('PASS independent oracle equals fixture; native NOT run');sys.exit(0)
 if not args.armed or not args.out:p.error('--armed and fresh --out required')
 sys.exit(native(args))
