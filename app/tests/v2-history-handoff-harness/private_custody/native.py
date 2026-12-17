"""Project-local Win32 adapter. No GUI, inherited stdio, PID reopen, or fallback.
Bindings matched against locally cached windows-sys Threading signatures.
"""
import ctypes as C
from ctypes import wintypes as W
from pathlib import Path
from types import SimpleNamespace
import hashlib, os, subprocess, threading, time
import base_owner as B

HERE=Path(__file__).resolve().parent
OUT=HERE.parents[3]/'tests/out/v2-history-custody-extension'
FIXTURE=OUT/'pipe_child.exe'
H=W.HANDLE; D=W.DWORD; P=C.c_void_p
class SI(C.Structure):
    _fields_=[('cb',D),('reserved',W.LPWSTR),('desktop',W.LPWSTR),('title',W.LPWSTR),('x',D),('y',D),('xs',D),('ys',D),('xc',D),('yc',D),('fill',D),('flags',D),('show',W.WORD),('cb2',W.WORD),('reserved2',P),('stdin',H),('stdout',H),('stderr',H)]
class SIX(C.Structure): _fields_=[('si',SI),('attributes',P)]
class PI(C.Structure): _fields_=[('process',H),('thread',H),('pid',D),('tid',D)]
class OBJECT_BASIC(C.Structure):
    _fields_=[('attributes',D),('granted',D),('handle_count',D),('pointer_count',D),('reserved',D*10)]

