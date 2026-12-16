"""Offline purge campaign. Fresh run-owned fixture allocation; no cleanup."""
from pathlib import Path
import hashlib, json, os, subprocess, sys, time
ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'app/tests/out/v2-history-purge'
OUT.mkdir(exist_ok=True)
run = OUT / ('run-' + str(time.time_ns()))
run.mkdir()
fixtures = OUT / 'fixtures' / run.name
fixtures.mkdir(parents=True)
(fixtures / 'external.pshot').write_bytes(b'SYNTH NEVER DELETE PROJECT')
(fixtures / 'outside.png').write_bytes(b'SYNTH NEVER DELETE EXTERNAL')
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def manifest():
    from concurrent.futures import ThreadPoolExecutor
    paths = []
    trees = [ROOT / 'app/tests/out' / name / 'fixtures' for name in ['v2-history-store','v2-history-store-acl','v2-history-store-capacity','v2-history-purge']]
    for tree in trees:
        for parent, dirs, files in os.walk(tree, followlinks=False):
            dirs[:] = [d for d in dirs if not (Path(parent)/d).is_junction() and not (Path(parent)/d).is_symlink()]
            for name in files:
                p = Path(parent)/name
                if p.is_symlink(): continue
                paths.append(p)
    def inspect(p):
        s = p.stat()
        return str(p.relative_to(ROOT)), dict(sha256=sha(p), bytes=s.st_size, file_id=s.st_ino, links=s.st_nlink)
    with ThreadPoolExecutor(max_workers=12) as pool:
        return dict(pool.map(inspect, paths))
sources = [ROOT/'app/src-tauri/src/history_purge.rs', ROOT/'app/src-tauri/src/history_store.rs', ROOT/'app/src-tauri/src/history_policy.rs', *Path(__file__).parent.glob('*.rs'), *Path(__file__).parent.glob('*.py'), Path(__file__).with_name('Cargo.toml'), Path(__file__).with_name('Cargo.lock')]
before_sources = {str(p.relative_to(ROOT)): sha(p) for p in sources}
(run/'sources-before.json').write_text(json.dumps(before_sources, indent=2))
before = manifest()
(run/'before.json').write_text(json.dumps(before, indent=2))
env = os.environ.copy()
env['V2_PURGE_FIXTURES'] = str(fixtures)
cmd = ['cargo','test','--offline','--locked','--manifest-path',str(Path(__file__).with_name('Cargo.toml')),'--target-dir',str(OUT/'target'), *sys.argv[1:], '--','--nocapture']
r = subprocess.run(cmd, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
(run/'cargo-test.log').write_bytes(r.stdout)
after = manifest()
changed = [p for p,v in before.items() if after.get(p) != v]
seed_assets = {}
new_witness_mismatches = []
for snapshot in fixtures.glob('*/seed-before.json'):
    for relative, data in json.loads(snapshot.read_text()).items():
        p = snapshot.parent / relative
        name = str(p.relative_to(ROOT))
        data = bytes(data)
        prior = dict(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        final = after.get(name)
        seed_assets[name] = dict(before=prior, after=final)
        if relative.startswith('witness') and (not final or any(final[k] != v for k,v in prior.items())):
            new_witness_mismatches.append(name)
(run/'seed-assets.json').write_text(json.dumps(seed_assets, indent=2))
after_sources = {str(p.relative_to(ROOT)): sha(p) for p in sources}
executables = {str(p.relative_to(ROOT)): sha(p) for p in (OUT/'target/debug/deps').glob('v2_history_store_harness-*.exe')}
receipt = dict(executables_sha256=executables, command=cmd, fixtures=str(fixtures), exit_code=r.returncode, changed_prior_files=changed, new_witness_mismatches=new_witness_mismatches, seed_assets_sha256=sha(run/'seed-assets.json'), sources_before=before_sources, sources_after=after_sources, sources_unchanged=before_sources==after_sources, before=before, after=after, log_sha256=sha(run/'cargo-test.log'))
(run/'receipt.json').write_text(json.dumps(receipt, indent=2))
print(r.stdout.decode(errors='replace'))
print(json.dumps(dict(run=str(run), exit_code=r.returncode, prior_files=len(before), after_files=len(after), changed_prior_files=changed, sources_unchanged=receipt['sources_unchanged'])))
sys.exit(r.returncode or bool(changed) or bool(new_witness_mismatches) or not receipt['sources_unchanged'])
