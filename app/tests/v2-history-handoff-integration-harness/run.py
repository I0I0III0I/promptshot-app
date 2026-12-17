"""Source-bound offline integration executor. No product binary or app run."""
from pathlib import Path
import hashlib,json,os,subprocess,sys,time
ROOT=Path(__file__).resolve().parents[3]
HERE=Path(__file__).resolve().parent
OUT=ROOT/'tests/out/v2-history-handoff-integration'
# Dossiers cibles cargo : variables d'environnement, sinon sous app/tests/out (jamais versionné).
TARGET=Path(os.environ.get('PROMPTSHOT_HANDOFF_TARGET',str(ROOT/'app/tests/out/v2-history-handoff-target')))
PRODUCT_TARGET=Path(os.environ.get('PROMPTSHOT_HANDOFF_PRODUCT_TARGET',str(ROOT/'app/tests/out/v2-history-handoff-product-check')))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    OUT.mkdir(parents=True,exist_ok=True);run=OUT/f'execution-{time.time_ns()}';run.mkdir()
    source=ROOT/'app/src-tauri/src/test_history_handoff.rs'
    extracted='\n'.join(x for x in source.read_text(encoding='utf8').splitlines() if not x.startswith('//!'))+'\n'
    target=HERE/'extracted_core_v2.rs'
    if target.exists() and target.read_text(encoding='utf8')!=extracted:raise RuntimeError('extracted core drift: generate a fresh source-bound version explicitly')
    if not target.exists():target.write_text(extracted,encoding='utf8')
    def actual_function(path,name):
        text=path.read_text(encoding='utf8');start=text.index('fn '+name+'(');opening=text.index('{',start);level=1;i=opening+1
        while level:
            level+=(text[i]=='{')-(text[i]=='}');i+=1
        return text[start:i]+'\n'
    helpers=actual_function(ROOT/'app/src-tauri/src/lib.rs','select_private_history_root')+actual_function(ROOT/'app/src-tauri/src/history_adapter.rs','private_store_root')
    hp=HERE/'extracted_helpers.rs'
    if hp.exists() and hp.read_text(encoding='utf8')!=helpers:raise RuntimeError('actual helper source drift')
    if not hp.exists():hp.write_text(helpers,encoding='utf8')
    def snapshot(trees):
        result={}
        for tree in trees:
            for p in tree.rglob('*'):
                if p.is_symlink() or p.is_junction():raise RuntimeError('reparse prior fixture')
                if p.is_file():
                    st=p.stat();result[str(p.relative_to(ROOT))]=(sha(p),st.st_size,st.st_ino,st.st_nlink)
        return result
    prior_trees=list((ROOT/'app/tests/out').glob('v2-handoff-*'))+[ROOT/'app/tests/out/v2-history-final-preflight/offline-1793716642692451400']
    prior_before=snapshot(prior_trees)
    sources=[source,ROOT/'app/src-tauri/src/lib.rs' ,ROOT/'app/src-tauri/src/history_adapter.rs',ROOT/'app/src-tauri/src/history_witness.rs',ROOT/'app/src-tauri/src/test_webview_profile.rs',ROOT/'app/src-tauri/src/capture.rs',*HERE.glob('*.py'),*HERE.glob('*.rs'),*list((ROOT/'app/tests/v2-history-handoff-harness').glob('*'))]
    sources += [ROOT/'app/src-tauri/src'/n for n in ('history_store.rs','history_policy.rs','history_purge.rs','history_runtime.rs','project.rs','project_background.rs','test_diagnostic.rs')]
    sources += list((ROOT/'app/tests/out/v2-history-handoff-input-prepared').glob('*'))
    sources=[p for p in sources if p.is_file()];before={str(p.relative_to(ROOT)):sha(p) for p in sources}
    commands=[['cargo','test','--offline','--locked','--manifest-path',str(ROOT/'app/tests/v2-history-handoff-harness/Cargo.toml'),'--target-dir',str(TARGET),'--','--nocapture','--test-threads=1'],[sys.executable,'-B',str(HERE/'integration_red.py')],[sys.executable,'-B',str(ROOT/'app/tests/v2-history-handoff-harness/controller_tests.py')]]
    commands.append(['cargo','check','--offline','--locked','--tests','--manifest-path',str(ROOT/'app/src-tauri/Cargo.toml'),'--target-dir',str(PRODUCT_TARGET)])
    logs=[]
    for i,cmd in enumerate(commands):
        r=subprocess.run(cmd,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=240);(run/f'{i}.log').write_bytes(r.stdout);print(r.stdout.decode(errors='replace'));logs.append(dict(command=cmd,exit_code=r.returncode,log=str((run/f'{i}.log').relative_to(ROOT))))
    after={str(p.relative_to(ROOT)):sha(p) for p in sources}
    prior_after=snapshot(prior_trees)
    require_prior=prior_before==prior_after
    receipt=dict(prior_files=len(prior_before),prior_files_unchanged=require_prior,logs=logs,source_before=before,source_after=after,source_unchanged=before==after,native_application_launched=False,native_runtime_qualified=False)
    (run/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf8')
    print(json.dumps({'passed':all(x['exit_code']==0 for x in logs) and before==after and require_prior,'receipt':str(run/'receipt.json')},indent=2))
    return 0 if all(x['exit_code']==0 for x in logs) and before==after and require_prior else 1
if __name__=='__main__':raise SystemExit(main())
