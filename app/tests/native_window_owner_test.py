"""Inert ownership regressions: no Win32 DLL, process or desktop calls."""
import importlib.util
from pathlib import Path
import unittest
from typing import Callable

SPEC = importlib.util.spec_from_file_location('native_window_owner', Path(__file__).with_name('native_window_owner.py'))
assert SPEC is not None and isinstance(SPEC.origin, str) and SPEC.loader is not None


class Boundary:
    def __init__(self):
        self.processes = {10: (100, 'app.exe'), 20: (200, 'app.exe'), 99: (300, 'other.exe')}
        self.rows = [(10, 1), (20, 10), (99, 1)]
        self.hwnds = {1000: (99, 'Editor'), 2000: (20, 'Editor')}
        self.foreground = 1000
        self.calls = []
        self.after_focus: Callable[[], None] | None = None
        self.job_members = {10,20}
    def open(self, pid): return (pid, *self.processes[pid])
    def identity(self, handle): return handle
    def alive(self, handle): return self.processes.get(handle[0]) == handle[1:]
    def snapshot(self): return 500, self.rows[:]
    def windows(self): return list(self.hwnds)
    def window(self, hwnd): return self.hwnds[hwnd]
    def focus(self, hwnd):
        self.calls.append(('focus', hwnd)); self.foreground = hwnd
        if self.after_focus: self.after_focus()
    def front(self): return self.foreground
    def post_close(self, hwnd): self.calls.append(('close', hwnd))
    def keys(self, vk): self.calls.append(('keys', vk))
    def terminate(self, handle):
        self.calls.append(('terminate', handle))
        if self.alive(handle): self.processes.pop(handle[0])
    def wait_dead(self, handle):
        if self.alive(handle): raise RuntimeError('owned process exit timeout')
    def create_job(self): self.calls.append(('job-create',)); self.job_members=set(); return 'job'
    def assign_job(self, job, handle): self.calls.append(('job-assign', job, handle)); self.job_members.add(handle[0])
    def resume(self, handle): self.calls.append(('resume', handle))
    def stop_job(self, job):
        self.calls.append(('job-stop', job))
        for pid in self.job_members: self.processes.pop(pid, None)
    def job_active(self, job): return len(self.job_members & self.processes.keys())
    def close(self, handle): self.calls.append(('release', handle))


class OwnershipTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        assert Path(SPEC.origin).exists(), 'missing guarded Win32 ownership boundary'
        cls.mod = importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(cls.mod)
    def owner(self):
        b = Boundary()
        return b, self.mod.Owner(b, b.open(10))
    def test_close_skips_homonym_and_tracks_separate_child(self):
        b, o = self.owner(); o.close_window('Editor')
        self.assertIn(('close', 2000), b.calls)
        self.assertNotIn(('close', 1000), b.calls)
    def test_homonym_already_foreground_receives_nothing(self):
        b, o = self.owner(); del b.hwnds[2000]
        with self.assertRaisesRegex(RuntimeError, 'owned window'): o.key('Editor', 9)
        self.assertEqual(b.calls, [])
    def test_recycled_root_is_rejected_before_any_action(self):
        b, o = self.owner(); b.processes[10] = (600, 'app.exe')
        with self.assertRaises(RuntimeError): o.close_window('Editor')
        self.assertEqual(b.calls, [])
    def test_snapshot_pid_recycle_is_not_admitted_as_child(self):
        b, o = self.owner(); b.processes[20] = (600, 'app.exe')
        with self.assertRaises(RuntimeError): o.key('Editor', 9)
        self.assertFalse(any(c[0] in ('focus', 'keys', 'close', 'terminate') for c in b.calls))
    def test_foreground_switch_rejected_before_keys(self):
        b, o = self.owner(); b.after_focus = lambda: setattr(b, 'foreground', 1000)
        with self.assertRaises(RuntimeError): o.key('Editor', 9)
        self.assertFalse(any(c[0] == 'keys' for c in b.calls))
    def test_hwnd_reassigned_after_focus_rejected_before_keys(self):
        b, o = self.owner(); b.after_focus = lambda: b.hwnds.update({2000: (99, 'Editor')})
        with self.assertRaises(RuntimeError): o.key('Editor', 9)
        self.assertFalse(any(c[0] == 'keys' for c in b.calls))
    def test_owned_keys_use_actual_foreground(self):
        b, o = self.owner(); o.key('Editor', 35)
        self.assertEqual(b.calls[-2:], [('focus', 2000), ('keys', 35)])
    def test_cleanup_never_terminates_recycled_pid(self):
        b, o = self.owner(); b.processes[10] = (600, 'app.exe'); o.cleanup()
        self.assertFalse(any(c[0] == 'terminate' for c in b.calls))
    def test_descendant_with_wrong_executable_cannot_impersonate_editor(self):
        b, o = self.owner(); b.processes[20] = (200, 'other.exe')
        with self.assertRaises(RuntimeError): o.key('Editor', 9)
        self.assertFalse(any(c[0] in ('focus', 'keys', 'close') for c in b.calls))
    def test_cleanup_verifies_root_and_child_exit(self):
        b, o = self.owner(); result = o.cleanup()
        self.assertTrue(result['app_exit_verified'])
        self.assertTrue(result['owned_processes_exit_verified'])
        self.assertNotIn(20, b.processes)
    def test_cleanup_rejects_unobserved_exit(self):
        b, o = self.owner(); b.terminate = lambda handle: None
        with self.assertRaisesRegex(RuntimeError, 'exit timeout'): o.cleanup()
    def test_cleanup_rejects_surviving_child(self):
        b, o = self.owner()
        original = b.terminate
        b.terminate = lambda handle: original(handle) if handle[0] == 10 else None
        with self.assertRaisesRegex(RuntimeError, 'exit timeout'): o.cleanup()
    def test_job_proves_descendants_exit_even_after_root_exited(self):
        b, o = self.owner(); o.job = 'job'; b.processes.pop(10)
        result = o.cleanup()
        self.assertTrue(result['job_empty_verified'])
        self.assertIn(('job-stop', 'job'), b.calls)
    def test_launch_error_never_resumes_or_targets_pid(self):
        b = Boundary()
        def fail(*a, **kw): raise OSError('launch failed')
        with self.assertRaisesRegex(OSError, 'launch failed'):
            self.mod.launch_owned(b, 'app.exe', popen=fail)
        self.assertFalse(any(c[0] in ('resume', 'terminate') for c in b.calls))
    def test_launch_assigns_job_before_any_app_execution(self):
        b = Boundary()
        class Child:
            _handle = b.open(10)
        owner, child = self.mod.launch_owned(b, 'app.exe', popen=lambda *a, **kw: Child())
        self.assertLess([c[0] for c in b.calls].index('job-assign'), [c[0] for c in b.calls].index('resume'))
        self.assertEqual(owner.job, 'job')
    def test_job_wait_requires_actual_zero_and_rejects_survivor(self):
        b = Boundary(); ticks = iter([0, 1, 2])
        b.job_active = lambda job: 1
        with self.assertRaisesRegex(RuntimeError, 'descendants exit timeout'):
            self.mod.await_job_empty(b, 'job', timeout=1, clock=lambda: next(ticks), sleep=lambda n: None)
    def test_job_wait_success_reads_zero_after_pending_descendant(self):
        b = Boundary(); counts = iter([1, 0]); ticks = iter([0, .1])
        b.job_active = lambda job: next(counts)
        self.mod.await_job_empty(b, 'job', clock=lambda: next(ticks), sleep=lambda n: None)
    def test_editor_attaches_exact_separate_child_of_actual_launcher(self):
        b = Boundary(); b.processes.update({1:(10,'python.exe'), 2:(400,'node.exe')})
        b.rows = [(1,0),(2,1),(10,1),(20,10),(99,1)]
        o = self.mod.editor_owner(b, 2, 'app.exe'); o.key('Editor', 9)
        self.assertEqual(b.calls[-1], ('keys',9))
        self.assertEqual(b.identity(o.root), (10,100,'app.exe'))
    def test_editor_rejects_recycled_launcher_parent(self):
        b = Boundary(); b.processes.update({1:(450,'python.exe'), 2:(400,'node.exe')})
        b.rows = [(1,0),(2,1),(10,1),(20,10),(99,1)]
        with self.assertRaisesRegex(RuntimeError, 'generation unproven'):
            self.mod.editor_owner(b, 2, 'app.exe')
        self.assertFalse(any(c[0] in ('focus','keys','close') for c in b.calls))
    def test_win32_wait_timeout_is_failure_not_successful_kill(self):
        from types import SimpleNamespace
        api = object.__new__(self.mod.Win32)
        api.k = SimpleNamespace(WaitForSingleObject=lambda handle, timeout: 0x102)
        with self.assertRaisesRegex(RuntimeError, 'did not complete'): api.wait_dead(123)
    def test_win32_termination_refusal_is_visible(self):
        from types import SimpleNamespace
        api = object.__new__(self.mod.Win32)
        api.k = SimpleNamespace(TerminateProcess=lambda handle, code: 0)
        def checked(result):
            if not result: raise OSError('access denied')
        api.checked = checked
        with self.assertRaisesRegex(OSError, 'access denied'): api.terminate(123)
    def test_cleanup_uses_pinned_handle_and_keeps_errors_visible(self):
        b, o = self.owner()
        def fail(handle): raise OSError('termination refused')
        b.terminate = fail
        with self.assertRaisesRegex(OSError, 'termination refused'): o.cleanup()
    def test_job_kill_refused_never_claims_exit(self):
        b, o = self.owner(); o.job = 'job'
        def denied(job): raise OSError('job kill refused')
        b.stop_job = denied
        with self.assertRaisesRegex(OSError, 'job kill refused'): o.cleanup()
    def test_assignment_failure_never_resumes_and_terminates_original_handle(self):
        b = Boundary()
        class Child:
            _handle = b.open(10)
        def denied(job, handle): raise OSError('job assignment refused')
        b.assign_job = denied
        with self.assertRaisesRegex(OSError, 'job assignment refused'):
            self.mod.launch_owned(b, 'app.exe', popen=lambda *a, **kw: Child())
        self.assertIn(('terminate', (10,100,'app.exe')), b.calls)
        self.assertFalse(any(c[0] == 'resume' for c in b.calls))


if __name__ == '__main__': unittest.main()
