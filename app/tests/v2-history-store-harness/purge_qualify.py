"""Read-only qualification commands, offline private build outputs."""
from pathlib import Path
import hashlib, json, subprocess
ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT/'app/tests/out/v2-history-purge'
HARNESS = ROOT/'app/tests/v2-history-store-harness'
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
commands = [
    ('rustfmt', ['rustfmt','--check','--edition','2021',str(ROOT/'app/src-tauri/src/history_store.rs'),str(HARNESS/'lib.rs')]),
    ('clippy', ['cargo','clippy','--offline','--locked','--all-targets','--manifest-path',str(HARNESS/'Cargo.toml'),'--target-dir',str(OUT/'target'),'--','-D','warnings']),
    ('policy-build', ['rustc','--edition','2021','--test',str(ROOT/'app/tests/history_policy_tests.rs'),'-o',str(OUT/'history-policy-tests.exe')]),
    ('policy-tests', [str(OUT/'history-policy-tests.exe'),'--nocapture']),
]
results = []
for name, cmd in commands:
    r = subprocess.run(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    path = OUT/(name+'.log')
    path.write_bytes(r.stdout)
    results.append(dict(name=name, command=cmd, exit_code=r.returncode, log_sha256=sha(path)))
    print(name, r.returncode, r.stdout.decode(errors='replace'))
(OUT/'qualification.json').write_text(json.dumps(results, indent=2))
raise SystemExit(any(r['exit_code'] for r in results))
