"""Prepare ONLY the CSP collector delta in a fresh copy of the sealed native01 runner.
Does not launch/import the native runner or change historical executed evidence.
The destination must later receive a newly qualified candidate, seals and prerequisites.
"""
from pathlib import Path
import ast,difflib,hashlib,json,sys

def prepare(source_run,destination):
    source_run=Path(source_run).resolve(strict=True);destination=Path(destination).resolve()
    source=source_run/'native.py';data=source.read_bytes()
    seal=json.loads((source_run/'prelaunch-seal.json').read_text())['executedFiles']
    entries=[digest for name,digest in seal.items() if Path(name).resolve()==source]
    if entries!=[hashlib.sha256(data).hexdigest()]: raise ValueError('sealed runner changed or missing binding')
    old=''' v=render('quick-png-protocol','quick',"(async()=>{const a=await window.__TAURI_INTERNALS__.invoke('quick_list');if(a.length!==1)throw Error('one fresh Quick item required');const out={items:a};for(const [k,p] of [['original','/full'],['thumbnail','']]){let b=await(await fetch('http://quick.localhost/'+a[0].id+p)).arrayBuffer();out[k]=btoa(String.fromCharCode(...new Uint8Array(b)));}return out})()")
 for k in ['original','thumbnail']:
  path=O/(k+'.png');path.write_bytes(base64.b64decode(v['value'][k]));rgba_oracle(path,'quick-'+k)
'''
    new=''' # CSP-safe collector: the same-run private staging source, NOT a UI export.
 from window_staging_collector import collect
 put('collector-quick-snapshot.json',q)
 stage=trace/'history-data/history-v1/staging'
 wait(lambda: stage.is_dir() and len(list(stage.glob('*/record.json')))==1,10)
 collected=collect(stage,O/'collector-quick-snapshot.json',O/'source-freeze.json',O/'staging-collected')
 event('staging-png-collector',collected)
 for k in ['original','thumbnail']:
  path=O/(k+'.png');path.write_bytes((O/'staging-collected'/(k+'.png')).read_bytes());rgba_oracle(path,'staging-'+k)
'''
    text=data.decode('utf8')
    if text.count(old)!=1: raise ValueError('exact historical collector block required')
    corrected=text.replace(old,new)
    if 'fetch(' in corrected: raise ValueError('unexpected remaining renderer fetch')
    ast.parse(corrected)
    destination.mkdir(exist_ok=False,parents=True)
    (destination/'native.py').write_text(corrected,encoding='utf8',newline='\n')
    for name in ['window_staging_collector.py','v2-window-wgc-verify.py']:
        (destination/name).write_bytes(Path(__file__).with_name(name).read_bytes())
    delta=''.join(difflib.unified_diff(text.splitlines(True),corrected.splitlines(True),fromfile='sealed-native01/native.py',tofile='fresh-run/native.py'))
    (destination/'collector-only.diff').write_text(delta,encoding='utf8')
    receipt={'sourceRunnerSHA256':hashlib.sha256(data).hexdigest(),'preparedRunnerSHA256':hashlib.sha256((destination/'native.py').read_bytes()).hexdigest(),'onlyCollectorBlockChanged':True,'appLaunched':False,'requiresFreshCandidateAndSeals':True,'noCSPChange':True}
    (destination/'preparation-receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf8')
    return receipt
if __name__=='__main__': print(json.dumps(prepare(*sys.argv[1:]),indent=2))
