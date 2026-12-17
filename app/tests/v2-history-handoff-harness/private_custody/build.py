"""Offline, tiny rustc link against existing cache; never builds or runs app."""
from pathlib import Path
import os, subprocess, json, hashlib
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
OUT=ROOT/'tests/out/v2-history-custody-extension'
# Dépendances déjà compilées par run.py (même variable PROMPTSHOT_HANDOFF_TARGET).
DEPS=Path(os.environ.get('PROMPTSHOT_HANDOFF_TARGET',str(ROOT/'app/tests/out/v2-history-handoff-target')))/'debug/deps'
def main():
    if (OUT/'qualification-attempt.json').exists():raise RuntimeError('executed source/executable freeze is immutable')
    from controller import source_paths
    paths=source_paths()+list(HERE.glob('*.py'))+list(HERE.glob('*.rs'))
    paths += [ROOT/'app/tests/out/v2-history-final-preflight/offline-1793716642692451400/native_project_admission.rs',ROOT/'app/tests/out/v2-history-handoff-input-prepared/synthetic.png',ROOT/'app/tests/out/v2-history-handoff-input-prepared/synthetic.pshot']
    frozen={str(p.relative_to(ROOT)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
    cmd=['rustc','--edition=2021','--crate-name','private_history_pipe_child',str(HERE/'pipe_child.rs'),'-L','dependency='+str(DEPS),'-o',str(OUT/'pipe_child.exe')]
    refs={}
    for n in ['serde','serde_json','sha2','png','image','base64']:
        paths=list(DEPS.glob('lib'+n+'-*.rlib'))
        if n=='png': paths=[p for p in paths if 'png-0.17.' in p.with_name(p.name[3:]).with_suffix('.d').read_text()]
        if len(paths)!=1:raise RuntimeError('ambiguous/missing exact cached crate '+n+': '+repr(paths))
        refs[n]=str(paths[0]);cmd+=['--extern',n+'='+str(paths[0])]
    env={**os.environ,'CARGO_MANIFEST_DIR':str(ROOT/'app/tests/v2-history-handoff-harness')}
    p=subprocess.run(cmd,env=env,capture_output=True,timeout=90)
    (OUT/'rustc.log').write_bytes(p.stdout+p.stderr)
    print((p.stdout+p.stderr).decode(errors='replace'));print('rustc exit',p.returncode)
    if any(hashlib.sha256((ROOT/p).read_bytes()).hexdigest()!=h for p,h in frozen.items()):raise RuntimeError('source drift during rustc')
    manifest={'command':cmd,'extern':refs,'exit_code':p.returncode,'CARGO_MANIFEST_DIR':env['CARGO_MANIFEST_DIR'],'frozen_sources':frozen}
    if p.returncode==0:manifest['exe_sha256']=hashlib.sha256((OUT/'pipe_child.exe').read_bytes()).hexdigest()
    (OUT/'build.json').write_text(json.dumps(manifest,indent=2))
    return p.returncode
if __name__=='__main__':raise SystemExit(main())
