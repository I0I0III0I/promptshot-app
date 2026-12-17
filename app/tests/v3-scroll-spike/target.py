"""Owned SYNTH only. Wheel handling is the target, never a stitcher input."""
import sys, os, json, ctypes as C, time, threading
from collections import deque
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import capture_harness as H
import tkinter as tk
from PIL import Image, ImageTk
from state_protocol import publish_state
out=Path(sys.argv[1]); axis=sys.argv[2]
content='--content' in sys.argv[3:]
root=tk.Tk();root.title('PromptShot-S00-SYNTH-'+out.name)
root.resizable(False,False);root.geometry('704x544+80+80' if content else '640x480+80+80')
if content:root.configure(background='#404040')
canvas=tk.Canvas(root,width=640,height=480,bd=0,highlightthickness=0,xscrollincrement=1,yscrollincrement=1)
if content:canvas.place(x=32,y=32,width=640,height=480)
else:canvas.pack()
w,h=(640,1800) if axis=='vertical' else (1800,480)
img=ImageTk.PhotoImage(Image.fromarray(H.pattern(0,0,w,h)))
canvas.create_image(0,0,image=img,anchor='nw');canvas.configure(scrollregion=(0,0,w,h))
events=[]; sequence=0
def publish():
 global sequence
 data={'pid':os.getpid(),'hwnd':hwnd,'canvas':canvas.winfo_id(),'axis':axis,'width':w,'height':h,'offset':round(canvas.canvasy(0) if axis=='vertical' else canvas.canvasx(0)), 'events':events,'screen':[canvas.winfo_rootx(),canvas.winfo_rooty(),canvas.winfo_width(),canvas.winfo_height()]}
 publish_state(out,data,sequence);sequence+=1
def move(delta,kind):
 if axis=='vertical': canvas.yview_scroll(240 if delta<0 else -240,'units')
 else: canvas.xview_scroll(240 if delta>0 else -240,'units')
 events.append({'kind':kind,'delta':delta,'qpc_ns':time.perf_counter_ns()});root.after_idle(publish)
canvas.bind('<MouseWheel>',lambda e: move(e.delta,'WM_MOUSEWHEEL'))
root.update()
U=C.windll.user32
U.GetAncestor.argtypes=[C.c_void_p,C.c_uint];U.GetAncestor.restype=C.c_void_p
hwnd=U.GetAncestor(root.winfo_id(),2)
# The ctypes WNDPROC is entered while Tcl's native event dispatcher is active.
# Even on the GUI OS thread, it is NOT a tkinter Python-command context:
# never call Tk (including after/after_idle) from this FFI boundary.
PROC=C.WINFUNCTYPE(C.c_ssize_t,C.c_void_p,C.c_uint,C.c_size_t,C.c_ssize_t)
U.SetWindowLongPtrW.argtypes=[C.c_void_p,C.c_int,C.c_void_p];U.SetWindowLongPtrW.restype=C.c_void_p
U.CallWindowProcW.argtypes=[C.c_void_p,C.c_void_p,C.c_uint,C.c_size_t,C.c_ssize_t];U.CallWindowProcW.restype=C.c_ssize_t
callbacks=[]; originals={}; pending=deque(); callback_errors=deque()
gui_thread=threading.get_native_id()
for handle in (hwnd,canvas.winfo_id()):
 def callback(h,m,wp,lp):
  try:
   if m==0x20e and axis=='horizontal':
    pending.append((C.c_short((wp>>16)&65535).value,int(h),time.perf_counter_ns(),threading.get_native_id()))
    return 0
   return U.CallWindowProcW(originals[h],h,m,wp,lp)
  except BaseException as error:
   # No Python exception may escape the ctypes return boundary.
   callback_errors.append(type(error).__name__)
   return 0
 cb=PROC(callback);callbacks.append(cb);originals[handle]=U.SetWindowLongPtrW(handle,-4,C.cast(cb,C.c_void_p))
def drain_horizontal():
 assert threading.get_native_id()==gui_thread
 if callback_errors:
  print(json.dumps({'callback_errors':list(callback_errors)}),file=sys.stderr,flush=True)
  close_target();return
 while pending:
  delta,received_hwnd,received_ns,received_thread=pending.popleft()
  before=round(canvas.canvasx(0))
  move(delta,'WM_MOUSEHWHEEL')
  events[-1].update({'native_message':0x20e,'received_hwnd':received_hwnd,'received_ns':received_ns,'received_thread':received_thread,'gui_thread':gui_thread,'applied_thread':threading.get_native_id(),'offset_before':before,'offset_after':round(canvas.canvasx(0)),'dispatch':'native callback queue -> Tk after'})
 root.after(10,drain_horizontal)
root.after(10,drain_horizontal)
# Present only this owned target; readiness follows real event-loop paints.
original_topmost=bool(root.attributes('-topmost'))
def close_target():
 root.attributes('-topmost',original_topmost)
 root.update_idletasks()
 print(json.dumps({'topmost_restored':bool(root.attributes('-topmost'))==original_topmost}),file=sys.stderr,flush=True)
 for handle,original in originals.items():
  U.SetWindowLongPtrW(handle,-4,original)
 root.destroy()
root.protocol('WM_DELETE_WINDOW',close_target)
root.deiconify();root.lift();root.attributes('-topmost',True)
root.after(250,publish)
root.mainloop()
