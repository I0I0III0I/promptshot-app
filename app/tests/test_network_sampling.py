"""Offline deterministic tests of the real collector; no desktop or network calls."""
import ctypes
import importlib.util
import contextlib
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('network_sampling', Path(__file__).with_name('network_sampling_harness.py'))
assert SPEC is not None and SPEC.loader is not None
collector = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(collector)


class FakeKernel:
    def __init__(self, rows, bound=250):
        self.rows = iter(rows)
        self.bound = bound
        self.events = []

    def GetSystemTimeAsFileTime(self, target):
        self.events.append('bound')
        target._obj.dwLowDateTime = self.bound
        target._obj.dwHighDateTime = 0

    def CreateToolhelp32Snapshot(self, *_):
        self.events.append('snapshot')
        return 123

    def _next(self, target):
        row = next(self.rows, None)
        if row is None:
            ctypes.set_last_error(18)
            return False
        target._obj.pid, target._obj.parent, target._obj.name = row
        return True

    def Process32FirstW(self, _, target):
        return self._next(target)

    def Process32NextW(self, _, target):
        return self._next(target)

    def CloseHandle(self, _):
        return True


class NetworkIdentityTests(unittest.TestCase):
    def test_snapshot_pid_reused_before_creation_query_is_not_attributed(self):
        kernel = FakeKernel([(10, 1, 'python.exe'), (200, 10, 'msedgewebview2.exe')])
        with patch.object(collector, 'k32', kernel), patch.object(collector, 'creation_time', side_effect=lambda pid: {10: 100, 200: 300}[pid]):
            tree = collector.process_tree(10, root_created=100)
        self.assertNotIn(200, tree, 'new PID generation inherited stale Toolhelp name/parent')

    def test_recycled_root_cannot_adopt_children(self):
        kernel = FakeKernel([(10, 1, 'python.exe'), (200, 10, 'msedgewebview2.exe')])
        with patch.object(collector, 'k32', kernel), patch.object(collector, 'creation_time', side_effect=lambda pid: {10: 150, 200: 200}[pid]):
            self.assertEqual(collector.process_tree(10, root_created=100), {})

    def sample(self, rows, born, bound=250):
        kernel = FakeKernel(rows, bound)
        with patch.object(collector, 'k32', kernel), patch.object(collector, 'creation_time', side_effect=lambda pid: born[pid]):
            result = collector.process_tree(10, root_created=100)
        self.assertEqual(kernel.events[:2], ['bound', 'snapshot'])
        return result

    def test_recycled_parent_does_not_adopt_older_child(self):
        tree = self.sample([(10, 1, 'python.exe'), (20, 10, 'promptshot.exe'), (30, 20, 'msedgewebview2.exe')], {10: 100, 20: 200, 30: 150})
        self.assertEqual(set(tree), {20})

    def test_child_predating_root_is_rejected(self):
        self.assertEqual(self.sample([(200, 10, 'msedgewebview2.exe')], {10: 100, 200: 99}), {})

    def test_unknown_exited_child_is_not_attributed(self):
        self.assertEqual(self.sample([(200, 10, 'msedgewebview2.exe')], {10: 100, 200: None}), {})

    def test_unknown_exited_root_cannot_adopt_children(self):
        self.assertEqual(self.sample([(200, 10, 'msedgewebview2.exe')], {10: None}), {})

    def test_disconnected_parent_cycle_is_not_attributed(self):
        self.assertEqual(self.sample([(20, 30, 'promptshot.exe'), (30, 20, 'msedgewebview2.exe')], {10: 100}), {})

    def test_real_parent_chain_is_found_out_of_order(self):
        tree = self.sample([(30, 20, 'msedgewebview2.exe'), (20, 10, 'promptshot.exe'), (10, 30, 'python.exe')], {10: 100, 20: 150, 30: 200})
        self.assertEqual(tree, {20: {'created': 150, 'parent': 10, 'name': 'promptshot.exe'}, 30: {'created': 200, 'parent': 20, 'name': 'msedgewebview2.exe'}})

    def test_creation_at_snapshot_bound_is_accepted(self):
        self.assertIn(200, self.sample([(200, 10, 'msedgewebview2.exe')], {10: 100, 200: 250}))

    def test_identity_api_error_aborts_collection(self):
        kernel = FakeKernel([(200, 10, 'msedgewebview2.exe')])
        with patch.object(collector, 'k32', kernel), patch.object(collector, 'creation_time', side_effect=PermissionError('identity denied')):
            with self.assertRaises(PermissionError):
                collector.process_tree(10, root_created=100)

    def test_snapshot_failure_aborts_collection(self):
        kernel = FakeKernel([])
        with patch.object(kernel, 'CreateToolhelp32Snapshot', return_value=ctypes.c_void_p(-1).value), patch.object(collector, 'k32', kernel):
            with self.assertRaises(OSError):
                collector.process_tree(10, root_created=100)

    def test_abnormal_snapshot_enumeration_aborts_collection(self):
        kernel = FakeKernel([(200, 10, 'msedgewebview2.exe')])
        def failed_next(*_):
            ctypes.set_last_error(5)
            return False
        with patch.object(kernel, 'Process32NextW', side_effect=failed_next), patch.object(collector, 'k32', kernel):
            with self.assertRaises(OSError):
                collector.process_tree(10, root_created=100)

    def test_original_root_handle_supplies_identity_without_pid_lookup(self):
        from unittest.mock import Mock
        kernel = Mock()
        def times(handle, created, *_):
            self.assertEqual(handle, 987)
            created._obj.dwHighDateTime = 2
            created._obj.dwLowDateTime = 100
            return True
        kernel.GetProcessTimes.side_effect = times
        with patch.object(collector, 'k32', kernel):
            self.assertEqual(collector.creation_time_from_handle(987), (2 << 32) | 100)
        kernel.OpenProcess.assert_not_called()
        kernel.CloseHandle.assert_not_called()

    def test_open_process_unknown_exits_are_unattributed(self):
        from unittest.mock import Mock
        for error in (87, 1168):
            with self.subTest(error=error):
                kernel = Mock()
                kernel.OpenProcess.return_value = None
                ctypes.set_last_error(error)
                with patch.object(collector, 'k32', kernel):
                    self.assertIsNone(collector.creation_time(200))
                kernel.GetProcessTimes.assert_not_called()

    def test_open_process_denial_is_fail_closed(self):
        from unittest.mock import Mock
        kernel = Mock()
        kernel.OpenProcess.return_value = None
        ctypes.set_last_error(5)
        with patch.object(collector, 'k32', kernel):
            with self.assertRaises(OSError):
                collector.creation_time(200)

    def test_process_times_failure_closes_owned_query_handle(self):
        from unittest.mock import Mock
        kernel = Mock()
        kernel.OpenProcess.return_value = 456
        kernel.GetProcessTimes.return_value = False
        ctypes.set_last_error(5)
        with patch.object(collector, 'k32', kernel):
            with self.assertRaises(OSError):
                collector.creation_time(200)
        kernel.CloseHandle.assert_called_once_with(456)

    def test_main_uses_original_handle_and_preserves_endpoint_recheck(self):
        # All OS boundaries are deterministic doubles; main/process_tree/identity
        # functions themselves execute unchanged. No child, socket or file opens.
        from unittest.mock import MagicMock, Mock
        kernel = FakeKernel([(200, 10, 'promptshot.exe'), (300, 200, 'msedgewebview2.exe')])
        generations = {10: 100, 200: 150, 300: 200, 987: 100}
        queried = []
        def times(handle, created, *_):
            queried.append(handle)
            created._obj.dwLowDateTime = generations[handle]
            created._obj.dwHighDateTime = 0
            return True
        root = MagicMock()
        root.resolve.return_value.parent = root
        root.__truediv__.return_value = root
        root.parent.__truediv__.return_value.read_bytes.return_value = b'offline inert hash fixture'
        root.open.return_value = io.StringIO()
        child = Mock(pid=10, _handle=987, returncode=0)
        child.poll.side_effect = [None, 0, 0]
        sock = MagicMock()
        sock.__enter__.return_value = sock
        sock.accept.return_value = (sock, None)
        sock.getsockname.return_value = ('127.0.0.1', 9)
        controls = [{'pid': collector.os.getpid(), 'protocol': 'TCP', 'remote_port': 9}, {'pid': collector.os.getpid(), 'protocol': 'UDP', 'local_port': 9}]
        endpoint = {'pid': 200, 'protocol': 'TCP', 'remote': '127.0.0.1'}
        stdout = io.StringIO()
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(collector, 'k32', kernel))
            stack.enter_context(patch.object(kernel, 'OpenProcess', side_effect=lambda _, __, pid: pid, create=True))
            stack.enter_context(patch.object(kernel, 'GetProcessTimes', side_effect=times, create=True))
            stack.enter_context(patch.object(collector, 'Path', return_value=root))
            stack.enter_context(patch.object(collector.sys, 'argv', ['collector', 'OFFLINE', '--armed']))
            popen = stack.enter_context(patch.object(collector.subprocess, 'Popen', return_value=child))
            run = stack.enter_context(patch.object(collector.subprocess, 'run'))
            stack.enter_context(patch.object(collector.socket, 'socket', return_value=sock))
            stack.enter_context(patch.object(collector, 'endpoints', side_effect=[controls, [endpoint]]))
            stack.enter_context(patch.object(collector.time, 'sleep'))
            stack.enter_context(contextlib.redirect_stdout(stdout))
            collector.main()
        report = json.loads(stdout.getvalue())
        self.assertEqual(queried[0], 987, 'root must come from the original Popen HANDLE')
        self.assertEqual(queried.count(200), 2, 'endpoint identity must still be rechecked')
        self.assertEqual(report['observed_endpoints'], [endpoint])
        self.assertEqual(report['positive_controls'], {'tcp_ipv4': True, 'udp_ipv4': True})
        self.assertEqual(report['samples'], 1)
        self.assertFalse(report['external_tcp_observed'])
        self.assertEqual(json.loads(root.write_text.call_args.args[0]), report)
        popen.assert_called_once()
        run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
