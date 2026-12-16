"""Offline evidence runner. Never launches app; never removes old fixtures.
Run from repository root: python app/tests/v2-history-store-harness/run.py
"""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parents[3]
HARNESS = ROOT / 'app/tests/v2-history-store-harness'
OUT = ROOT / 'app/tests/out/v2-history-store-capacity'
FIXTURES = ROOT / 'app/tests/out'

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def manifest():
    # No symlink/junction traversal; never read outside this evidence tree.
    result = {}
    for tree in [FIXTURES / 'v2-history-store/fixtures', FIXTURES / 'v2-history-store-acl/fixtures', OUT / 'fixtures']:
        for parent, dirs, files in os.walk(tree, followlinks=False):
            dirs[:] = [name for name in dirs if not (Path(parent) / name).is_junction() and not (Path(parent) / name).is_symlink()]
            for name in files:
                path = Path(parent) / name
                if path.is_symlink():
                    continue
                if name.lower().endswith('.pshot') or name == 'export.png':
                    stat = path.stat()
                    result[str(path.relative_to(ROOT))] = {'sha256': sha(path), 'bytes': stat.st_size, 'file_id': stat.st_ino, 'links': stat.st_nlink}
    return result

OUT.mkdir(parents=True, exist_ok=True)
run = OUT / ('run-' + str(time.time_ns()))
run.mkdir()
# Existing witnesses from ALL previous runs must remain bit/identity identical.
before = manifest()
command = ['cargo', 'test', '--offline', '--locked', '--manifest-path', str(HARNESS / 'Cargo.toml'), '--target-dir', str(OUT / 'target'), '--', '--nocapture', *(__import__('sys').argv[1:])]
result = subprocess.run(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
(run / 'cargo-test.log').write_bytes(result.stdout)
after = manifest()
changed = [name for name, value in before.items() if after.get(name) != value]
sources = [ROOT / 'app/src-tauri/src/history_store.rs', ROOT / 'app/src-tauri/src/history_policy.rs', *[HARNESS / name for name in ['Cargo.toml', 'Cargo.lock', 'lib.rs', 'safety_tests.rs', 'acl_tests.rs', 'capacity_tests.rs', 'capacity_run.py', 'run.py']]]
text = result.stdout.decode('utf-8', errors='replace')
summary = re.findall(r'test result: (.*)', text)
receipt = {'command': command, 'exit_code': result.returncode, 'test_results': summary, 'prior_witnesses': len(before), 'all_witnesses': len(after), 'changed_prior_witnesses': changed, 'witnesses_before': before, 'witnesses_after': after, 'sources_sha256': {str(path.relative_to(ROOT)): sha(path) for path in sources}, 'cargo_log_sha256': sha(run / 'cargo-test.log')}
path = run / 'receipt.json'
path.write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
assert json.loads(path.read_text(encoding='utf-8')) == receipt
print(json.dumps({'receipt': str(path), 'receipt_sha256': sha(path), 'exit_code': result.returncode, 'test_results': summary, 'prior_witnesses': len(before), 'all_witnesses': len(after), 'changed_prior_witnesses': changed, 'sources_sha256': receipt['sources_sha256']}, indent=2))
raise SystemExit(result.returncode or bool(changed))
