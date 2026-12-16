"""Read-only verification of native receipts; new summary only, no cleanup."""
from pathlib import Path
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'app/tests/out/v2-history-store-capacity'

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

runs = []
for path in sorted(OUT.glob('run-*/receipt.json')):
    value = json.loads(path.read_text(encoding='utf-8'))
    log = path.parent / 'cargo-test.log'
    assert sha(log) == value['cargo_log_sha256']
    assert not value['changed_prior_witnesses']
    runs.append((path, value))
final_path, final = runs[-1]
assert final['exit_code'] == 0
text = (final_path.parent / 'cargo-test.log').read_text(encoding='utf-8')
named = re.findall(r'^test ([\w:]+) \.\.\. ok$', text, re.M)
assert len(named) == 26 and '26 passed; 0 failed; 0 ignored' in text
for name, digest in final['sources_sha256'].items():
    assert sha(ROOT / name) == digest, name
for name, value in final['witnesses_after'].items():
    path = ROOT / name
    stat = path.stat()
    assert {'sha256': sha(path), 'bytes': stat.st_size, 'file_id': stat.st_ino, 'links': stat.st_nlink} == value, name
original = runs[0][1]['witnesses_before']
assert len(original) == 155
assert all(final['witnesses_after'].get(k) == v for k, v in original.items())
clippy = OUT / 'clippy.log'
assert 'Finished' in clippy.read_text(encoding='utf-8')
assert 'error:' not in clippy.read_text(encoding='utf-8')
summary = {
    'outcome': 'R1_FIXED_FOR_BOUNDED_STANDALONE_STORE_PARENT_REVIEW_REQUIRED',
    'final_receipt': str(final_path.relative_to(ROOT)),
    'final_receipt_sha256': sha(final_path),
    'final_log_sha256': final['cargo_log_sha256'],
    'native_tests_passed': len(named), 'native_test_names': named,
    'original_witnesses_preserved': len(original),
    'live_witnesses_verified': len(final['witnesses_after']),
    'witness_fields': ['sha256', 'bytes', 'file_id', 'links'],
    'source_sha256': final['sources_sha256'],
    'summarizer_sha256': sha(Path(__file__)),
    'clippy_log_sha256': sha(clippy),
    'runs': [{'receipt': str(p.relative_to(ROOT)), 'sha256': sha(p), 'exit_code': r['exit_code'], 'test_results': r['test_results']} for p, r in runs],
    'budgets': {
        'transaction_slots_including_failures': 512,
        'audit_nodes': 3 + 5 * 512,
        'max_encoded_and_record_bytes_excluding_filesystem_overhead': 512 * (9 * 1024 * 1024 + 4096),
        'cursor_id_payload_bytes': 512 * 32,
        'page_max_records_and_png_pairs': 32,
        'png_decoder_budget_bytes': 128 * 1024 * 1024,
        'png_output_max_bytes': 128 * 1024 * 1024,
        'encoded_pair_max_bytes': 9 * 1024 * 1024,
    },
    'no_app_integration_commit_purge_or_network': True,
    'limits': ['Windows target only', 'Tiny PNG fixtures, not maximum PNG RSS/latency qualification', 'Full-store read-only when 512 slots consumed; no recovery/purge provided', 'Existing same-account and power-loss exclusions remain'],
    'issues': ['Pagination RED is missing-method compile failure, not behavioral RED; capacity and admission RED are native behavioral failures', 'A strengthened malformed-JSON test initially expected InvalidData; serde_json converts truncated JSON to UnexpectedEof. Corrected test only; failed run retained', 'Full-file run.py replacement was refused by the partial-read safety gate; targeted patches applied instead'],
}
path = OUT / 'SUMMARY.json'
with path.open('x', encoding='utf-8') as file:
    json.dump(summary, file, indent=2)
    file.write('\n')
print(json.dumps({'summary': str(path), 'sha256': sha(path), 'tests': len(named), 'original_witnesses': len(original), 'live_witnesses': len(final['witnesses_after']), 'budgets': summary['budgets']}, indent=2))
