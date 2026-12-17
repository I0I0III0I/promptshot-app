"""One bounded offline process-crash campaign; no cleanup of existing assets."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import hashlib, json, os, subprocess, sys, time
ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'app/tests/out/v2-history-crash'
OUT.mkdir(exist_ok=True)
MODE = sys.argv[1]
assert MODE in ('red', 'green')
run = OUT / (MODE + '-' + str(time.time_ns()))
run.mkdir()
fixtures = OUT / 'fixtures' / run.name
fixtures.mkdir(parents=True)
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def save(name, value): (run/name).write_text(json.dumps(value, indent=2), encoding='utf-8')
def manifest():
    paths=[]
    for tree in (ROOT/'app/tests/out').glob('v2-history*/fixtures'):
        for parent, dirs, files in os.walk(tree, followlinks=False):
            dirs[:] = [d for d in dirs if not (Path(parent)/d).is_junction() and not (Path(parent)/d).is_symlink()]
            for name in files:
                p=Path(parent)/name
                if not p.is_symlink(): paths.append(p)
    def inspect(p):
        st=p.stat()
        return str(p.relative_to(ROOT)), dict(sha256=sha(p),bytes=st.st_size,file_id=st.st_ino,links=st.st_nlink)
    with ThreadPoolExecutor(max_workers=12) as pool: return dict(pool.map(inspect,paths))
sources=[ROOT/'app/src-tauri/src/history_store.rs', ROOT/'app/src-tauri/src/history_purge.rs', ROOT/'app/src-tauri/src/history_policy.rs', *Path(__file__).parent.glob('*.rs'), *Path(__file__).parent.glob('*.py'), Path(__file__).with_name('Cargo.toml'), Path(__file__).with_name('Cargo.lock')]
source_before={str(p.relative_to(ROOT)):sha(p) for p in sources}
save('sources-before.json', source_before)
for p in sources:
    target=run/'source-snapshot'/p.relative_to(ROOT)
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(p.read_bytes())
if MODE=='green':
    # Exclusive once-only campaign admission: even failure cannot silently retry.
    with (OUT/'CAMPAIGN-ONCE.json').open('x') as f: json.dump(dict(run=str(run),fixtures=str(fixtures),max_abrupt_children=5),f)
before=manifest()
save('before.json',before)
print(json.dumps(dict(phase=MODE,run=str(run),preexisting_files=len(before))),flush=True)
env=os.environ.copy(); env['V2_PURGE_FIXTURES']=str(fixtures)
cmd=['cargo','test','--offline','--locked','--manifest-path',str(Path(__file__).with_name('Cargo.toml')),'--target-dir',str(OUT/'target'),'--lib']
if MODE=='red': cmd+=['crash_tests::sync_failure_preserves_payloads_and_reports_logically_hidden_deferred']
cmd+=['--','--nocapture','--test-threads=1']
r=subprocess.run(cmd,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
(run/'cargo-test.log').write_bytes(r.stdout)
save('execution.json',dict(command=cmd,exit_code=r.returncode,log_sha256=sha(run/'cargo-test.log')))
print(r.stdout.decode(errors='replace'),flush=True)
after=manifest(); save('after.json',after)
changed=[p for p,v in before.items() if after.get(p)!=v]
source_after={str(p.relative_to(ROOT)):sha(p) for p in sources}
executables={str(p.relative_to(ROOT)):sha(p) for p in (OUT/'target/debug/deps').glob('v2_history_store_harness-*.exe')}
receipt=dict(mode=MODE,run=str(run),fixtures=str(fixtures),command=cmd,exit_code=r.returncode,changed_preexisting=changed,preexisting_count=len(before),after_count=len(after),sources_unchanged=source_before==source_after,sources_before=source_before,sources_after=source_after,executables=executables,log_sha256=sha(run/'cargo-test.log'))
outcome=fixtures/'crash-outcomes.json'
if outcome.exists():
    receipt['crashes']=json.loads(outcome.read_text()); receipt['crashes_sha256']=sha(outcome)
save('receipt.json',receipt)
print(json.dumps({k:v for k,v in receipt.items() if k not in ('sources_before','sources_after','crashes')},indent=2),flush=True)
if MODE=='green':
    assert len(receipt.get('crashes',[]))==5
    assert r.returncode==0
else:
    assert r.returncode!=0 and b'sync failure must never authorize physical disposal' in r.stdout
assert not changed and receipt['sources_unchanged']
