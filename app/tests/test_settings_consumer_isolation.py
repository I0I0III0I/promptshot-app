"""Execute the real consumer setup without Windows, GUI, or process launch."""
import argparse
import ast
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch


class ConsumerIsolationTests(unittest.TestCase):
    def test_mires_directory_is_owned_by_the_fresh_run(self):
        source = Path(__file__).with_name('settings_consumers_harness.py')
        tree = ast.parse(source.read_text(encoding='utf-8'))
        main = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'main')
        # Run the exact setup before the launch/try boundary; do not emulate it.
        boundary = next(i for i, n in enumerate(main.body) if isinstance(n, ast.Try))
        setup = ast.Module(body=main.body[:boundary], type_ignores=[])
        parent = source.parent / 'out' / 'consumer-isolation-unit'
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as temporary:
            root = Path(temporary)
            old = root / 'preexisting'; old.mkdir()
            marker = old / '_mire_0.ppm'; marker.write_bytes(b'preserve pre-existing fixture')
            h = SimpleNamespace(OUT=root / 'runs', HERE=old, EXE=root / 'promptshot.exe', monitors=lambda: [])
            h.EXE.write_bytes(b'SYNTH executable placeholder, never launched')
            q = SimpleNamespace(settings=lambda **kwargs: None)
            namespace = dict(argparse=argparse, subprocess=SimpleNamespace(check_output=lambda *a, **k: b'no matching process'),
                             H=h, Q=q, os=__import__('os'), hashlib=__import__('hashlib'))
            with patch('sys.argv', [str(source), 'SYNTH_ISOLATED', '--armed']):
                exec(compile(setup, str(source), 'exec'), namespace)
            run = h.OUT / 'settings-consumers' / 'SYNTH_ISOLATED'
            self.assertEqual(h.HERE, run / 'mires')
            self.assertTrue(h.HERE.is_dir())
            self.assertEqual(marker.read_bytes(), b'preserve pre-existing fixture')


if __name__ == '__main__':
    unittest.main()