def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
class Native(B.Win32):
    def __init__(self, expected_sha):
        super().__init__()
        self.expected_sha=expected_sha;self.pending_process=None;self.writer=None;self.writer_error=None
        self.writer_count=0;self.roles={};self.child_handles=[];self.resumed=False;self.sent=False
        sigs={
          'GetHandleInformation':([H,C.POINTER(D)],W.BOOL),
          'SetHandleInformation':([H,D,D],W.BOOL),
          'GetFileType':([H],D),
          'CreatePipe':([C.POINTER(H),C.POINTER(H),P,D],W.BOOL),
          'GetCurrentProcess':([],H),
          'DuplicateHandle':([H,H,H,C.POINTER(H),D,W.BOOL,D],W.BOOL),
          'CreateEventW':([P,W.BOOL,W.BOOL,W.LPCWSTR],H),
          'CreateFileW':([W.LPCWSTR,D,D,P,D,D,H],H),
          'InitializeProcThreadAttributeList':([P,D,D,C.POINTER(C.c_size_t)],W.BOOL),
          'UpdateProcThreadAttribute':([P,D,C.c_size_t,P,C.c_size_t,P,P],W.BOOL),
          'DeleteProcThreadAttributeList':([P],None),
          'CreateProcessW':([W.LPCWSTR,W.LPWSTR,P,P,W.BOOL,D,P,W.LPCWSTR,C.POINTER(SI),C.POINTER(PI)],W.BOOL),
          'ResumeThread':([H],D),
          'IsProcessInJob':([H,H,C.POINTER(W.BOOL)],W.BOOL),
          'GetExitCodeProcess':([H,C.POINTER(D)],W.BOOL),
          'WriteFile':([H,P,D,C.POINTER(D),P],W.BOOL),
        }
        for n,(a,r) in sigs.items():getattr(self.k,n).argtypes=a;getattr(self.k,n).restype=r
        self.nt=C.WinDLL('ntdll');self.nt.NtQueryObject.argtypes=[H,D,P,D,C.POINTER(D)];self.nt.NtQueryObject.restype=W.LONG
        try:
            # Keep image bytes write/delete pinned through original-HANDLE exit.
            self.pin=self.k.CreateFileW(str(FIXTURE),0x80000000,1,None,3,0,None)
            if self.pin==C.c_void_p(-1).value:raise C.WinError(C.get_last_error())
            self.owned.append(self.pin)
            self.parent=self.open(os.getpid())
            self.parent_identity=self.identity(self.parent)
            read=H();write=H();self.checked(self.k.CreatePipe(C.byref(read),C.byref(write),None,65536))
            self.read=read.value;self.write=write.value;self.owned.extend([self.read,self.write])
            self.child_read=self.duplicate(self.read,0,2)
            self.child_parent=self.duplicate(self.parent,0x101000,0)
            self.child_handles=[self.child_read,self.child_parent]
            self.roles={self.child_read:'read_pipe',self.child_parent:'parent_query_sync'}
            self.sentinel=self.checked(self.k.CreateEventW(None,True,False,None));self.owned.append(self.sentinel)
            self.checked(self.k.SetHandleInformation(self.sentinel,1,1))
            for h in (self.read,self.write,self.parent,self.pin):
                if self.flags(h)&1:raise RuntimeError('owner handle unexpectedly inheritable')
            self.transport=SimpleNamespace(parent_identity=self.parent_identity,parent_original_handle=self.parent,send=self.send)
            self.transport_handles=tuple(self.owned)
        except BaseException:
            for h in self.owned[:]:self.close(h)
            raise
    def duplicate(self,h,rights,options):
        out=H();cur=self.k.GetCurrentProcess()
        self.checked(self.k.DuplicateHandle(cur,h,cur,C.byref(out),rights,True,options))
        self.owned.append(out.value);return out.value
    def flags(self,h):
        f=D();self.checked(self.k.GetHandleInformation(h,C.byref(f)));return f.value
    def rights(self,h):
        x=OBJECT_BASIC();n=D()
        if self.nt.NtQueryObject(h,0,C.byref(x),C.sizeof(x),C.byref(n))!=0:raise RuntimeError('NtQueryObject basic failed')
        return x.granted
    def authorize(self,command):
        if not command or Path(command[0]).resolve()!=FIXTURE.resolve() or len(command)!=1:raise PermissionError('native_authorized=false; only fixed private inert fixture')
        if digest(FIXTURE)!=self.expected_sha:raise PermissionError('fixture drift')
    def image_sha(self,p):
        if Path(p).resolve()!=FIXTURE.resolve():raise PermissionError('unexpected original image')
        return digest(p)
    def validate(self,handles):
        if type(handles) is not tuple or len(handles)!=2 or len(set(handles))!=2 or set(handles)!=set(self.roles):raise ValueError('duplicate/foreign/unowned HANDLE')
        for h in handles:
            if type(h) is not int or h<=0 or h>=C.c_void_p(-16).value or self.flags(h)&1!=1:raise ValueError('invalid/noninherited HANDLE')
        if self.k.GetFileType(self.child_read)!=3:raise ValueError('not pipe')
        if self.rights(self.child_read)&2:raise ValueError('pipe write rights forbidden')
        if self.rights(self.child_parent)!=0x101000:raise ValueError('parent rights must be QUERY_LIMITED_INFORMATION|SYNCHRONIZE')
        if self.identity(self.child_parent)!=self.parent_identity or not self.alive(self.parent):raise ValueError('parent generation')
    def spawn(self,command,*,env,inherited_handles):
        self.authorize(command);self.validate(inherited_handles)
        size=C.c_size_t();C.set_last_error(0)
        if self.k.InitializeProcThreadAttributeList(None,1,0,C.byref(size)) or C.get_last_error()!=122:raise RuntimeError('attribute sizing')
        buf=C.create_string_buffer(size.value);initialized=False
        try:
            self.checked(self.k.InitializeProcThreadAttributeList(buf,1,0,C.byref(size)));initialized=True
            hs=(H*len(inherited_handles))(*inherited_handles)
            self.checked(self.k.UpdateProcThreadAttribute(buf,0,0x20002,C.cast(hs,P),C.sizeof(hs),None,None))
            si=SIX();si.si.cb=C.sizeof(SIX);si.attributes=C.addressof(buf)
            # No STARTF_USESTDHANDLES and no implicit stdin/out/err additions.
            values={**env,'PIPE_READ':str(self.child_read),'OWNER_HANDLE':str(self.child_parent),'FOREIGN_SENTINEL':str(self.sentinel),'OWNER_PID':str(self.parent_identity[0]),'OWNER_FILETIME':str(self.parent_identity[1]),'PSHOT_HANDOFF_RUN_TOKEN':env.get('PSHOT_HANDOFF_RUN_TOKEN','')}
            block=C.create_unicode_buffer('\0'.join(k+'='+v for k,v in sorted(values.items(),key=lambda kv:kv[0].upper()))+'\0\0')
            pi=PI();cmd=C.create_unicode_buffer(subprocess.list2cmdline(command))
            self.checked(self.k.CreateProcessW(command[0],cmd,None,None,True,0x4|0x80000|0x400|0x08000000,block,str(HERE),C.cast(C.byref(si),C.POINTER(SI)),C.byref(pi)))
            self.pending_process=SimpleNamespace(_handle=pi.process,thread=pi.thread,pid=pi.pid)
            self.owned.extend([pi.process,pi.thread])
            return self.pending_process
        finally:
            if initialized:self.k.DeleteProcThreadAttributeList(buf)
    def close_child_duplicates(self):
        for h in self.child_handles:
            if h in self.owned:self.close(h)
        if self.read in self.owned:self.close(self.read)
    def membership(self,j,p):
        b=W.BOOL();self.checked(self.k.IsProcessInJob(p,j,C.byref(b)))
        if not b.value:raise RuntimeError('Job membership mismatch')
    def resume_thread(self,p):
        if self.resumed:raise RuntimeError('resume replay')
        self.resumed=True
        if self.k.ResumeThread(p.thread)!=1:raise RuntimeError('unexpected original thread suspend count')
    def send(self,b):
        if self.sent or not isinstance(b,bytes) or not 0<len(b)<=65536:raise ValueError('single-use bounded payload')
        self.sent=True
        def work():
            try:
                n=D();buf=C.create_string_buffer(b)
                self.checked(self.k.WriteFile(self.write,buf,len(b),C.byref(n),None));self.writer_count=n.value
                if n.value!=len(b):raise RuntimeError('short pipe write')
            except BaseException as e:self.writer_error=e
            finally:
                try:
                    if self.write in self.owned:self.close(self.write)
                except BaseException as e:self.writer_error=e
        self.writer=threading.Thread(target=work,name='bounded-owned-pipe-writer',daemon=False);self.writer.start()
    def join_writer(self,timeout):
        if self.writer:
            self.writer.join(timeout)
            if self.writer.is_alive():raise RuntimeError('owned writer did not join')
            if self.writer_error:raise self.writer_error
    def wait_dead(self,h,timeout_s=10):
        if self.k.WaitForSingleObject(h,int(timeout_s*1000))!=0:raise RuntimeError('original HANDLE deadline')
    def exit_code(self,h):
        n=D();self.checked(self.k.GetExitCodeProcess(h,C.byref(n)));return n.value
    def close_process(self,p):self.close(p._handle)
    def close_thread(self,p):self.close(p.thread)
    def close_transport(self):
        errors=[]
        for h in self.transport_handles:
            if h not in self.owned: continue
            try:self.close(h)
            except BaseException as e:errors.append(repr(e))
        if errors:raise RuntimeError('transport closes: '+repr(errors))
