"""Produce a read-only reconciliation of ACL evidence; no fixture mutation."""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'app/tests/out/v2-history-store-acl'

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

runs = sorted(OUT.glob('run-*/receipt.json'))
first = json.loads(runs[0].read_text(encoding='utf-8'))
last_path = runs[-1]
last = json.loads(last_path.read_text(encoding='utf-8'))
baseline = first['witnesses_before']
changed = [name for name, value in baseline.items() if last['witnesses_after'].get(name) != value]
cache = Path.home() / '.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/winapi-0.3.9/src'
api_sources = ['um/aclapi.rs', 'shared/sddl.rs', 'um/securitybaseapi.rs', 'um/processthreadsapi.rs', 'um/winnt.rs', 'um/handleapi.rs', 'um/winbase.rs']
parent_receipt = ROOT / 'app/tests/out/v2-history-store/run-1793384152020893500/receipt.json'
assert sha(parent_receipt) == '3dd13ffa9545180e7f551870142db7aad9d6fdb1ff2203f6ef1c7ef42c96de86'
parent = json.loads(parent_receipt.read_text(encoding='utf-8'))
parent_changed = [name for name, value in parent['witnesses_before'].items() if last['witnesses_after'].get(name) != value]
assert not parent_changed
for name, value in last['sources_sha256'].items():
    assert sha(ROOT / name) == value, name
assert first['sources_sha256']['app\\src-tauri\\src\\history_store.rs'] == '1dcb0682eaf92472777d05de430c28076bb0064d46fc0afc017a5e605b049d20'
assert last['exit_code'] == 0 and not changed
assert last['sources_sha256']['app\\tests\\v2-history-store-harness\\safety_tests.rs'] == '46578978673763f04d6922a4b162d95c180b837a8b0609c52c825f69018876ae'
summary = {
    'final_receipt': str(last_path.relative_to(OUT)),
    'final_receipt_sha256': sha(last_path),
    'parent_receipt_sha256': sha(parent_receipt),
    'test_results': last['test_results'],
    'parent_original_witnesses': len(parent['witnesses_before']),
    'parent_original_witnesses_changed_or_missing': parent_changed,
    'baseline_witnesses': len(baseline),
    'baseline_witnesses_changed_or_missing': changed,
    'final_prior_witnesses': last['prior_witnesses'],
    'final_all_witnesses': last['all_witnesses'],
    'final_changed_prior_witnesses': last['changed_prior_witnesses'],
    'original_19_tests_source_unchanged': True,
    'source_sha256': last['sources_sha256'],
    'clippy_final_log_sha256': sha(OUT / 'clippy-final.log'),
    'cached_api_sources_sha256': {str(cache / name): sha(cache / name) for name in api_sources},
    'all_runs': [{'receipt': str(path.relative_to(OUT)), 'sha256': sha(path), 'exit_code': json.loads(path.read_text(encoding='utf-8'))['exit_code']} for path in runs],
}
(OUT / 'SUMMARY.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: v for k, v in summary.items() if k not in ['cached_api_sources_sha256', 'source_sha256', 'all_runs']}, indent=2))
