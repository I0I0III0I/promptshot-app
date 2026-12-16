"""Frozen index regression: execute original inline Win32 code with controlled DLL doubles.
Expected RED on the reviewed index, never invokes the app/Win32/desktop.
"""
from pathlib import Path
import re
import subprocess
import sys
from types import SimpleNamespace
import unittest


class LegacyBoundaryTests(unittest.TestCase):
    def test_reviewed_index_does_not_close_foreign_same_title(self):
        self.exercise('native_settings_harness.mjs', 'close')
    def test_reviewed_index_does_not_key_foreign_foreground_same_title(self):
        self.exercise('native_editor_layout.mjs', 'keys')
    def exercise(self, filename, action):
        root = Path(__file__).resolve().parents[2]
        source = subprocess.check_output(['git', 'show', f':app/tests/{filename}'], cwd=root, text=True, encoding='utf-8')
        code = re.search(r'`(import sys;sys\.path\.insert.*?)`', source).group(1)
        code = re.sub(r'\$\{JSON.stringify\(.*?\)\}', "'controlled-boundary'", code)
        code = code.replace('${vk}', '9')
        calls = []
        foreground = SimpleNamespace(restype=None, __call__=None)
        class Foreground:
            def __call__(self): return 999
        q = SimpleNamespace(find_window=lambda *a, **kw: 999,
            u32=SimpleNamespace(PostMessageW=lambda *a: calls.append(('close', *a)) or 1,
                SetForegroundWindow=lambda h: True, GetForegroundWindow=Foreground()))
        h = SimpleNamespace(wintypes=SimpleNamespace(HWND=int), keys=lambda vk: calls.append(('keys', vk)))
        old = {name: sys.modules.get(name) for name in ('quick_harness', 'capture_harness')}
        try:
            sys.modules.update(quick_harness=q, capture_harness=h)
            exec(code, {})
        finally:
            for name, value in old.items():
                if value is None: sys.modules.pop(name, None)
                else: sys.modules[name] = value
        self.assertFalse(calls, f'{action} reached foreign HWND 999 (same title and foreground): {calls}')


if __name__ == '__main__': unittest.main()
