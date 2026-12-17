"""Handle-pinned Win32 ownership seam. Importing this module is inert.

The native adapter is constructed only by the explicitly invoked broker CLI.
PID+FILETIME+image and live retained process handles are required, never titles alone.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import time


def wire_identity(identity):
    pid, created, image = identity
    return [pid, str(created), image]  # FILETIME exceeds JavaScript's exact integer range


class Owner:
    def __init__(self, api, root_handle):
        self.api = api
        self.root = root_handle
        self.job = None
        self.handles = {api.identity(root_handle)[0]: root_handle}
        self.edges = {}
        self.proof = None

    def refresh(self):
        a = self.api
        if not a.alive(self.root):
            raise RuntimeError('launched process generation has exited')
        cutoff, rows = a.snapshot()  # FILETIME BEFORE Toolhelp, not after it
        pending = list(rows)
        while pending:
            progress = False
            for pid, parent in pending[:]:
                if pid in self.handles or parent not in self.handles:
                    continue
                ph = self.handles[parent]
                if not a.alive(ph):
                    continue
                handle = a.open(pid)  # denied/unknown identity must stay visible
                ident = a.identity(handle)
                if a.identity(ph)[1] <= ident[1] <= cutoff and a.alive(ph) and a.alive(handle):
                    self.handles[pid] = handle
                    self.edges[pid] = a.identity(ph)
                    pending.remove((pid, parent)); progress = True
                else:
                    a.close(handle)
            if not progress:
                break

    def attest(self, hwnd):
        pid, _ = self.api.window(hwnd)
        handle = self.handles.get(pid)
        if (handle is None or not self.api.alive(self.root) or not self.api.alive(handle)
                or self.api.identity(handle)[2] != self.api.identity(self.root)[2]):
            raise RuntimeError('HWND not owned by live launched app image/generation')
        # Retained live HANDLE prevents PID reuse; verify window still names that PID.
        if self.api.window(hwnd)[0] != self.api.identity(handle)[0]:
            raise RuntimeError('HWND owner changed')
        self.proof = {'hwnd': hwnd, 'owner': wire_identity(self.api.identity(handle)),
                      'root': wire_identity(self.api.identity(self.root)),
                      'parents': {pid: wire_identity(ident) for pid, ident in self.edges.items()}}
        return handle

    def find(self, title):
        self.refresh()
        found = []
        for hwnd in self.api.windows():
            pid, text = self.api.window(hwnd)
            if text == title and pid in self.handles:
                self.attest(hwnd); found.append(hwnd)
        if len(found) != 1:
            raise RuntimeError('exactly one owned window required')
        return found[0]

    def close_window(self, title):
        hwnd = self.find(title)
        self.attest(hwnd)
        self.api.post_close(hwnd)

    def key(self, title, vk):
        hwnd = self.find(title)
        self.attest(hwnd)
        self.api.focus(hwnd)
        self.attest(hwnd)
        if self.api.front() != hwnd:
            raise RuntimeError('owned HWND is not foreground')
        self.attest(hwnd)
        self.api.keys(vk)

    def cleanup(self):
        # Never taskkill by PID, especially not child.pid retained after exit.
        # TerminateProcess uses the original handle even if the PID has been recycled.
        if self.job is not None:
            self.api.stop_job(self.job)  # kernel membership includes late descendants
        else:
            if self.api.alive(self.root): self.refresh()
            for handle in reversed(list(self.handles.values())):
                if self.api.alive(handle): self.api.terminate(handle)
        for handle in self.handles.values(): self.api.wait_dead(handle)
        return {'app_exit_verified': True, 'owned_processes_exit_verified': True,
                'job_empty_verified': self.job is not None}

    def release(self):
        for handle in reversed(list(self.handles.values())):
            self.api.close(handle)


def launch_owned(api, exe, popen=subprocess.Popen):
    job = api.create_job()
    process = None
    try:
        # No app instruction or descendant can execute before assignment to this
        # private, non-breakaway job. Popen retains the actual CreateProcess HANDLE.
        process = popen([exe], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL, creationflags=0x4)  # CREATE_SUSPENDED
        handle = getattr(process, '_handle')
        owner = Owner(api, handle)
        api.assign_job(job, handle)
        owner.job = job
        api.resume(handle)
        return owner, process
    except BaseException:
        if process is not None:
            handle = getattr(process, '_handle')
            if api.alive(handle): api.terminate(handle)
            api.wait_dead(handle)
        api.stop_job(job)
        raise


def await_job_empty(api, job, timeout=10, clock=time.monotonic, sleep=time.sleep):
    deadline = clock() + timeout
    while api.job_active(job) != 0:
        if clock() >= deadline: raise RuntimeError('owned job descendants exit timeout')
        sleep(.02)


class Win32:
    def __init__(self):
        import ctypes as C
        from ctypes import wintypes as W
        self.C, self.W = C, W
        self.k = C.WinDLL('kernel32', use_last_error=True)
        self.u = C.WinDLL('user32', use_last_error=True)
        self.owned = []
        signatures = [
            (self.k, 'OpenProcess', [W.DWORD, W.BOOL, W.DWORD], W.HANDLE),
            (self.k, 'CloseHandle', [W.HANDLE], W.BOOL),
            (self.k, 'GetProcessId', [W.HANDLE], W.DWORD),
            (self.k, 'WaitForSingleObject', [W.HANDLE, W.DWORD], W.DWORD),
            (self.k, 'TerminateProcess', [W.HANDLE, W.UINT], W.BOOL),
            (self.k, 'GetProcessTimes', [W.HANDLE] + [C.POINTER(W.FILETIME)] * 4, W.BOOL),
            (self.k, 'QueryFullProcessImageNameW', [W.HANDLE, W.DWORD, W.LPWSTR, C.POINTER(W.DWORD)], W.BOOL),
            (self.k, 'GetSystemTimeAsFileTime', [C.POINTER(W.FILETIME)], None),
            (self.k, 'CreateToolhelp32Snapshot', [W.DWORD, W.DWORD], W.HANDLE),
            (self.k, 'CreateJobObjectW', [C.c_void_p, W.LPCWSTR], W.HANDLE),
            (self.k, 'SetInformationJobObject', [W.HANDLE, C.c_int, C.c_void_p, W.DWORD], W.BOOL),
            (self.k, 'QueryInformationJobObject', [W.HANDLE, C.c_int, C.c_void_p, W.DWORD, C.c_void_p], W.BOOL),
            (self.k, 'AssignProcessToJobObject', [W.HANDLE, W.HANDLE], W.BOOL),
            (self.k, 'TerminateJobObject', [W.HANDLE, W.UINT], W.BOOL),
            (self.u, 'GetWindowThreadProcessId', [W.HWND, C.POINTER(W.DWORD)], W.DWORD),
            (self.u, 'GetWindowTextLengthW', [W.HWND], C.c_int),
            (self.u, 'GetWindowTextW', [W.HWND, W.LPWSTR, C.c_int], C.c_int),
            (self.u, 'IsWindowVisible', [W.HWND], W.BOOL),
            (self.u, 'SetForegroundWindow', [W.HWND], W.BOOL),
            (self.u, 'GetForegroundWindow', [], W.HWND),
            (self.u, 'PostMessageW', [W.HWND, W.UINT, W.WPARAM, W.LPARAM], W.BOOL),
        ]
        for dll, name, args, result in signatures:
            fn = getattr(dll, name); fn.argtypes = args; fn.restype = result

    def checked(self, result):
        if not result:
            raise self.C.WinError(self.C.get_last_error())
        return result

    def open(self, pid):
        # Read-only discovery; job custody (or the original Popen HANDLE) owns cleanup.
        h = self.checked(self.k.OpenProcess(0x1000 | 0x100000, False, pid))
        self.owned.append(h)
        return h

    def identity(self, h):
        C, W = self.C, self.W
        times = [W.FILETIME() for _ in range(4)]
        self.checked(self.k.GetProcessTimes(h, *[C.byref(t) for t in times]))
        buf = C.create_unicode_buffer(32768); size = W.DWORD(len(buf))
        self.checked(self.k.QueryFullProcessImageNameW(h, 0, buf, C.byref(size)))
        pid = self.checked(self.k.GetProcessId(h))
        return pid, (times[0].dwHighDateTime << 32) | times[0].dwLowDateTime, os.path.normcase(buf.value)

    def alive(self, h):
        value = self.k.WaitForSingleObject(h, 0)
        if value == 0xFFFFFFFF:
            raise self.C.WinError(self.C.get_last_error())
        return value == 0x102

    def snapshot(self):
        C, W = self.C, self.W
        class Entry(C.Structure):
            _fields_ = [('size', W.DWORD), ('usage', W.DWORD), ('pid', W.DWORD),
                        ('heap', C.c_size_t), ('module', W.DWORD), ('threads', W.DWORD),
                        ('parent', W.DWORD), ('priority', W.LONG), ('flags', W.DWORD),
                        ('exe', W.WCHAR * 260)]
        born = W.FILETIME(); self.k.GetSystemTimeAsFileTime(C.byref(born))
        cutoff = (born.dwHighDateTime << 32) | born.dwLowDateTime
        h = self.k.CreateToolhelp32Snapshot(2, 0)
        if h == C.c_void_p(-1).value:
            raise C.WinError(C.get_last_error())
        try:
            for name in ('Process32FirstW', 'Process32NextW'):
                fn = getattr(self.k, name); fn.argtypes = [W.HANDLE, C.POINTER(Entry)]; fn.restype = W.BOOL
            e = Entry(); e.size = C.sizeof(e); rows = []
            ok = self.k.Process32FirstW(h, C.byref(e))
            while ok:
                rows.append((e.pid, e.parent)); ok = self.k.Process32NextW(h, C.byref(e))
            if C.get_last_error() != 18:
                raise C.WinError(C.get_last_error())
            return cutoff, rows
        finally:
            self.checked(self.k.CloseHandle(h))

    def windows(self):
        C, W = self.C, self.W
        callback = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
        rows = []
        def visit(h, _):
            if self.u.IsWindowVisible(h): rows.append(h)
            return True
        self.u.EnumWindows.argtypes = [callback, W.LPARAM]; self.u.EnumWindows.restype = W.BOOL
        self.checked(self.u.EnumWindows(callback(visit), 0))
        return rows

    def window(self, hwnd):
        C, W = self.C, self.W
        pid = W.DWORD(); self.checked(self.u.GetWindowThreadProcessId(hwnd, C.byref(pid)))
        buf = C.create_unicode_buffer(self.u.GetWindowTextLengthW(hwnd) + 1)
        self.u.GetWindowTextW(hwnd, buf, len(buf))
        return pid.value, buf.value

    def focus(self, hwnd): self.u.SetForegroundWindow(hwnd)
    def front(self): return self.u.GetForegroundWindow()
    def post_close(self, hwnd): self.checked(self.u.PostMessageW(hwnd, 0x10, 0, 0))
    def keys(self, vk):
        # Preserve the existing SendInput keyboard path, imported only on native request.
        self.send_keys(vk)

    def prepare_keys(self):
        import capture_harness as H
        self.send_keys = H.keys  # finish slow imports BEFORE the foreground gate
    def terminate(self, h):
        self.checked(self.k.TerminateProcess(h, 1))
        self.wait_dead(h)

    def wait_dead(self, h):
        if self.k.WaitForSingleObject(h, 10000) != 0:
            raise RuntimeError('owned process termination did not complete')

    def create_job(self):
        C, W = self.C, self.W
        class Basic(C.Structure):
            _fields_ = [('process_time', C.c_longlong), ('job_time', C.c_longlong),
                        ('flags', W.DWORD), ('min_ws', C.c_size_t), ('max_ws', C.c_size_t),
                        ('active_limit', W.DWORD), ('affinity', C.c_size_t),
                        ('priority', W.DWORD), ('scheduling', W.DWORD)]
        class IO(C.Structure):
            _fields_ = [(name, C.c_ulonglong) for name in ('read_ops', 'write_ops', 'other_ops', 'read_bytes', 'write_bytes', 'other_bytes')]
        class Extended(C.Structure):
            _fields_ = [('basic', Basic), ('io', IO), ('process_memory', C.c_size_t),
                        ('job_memory', C.c_size_t), ('peak_process', C.c_size_t), ('peak_job', C.c_size_t)]
        job = self.checked(self.k.CreateJobObjectW(None, None))
        self.owned.append(job)
        info = Extended(); info.basic.flags = 0x2000  # KILL_ON_JOB_CLOSE; NO BREAKAWAY
        self.checked(self.k.SetInformationJobObject(job, 9, C.byref(info), C.sizeof(info)))
        return job

    def assign_job(self, job, handle):
        self.checked(self.k.AssignProcessToJobObject(job, handle))

    def resume(self, handle):
        n = self.C.WinDLL('ntdll', use_last_error=True)
        n.NtResumeProcess.argtypes = [self.W.HANDLE]; n.NtResumeProcess.restype = self.W.LONG
        status = n.NtResumeProcess(handle)
        if status != 0: raise RuntimeError(f'NtResumeProcess failed: {status}')

    def job_active(self, job):
        C, W = self.C, self.W
        class Accounting(C.Structure):
            _fields_ = [(name, C.c_longlong) for name in ('user', 'kernel', 'period_user', 'period_kernel')] + [
                ('faults', W.DWORD), ('total', W.DWORD), ('active', W.DWORD), ('terminated', W.DWORD)]
        info = Accounting()
        self.checked(self.k.QueryInformationJobObject(job, 1, C.byref(info), C.sizeof(info), None))
        return info.active

    def stop_job(self, job):
        self.checked(self.k.TerminateJobObject(job, 1))
        await_job_empty(self, job)
    def close(self, h):
        self.checked(self.k.CloseHandle(h)); self.owned.remove(h)


def editor_owner(api, caller_pid, exe):
    """Existing port/prefix CLI: bind to the invoking launcher's exact child tree.

    Node is launched by the Python UI harness *after* its app Popen. Pin Node,
    its Python parent, then the unique app child born between those generations.
    A standalone invocation without that provable lineage fails closed.
    """
    caller = api.open(caller_pid)
    caller_id = api.identity(caller)
    cutoff, rows = api.snapshot()
    parents = [parent for pid, parent in rows if pid == caller_pid]
    if len(parents) != 1: raise RuntimeError('caller parent missing')
    parent = api.open(parents[0]); parent_id = api.identity(parent)
    if not api.alive(caller) or not api.alive(parent) or parent_id[1] > caller_id[1]:
        raise RuntimeError('caller parent generation unproven')
    candidates = []
    for pid, ppid in rows:
        if ppid != parent_id[0] or pid == caller_pid: continue
        h = api.open(pid); ident = api.identity(h)
        if (ident[2] == exe and parent_id[1] <= ident[1] <= min(cutoff, caller_id[1])
                and api.alive(h) and api.alive(parent) and api.alive(caller)):
            candidates.append(h)
        else: api.close(h)
    if len(candidates) != 1: raise RuntimeError('unique launched app child not proven')
    return Owner(api, candidates[0])


def main():
    api = Win32(); owner = None; process = None; cleanup_attempted = False
    try:
        mode, value = sys.argv[1:3]
        if mode == 'launch':
            # Popen retains the actual CreateProcess HANDLE; never rediscover it by PID.
            owner, process = launch_owned(api, value)
        elif mode == 'editor':
            exe = os.path.normcase(str(Path(__file__).resolve().parent.parent / 'src-tauri/target/release/promptshot.exe'))
            owner = editor_owner(api, int(value), exe)
            api.prepare_keys()
        else: raise RuntimeError('unknown owner mode')
        print(json.dumps({'ready': True, 'root': wire_identity(api.identity(owner.root))}), flush=True)
        for line in sys.stdin:
            request = json.loads(line)
            try:
                if request['op'] == 'close': owner.close_window(request['title'])
                elif request['op'] == 'key': owner.key(request['title'], int(request['vk']))
                elif request['op'] == 'stop':
                    cleanup_attempted = True
                    proof = owner.cleanup() if mode == 'launch' else {'released_only': True}
                    print(json.dumps({'ok': True, 'cleanup': proof}), flush=True); break
                else: raise RuntimeError('unknown owner operation')
                print(json.dumps({'ok': True, 'ownership': owner.proof}), flush=True)
            except Exception as error:
                print(json.dumps({'ok': False, 'error': repr(error)}), flush=True)
                if request.get('op') == 'stop': raise
    finally:
        # EOF/error also cleans the launch, through original HANDLE only.
        try:
            if owner and process is not None and not cleanup_attempted: owner.cleanup()
        finally:
            for h in api.owned[:]: api.close(h)
            if process is not None:
                process.wait(timeout=10)
                getattr(process, '_handle').Close()


if __name__ == '__main__': main()
