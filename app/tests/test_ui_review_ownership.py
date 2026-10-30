"""Exercise actual UI runner Win32 call sites with inert ownership boundaries."""
import ast
import ctypes
import json
from pathlib import Path
import tempfile
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import ui_review_harness as target
from native_window_owner import Owner, launch_owned
from native_window_owner_test import Boundary


class ReviewOwnerTests(unittest.TestCase):
    def cleanup_case(self, *, close_error=False, popen_error=False,
                     primary_error=False, publication_error=False):
        tree = ast.parse(Path(target.__file__).read_text(encoding='utf-8'))
        main = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'main')
        final = next(n for n in main.body if isinstance(n, ast.Try)).finalbody
        body: list[ast.stmt] = [ast.Try(body=[ast.Raise(exc=ast.Name(id='body_error', ctx=ast.Load()))],
                        handlers=[], orelse=[], finalbody=final)] if primary_error else final
        code = compile(ast.fix_missing_locations(ast.Module(body=body, type_ignores=[])),
                       target.__file__, 'exec')
        calls = []
        def close(handle):
            calls.append(('close', handle))
            if close_error and handle == 11:
                raise OSError('SYNTH owned close failure')
        def popen_close():
            calls.append(('popen-close',))
            if popen_error:
                raise OSError('SYNTH Popen close failure')
        base = Path(__file__).parent/'out'
        base.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=base) as directory:
            namespace = dict(api=SimpleNamespace(owned=[11, 12], close=close),
                             owner=SimpleNamespace(cleanup=lambda: dict(app_exit_verified=True,
                                 owned_processes_exit_verified=True, job_empty_verified=True)),
                             process=SimpleNamespace(wait=lambda **kwargs: 0, poll=lambda: 0,
                                 _handle=SimpleNamespace(Close=popen_close)),
                             out=Path(directory), json=json, sys=sys,
                             body_error=ValueError('SYNTH original operation failed'))
            caught = None
            try:
                if publication_error:
                    with patch.object(Path, 'write_text', side_effect=OSError('SYNTH publication failed')):
                        exec(code, namespace)
                else:
                    exec(code, namespace)
            except Exception as error:
                caught = error
            report = Path(directory)/'cleanup.json'
            return calls, caught, json.loads(report.read_text()) if report.exists() else None

    def test_owned_close_failure_is_red_and_does_not_skip_remaining_handles(self):
        calls, error, report = self.cleanup_case(close_error=True)
        self.assertIsNotNone(report)
        assert report is not None
        self.assertFalse(report['ok'])
        self.assertIn(('close', 12), calls)
        self.assertIn(('popen-close',), calls)
        self.assertIsNotNone(error)

    def test_popen_close_failure_still_publishes_red_cleanup(self):
        calls, error, report = self.cleanup_case(popen_error=True)
        self.assertIsNotNone(report)
        assert report is not None
        self.assertFalse(report['ok'])
        self.assertIsNotNone(error)

    def test_successful_cleanup_publishes_after_all_closes(self):
        calls, error, report = self.cleanup_case()
        self.assertIsNone(error)
        assert report is not None
        self.assertTrue(report['ok'])
        self.assertEqual(calls, [('close', 11), ('close', 12), ('popen-close',)])

    def test_cleanup_failure_preserves_original_operation_error(self):
        calls, error, report = self.cleanup_case(close_error=True, primary_error=True)
        self.assertIsInstance(error, ValueError)
        assert error is not None and report is not None
        self.assertEqual(str(error), 'SYNTH original operation failed')
        self.assertIn('SYNTH owned close failure', ' '.join(getattr(error, '__notes__', [])))
        self.assertFalse(report['ok'])

    def test_publication_failure_stays_visible_without_original_error(self):
        calls, error, report = self.cleanup_case(publication_error=True)
        self.assertIsInstance(error, OSError)
        self.assertIsNone(report)
        self.assertIn(('popen-close',), calls)

    def test_publication_failure_does_not_mask_original_operation_error(self):
        calls, error, report = self.cleanup_case(primary_error=True, publication_error=True)
        self.assertIsInstance(error, ValueError)
        assert error is not None
        self.assertIn('SYNTH publication failed', ' '.join(getattr(error, '__notes__', [])))
        self.assertIsNone(report)

    def statement(self, attribute):
        tree = ast.parse(Path(target.__file__).read_text(encoding='utf-8'))
        main = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'main')
        statements = [n for n in ast.walk(main) if isinstance(n, (ast.Expr, ast.Assert, ast.Assign))
                      and any(isinstance(x, ast.Attribute) and x.attr == attribute for x in ast.walk(n))]
        self.assertTrue(statements, attribute)
        return compile(ast.Module(body=[statements[0]], type_ignores=[]), target.__file__, 'exec')

    def execute_window_call(self, attribute, foreign):
        boundary = Boundary(); owner = Owner(boundary, boundary.open(10)); owner.refresh()
        calls = []
        def operation(*args):
            calls.append(args)
            return True
        namespace = dict(owner=owner, hwnd=1000 if foreign else 2000,
                         Q=SimpleNamespace(u32=SimpleNamespace(**{attribute: operation})),
                         owned_window_call=getattr(target, 'owned_window_call', None),
                         scale=1.5, border_w=16, border_h=40, ctypes=ctypes,
                         outer=ctypes.c_int(), client=ctypes.c_int(), origin=ctypes.c_int())
        return self.statement(attribute), namespace, calls

    def test_foreign_foreground_window_receives_no_activation(self):
        code, namespace, calls = self.execute_window_call('SetForegroundWindow', True)
        with self.assertRaisesRegex(RuntimeError, 'owned'):
            exec(code, namespace)
        self.assertEqual(calls, [])

    def test_owned_separate_editor_can_be_activated(self):
        code, namespace, calls = self.execute_window_call('SetForegroundWindow', False)
        exec(code, namespace)
        self.assertEqual(calls, [(2000,)])

    def test_foreign_homonym_receives_no_resize(self):
        code, namespace, calls = self.execute_window_call('SetWindowPos', True)
        with self.assertRaisesRegex(RuntimeError, 'owned'):
            exec(code, namespace)
        self.assertEqual(calls, [])

    def test_owned_editor_resize_preserves_position_and_dimensions(self):
        code, namespace, calls = self.execute_window_call('SetWindowPos', False)
        exec(code, namespace)
        # Moving across monitors changes DPI and invalidates the border/scale just measured.
        # SWP_NOMOVE keeps the test on its original monitor without changing display settings.
        self.assertEqual(calls, [(2000, 0, 0, 0, 1096, 760, 0x0016)])

    def test_window_reads_reject_foreign_identity_and_accept_owned_identity(self):
        for attribute in ['GetWindowRect', 'GetClientRect', 'ClientToScreen']:
            for foreign in [True, False]:
                with self.subTest(attribute=attribute, foreign=foreign):
                    code, namespace, calls = self.execute_window_call(attribute, foreign)
                    if foreign:
                        with self.assertRaisesRegex(RuntimeError, 'owned'):
                            exec(code, namespace)
                        self.assertEqual(calls, [])
                    else:
                        exec(code, namespace)
                        self.assertEqual(len(calls), 1)
                        self.assertEqual(calls[0][0], 2000)

    def test_capture_requires_owned_identity_and_foreground(self):
        tree = ast.parse(Path(target.__file__).read_text(encoding='utf-8'))
        loop = next(n for n in ast.walk(tree) if isinstance(n, ast.For)
                    and any(isinstance(s, ast.Expr) and isinstance(s.value, ast.Call)
                        and isinstance(s.value.func, ast.Attribute) and s.value.func.attr == 'save'
                        for s in n.body))
        index = next(i for i, s in enumerate(loop.body) if isinstance(s, ast.Expr)
                     and isinstance(s.value, ast.Call) and isinstance(s.value.func, ast.Attribute)
                     and s.value.func.attr == 'save')
        code = compile(ast.Module(body=loop.body[index-2:index+1], type_ignores=[]),
                       target.__file__, 'exec')
        for foreign, foreground in [(True, 1000), (False, 1000), (False, 2000)]:
            with self.subTest(foreign=foreign, foreground=foreground):
                b = Boundary(); owner = Owner(b, b.open(10)); owner.refresh()
                captures = []
                namespace = dict(owner=owner, hwnd=1000 if foreign else 2000,
                                 api=SimpleNamespace(front=lambda: foreground),
                                 ImageGrab=SimpleNamespace(grab=lambda **kwargs:
                                     SimpleNamespace(save=lambda image: captures.append(image))),
                                 x=0, y=0, width=720, height=480, image='SYNTH.png')
                if foreign or foreground != 2000:
                    with self.assertRaises((RuntimeError, AssertionError)):
                        exec(code, namespace)
                    self.assertEqual(captures, [])
                else:
                    exec(code, namespace)
                    self.assertEqual(captures, ['SYNTH.png'])

    def test_actual_launch_assigns_job_before_resume_and_preserves_project_env(self):
        b = Boundary()
        process = SimpleNamespace(_handle=b.open(10))
        def popen(command, **kwargs):
            b.calls.append(('popen', command, kwargs))
            return process
        namespace = dict(api=b, H=SimpleNamespace(EXE=Path('SYNTH/app.exe')),
                         project=Path('SYNTH/project.pshot'), env={'SYNTH': 'only'},
                         subprocess=SimpleNamespace(Popen=popen), launch_owned=launch_owned,
                         cast=target.cast, Any=target.Any)
        exec(self.statement('Popen'), namespace)
        self.assertEqual([x[0] for x in b.calls], ['job-create', 'popen', 'job-assign', 'resume'])
        call = b.calls[1]
        self.assertEqual(call[1], ['SYNTH\\app.exe', 'SYNTH\\project.pshot'])
        self.assertEqual(call[2]['env'], {'SYNTH': 'only'})
        self.assertEqual(call[2]['creationflags'], 0x4)


if __name__ == '__main__':
    unittest.main()
