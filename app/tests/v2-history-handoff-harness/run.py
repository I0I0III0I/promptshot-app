"""Offline exact-source executor; never imports app/native runner or launches app.
Run from any directory: python -B app/tests/v2-history-handoff-harness/run.py
All existing fixtures preserved. Build target: PROMPTSHOT_HANDOFF_TARGET, else app/tests/out.
"""
from pathlib import Path
import ast, hashlib, json, os, re, subprocess, sys, time
ROOT=Path(__file__).resolve().parents[3]
HARNESS=Path(__file__).resolve().parent
OUT=ROOT/'tests/out/v2-history-handoff'
ANCHOR=ROOT/'app/tests/out'
# Dossier cible cargo : variable PROMPTSHOT_HANDOFF_TARGET, sinon sous app/tests/out (jamais versionné).
TARGET=Path(os.environ.get('PROMPTSHOT_HANDOFF_TARGET',str(ROOT/'app/tests/out/v2-history-handoff-target')))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def files(tree):
    for parent,dirs,names in os.walk(tree,followlinks=False):
        dirs[:]=[d for d in dirs if not (Path(parent)/d).is_symlink() and not (Path(parent)/d).is_junction()]
        for n in names:
            p=Path(parent)/n
            if p.is_symlink() or p.is_junction():raise RuntimeError('reparse leaf')
            yield p

def snapshot(roots):
    result={}
    for root in roots:
        for p in files(root):
            st=p.stat()
            result[str(p.relative_to(ROOT))]={'sha256':sha(p),'size':st.st_size,'file_id':st.st_ino,'links':st.st_nlink}
    return result

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    evidence=OUT/('execution-'+str(time.time_ns()));evidence.mkdir()
    old_runs=list(ANCHOR.glob('v2-handoff-*'))
    prepared=ANCHOR/'v2-history-final-preflight/offline-1793716642692451400'
    preserved_roots=[*old_runs,prepared]
    old=snapshot(preserved_roots)
    rust=['lib.rs','project.rs','project_background.rs','history_store.rs','history_policy.rs','history_purge.rs','history_adapter.rs','history_runtime.rs','history_witness.rs','test_webview_profile.rs','test_diagnostic.rs','test_history_handoff.rs']
    sources=[ROOT/'app/src-tauri/src'/n for n in rust]+list(HARNESS.glob('*.rs'))+list(HARNESS.glob('*.py'))+[HARNESS/'Cargo.toml',HARNESS/'Cargo.lock',HARNESS/'prepare.ts',ROOT/'app/src/editor/model/pshot.ts']+list((ANCHOR/'v2-history-handoff-input-prepared').glob('*'))
    sources.extend([prepared/'native_project_admission.rs',prepared/'synthetic.pshot',prepared/'synthetic.png'])
    project=(ROOT/'app/src-tauri/src/project.rs').read_text(encoding='utf8')
    exact=project[project.index('use std::path'):project.index('fn atomic_write(')].replace('include!("project_background.rs");','include!(r#"'+(ROOT/'app/src-tauri/src/project_background.rs').as_posix()+'"#);')
    assert (prepared/'native_project_admission.rs').read_text(encoding='utf8').startswith(exact), 'native validator source drift'
    before={str(p.relative_to(ROOT)):sha(p) for p in sources}
    commands=[['cargo','test','--offline','--locked','--manifest-path',str(HARNESS/'Cargo.toml'),'--target-dir',str(TARGET),'--','--nocapture','--test-threads=1'],[sys.executable,'-B',str(HARNESS/'controller_tests.py')]]
    logs=[]
    for index,command in enumerate(commands):
        r=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=180)
        log=evidence/f'{index}.log';log.write_bytes(r.stdout)
        logs.append({'command':command,'exit_code':r.returncode,'log':str(log.relative_to(ROOT)),'sha256':sha(log),'results':re.findall(r'test result: (.*)',r.stdout.decode(errors='replace'))})
        print(r.stdout.decode(errors='replace'))
    after={str(p.relative_to(ROOT)):sha(p) for p in sources}
    prior_after=snapshot(preserved_roots)
    changed=[name for name,value in old.items() if prior_after.get(name)!=value]
    new_runs=[p for p in ANCHOR.glob('v2-handoff-*') if p not in old_runs]
    result_paths=[p/'result/receipt.json' for p in new_runs if (p/'result/receipt.json').exists()]
    product_lib=(ROOT/'app/src-tauri/src/lib.rs').read_text()
    assert 'mod test_history_handoff' not in product_lib,'test-only module accidentally wired'
    store=(ROOT/'app/src-tauri/src/history_store.rs').read_text()
    assert 'pub fn open(root: &Path)' in store and 'native::verify_private' in store
    receipt={'logs':logs,'source_before':before,'source_after':after,'source_unchanged':before==after,'prior_files':len(old),'prior_changed':changed,'new_runs':[str(p.relative_to(ROOT)) for p in new_runs],'successful_campaigns':[str(p.relative_to(ROOT)) for p in result_paths],'native_application_launched':False,'product_module_registered':False,'build_target':str(TARGET),'fixture_file_manifest':snapshot(new_runs)}
    dst=evidence/'receipt.json';dst.write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf8')
    assert json.loads(dst.read_text(encoding='utf8'))==receipt
    passed=all(x['exit_code']==0 for x in logs) and before==after and not changed and len(result_paths)==1
    print(json.dumps({'passed':passed,'receipt':str(dst),'prior_files_unchanged':len(old) if not changed else False,'successful_campaigns':len(result_paths)},indent=2))
    return 0 if passed else 1
if __name__=='__main__':raise SystemExit(main())
