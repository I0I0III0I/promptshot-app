"""Read-only dialog diagnostics during SYNTH mask harness cleanup."""
import ctypes, runpy, sys
from ctypes import wintypes
import editor_harness as E
import quick_harness as Q
import capture_harness as H
original=E.close_editors
def observe(pump):
    h=Q.find_window(lambda t,c:t=='PromptShot — éditeur',timeout=1)
    if h:
        E.u32.PostMessageW(h,0x0010,0,0);pump(2)
    callback=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    def visit(hwnd,_):
        title=Q.title(hwnd)
        if 'PromptShot' in title or 'Modifications' in title:
            cls=ctypes.create_unicode_buffer(256);Q.u32.GetClassNameW(hwnd,cls,256)
            print('CLOSE_DIAG',int(hwnd),repr(title),repr(cls.value),flush=True)
            def child(ch,_):
                print('CLOSE_CHILD',Q.u32.GetDlgCtrlID(ch),repr(Q.title(ch)),flush=True)
                return True
            Q.u32.EnumChildWindows(hwnd,callback(child),0)
            if 'Modifications' in title:
                Q.u32.GetDlgItem.restype=wintypes.HWND
                button=Q.u32.GetDlgItem(hwnd,7)
                rect=wintypes.RECT();Q.u32.GetWindowRect(button,ctypes.byref(rect))
                print('CLOSE_CLICK',rect.left,rect.top,rect.right,rect.bottom,flush=True)
                Q.u32.SetForegroundWindow(hwnd)
                Q.click(((rect.left+rect.right)//2,(rect.top+rect.bottom)//2),pump)
        return True
    Q.u32.EnumWindows(callback(visit),0)
    original(pump)
E.close_editors=observe
sys.argv=['mask_layers_harness.py','P17_CLOSE_DIAG','blur']
runpy.run_path('tests/mask_layers_harness.py',run_name='__main__')
