"""Minimal true OLE CF_HDROP targets for the parent native export harness.
No Win32, Tk, COM initialization or desktop access occurs at import time.
Not WM_DROPFILES / HTML drop emulation. Requires a live STA message pump.
"""
class OleFileTarget:
    def __init__(self, hwnd, accept=True):
        import ctypes as C
        import uuid
        self.C=C
        self.accept=accept
        self.paths=[]
        self.errors=[]
        self.events=[]
        self.refs=1
        self.ole=C.OleDLL('ole32')
        self.shell=C.WinDLL('shell32')
        self.ole.OleInitialize.argtypes=[C.c_void_p]
        self.ole.OleInitialize.restype=C.c_long
        hr=self.ole.OleInitialize(None)
        if hr<0:raise OSError(f'OleInitialize: {hr:#x}')
        self.initialized=True
        self.hwnd=hwnd
        ULONG=C.c_ulong;DWORD=C.c_ulong;HRESULT=C.c_long;VOID=C.c_void_p
        class Point(C.Structure):_fields_=[('x',C.c_long),('y',C.c_long)]
        class Format(C.Structure):_fields_=[('cfFormat',C.c_ushort),('ptd',VOID),('dwAspect',DWORD),('lindex',C.c_long),('tymed',DWORD)]
        class MediumUnion(C.Union):_fields_=[('hGlobal',VOID),('pointer',VOID)]
        class Medium(C.Structure):_anonymous_=('u',);_fields_=[('tymed',DWORD),('u',MediumUnion),('pUnkForRelease',VOID)]
        QI=C.WINFUNCTYPE(HRESULT,VOID,VOID,C.POINTER(VOID))
        REF=C.WINFUNCTYPE(ULONG,VOID)
        ENTER=C.WINFUNCTYPE(HRESULT,VOID,VOID,DWORD,Point,C.POINTER(DWORD))
        OVER=C.WINFUNCTYPE(HRESULT,VOID,DWORD,Point,C.POINTER(DWORD))
        LEAVE=C.WINFUNCTYPE(HRESULT,VOID)
        supported={uuid.UUID(x).bytes_le for x in ['00000000-0000-0000-c000-000000000046','00000122-0000-0000-c000-000000000046']}
        def qi(this,iid,out):
            if not out:return -2147467261
            out[0]=None
            if C.string_at(iid,16) not in supported:return -2147467262
            out[0]=this;self.refs+=1;return 0
        def add(this):self.refs+=1;return self.refs
        def release(this):self.refs=max(1,self.refs-1);return self.refs
        def enter(this,data,keys,point,effect):
            self.events.append('enter');effect[0]=(effect[0]&1) if self.accept else 0;return 0
        def over(this,keys,point,effect):effect[0]=(effect[0]&1) if self.accept else 0;return 0
        def leave(this):self.events.append('leave');return 0
        self.shell.DragQueryFileW.argtypes=[VOID,C.c_uint,C.c_wchar_p,C.c_uint]
        self.shell.DragQueryFileW.restype=C.c_uint
        self.ole.ReleaseStgMedium.argtypes=[C.POINTER(Medium)]
        def drop(this,data,keys,point,effect):
            self.events.append('drop')
            if not self.accept:effect[0]=0;return 0
            medium=Medium()
            try:
                table=C.cast(data,C.POINTER(C.POINTER(VOID))).contents
                get_data=C.WINFUNCTYPE(HRESULT,VOID,C.POINTER(Format),C.POINTER(Medium))(table[3])
                fmt=Format(15,None,1,-1,1)  # CF_HDROP, DVASPECT_CONTENT, TYMED_HGLOBAL
                result=get_data(data,C.byref(fmt),C.byref(medium))
                if result<0:raise OSError(f'IDataObject.GetData: {result:#x}')
                count=self.shell.DragQueryFileW(medium.hGlobal,0xffffffff,None,0)
                if not count:raise AssertionError('empty CF_HDROP')
                for i in range(count):
                    n=self.shell.DragQueryFileW(medium.hGlobal,i,None,0)
                    path=C.create_unicode_buffer(n+1)
                    self.shell.DragQueryFileW(medium.hGlobal,i,path,n+1)
                    self.paths.append(path.value)
                effect[0]=1
                return 0
            except Exception as e:
                self.errors.append(str(e));effect[0]=0;return -2147467259
            finally:
                if medium.tymed:self.ole.ReleaseStgMedium(C.byref(medium))
        self.callbacks=[QI(qi),REF(add),REF(release),ENTER(enter),OVER(over),LEAVE(leave),ENTER(drop)]
        self.table=(VOID*7)(*[C.cast(f,VOID).value for f in self.callbacks])
        class Interface(C.Structure):_fields_=[('vtable',C.POINTER(VOID))]
        self.interface=Interface(self.table)
        self.ole.RegisterDragDrop.argtypes=[VOID,VOID];self.ole.RegisterDragDrop.restype=HRESULT
        hr=self.ole.RegisterDragDrop(hwnd,C.byref(self.interface))
        if hr<0:
            self.ole.OleUninitialize();self.initialized=False
            raise OSError(f'RegisterDragDrop: {hr:#x}')
        self.registered=True

    def close(self):
        if getattr(self,'registered',False):
            self.ole.RevokeDragDrop.argtypes=[self.C.c_void_p]
            self.ole.RevokeDragDrop(self.hwnd);self.registered=False
        if getattr(self,'initialized',False):self.ole.OleUninitialize();self.initialized=False
