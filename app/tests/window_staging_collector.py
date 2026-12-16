"""CSP-safe WGC QA collector: read only same-run private staging PNGs.
No renderer fetch, protocol bypass, CSP edit, UI export or committed-history claim.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json

def sha(data): return hashlib.sha256(data).hexdigest()
def read(path): return json.loads(path.read_text(encoding='utf8'))
def collect(staging, quick_snapshot, source_manifest, output):
    staging=Path(staging).resolve(strict=True); output=Path(output).resolve()
    manifest=read(Path(source_manifest)); bindings={}
    for name in ['quick.rs','history_adapter.rs']:
        matches=[(key,Path(key)) for key in manifest if Path(key).name==name]
        if len(matches)!=1: raise ValueError('unique reviewed source binding required: '+name)
        key,p=matches[0]; digest=sha(p.read_bytes())
        if digest!=manifest[key]: raise ValueError('source binding changed: '+name)
        bindings[str(p)]=digest
    quick=read(Path(quick_snapshot))
    items=quick.get('value',quick)['items']
    if len(items)!=1: raise ValueError('one fresh Quick item required')
    item=items[0]; candidates=[]
    for child in staging.iterdir():
        if not child.is_dir(): continue
        if child.resolve().parent!=staging: raise ValueError('staging link refused')
        record_path=child/'record.json'
        if record_path.resolve().parent!=child.resolve(): raise ValueError('record link refused')
        record=read(record_path)
        if (record['mode'],record['captured_at'],record['width'],record['height'],record['original_bytes'])==(item['mode'],item['at'],item['w'],item['h'],item['bytes']): candidates.append((child,record))
    if len(candidates)!=1: raise ValueError('unique same-run staging/Quick metadata binding required')
    child,record=candidates[0]
    spec=importlib.util.spec_from_file_location('window_png_oracle',Path(__file__).with_name('v2-window-wgc-verify.py'))
    assert spec is not None and spec.loader is not None
    decoder=importlib.util.module_from_spec(spec);spec.loader.exec_module(decoder)
    # Independent literal straight-RGBA source, never pixels manufactured for output.
    row=b''.join(bytes(color)*48 for color in [(200,80,24,255),(199,120,40,128),(40,100,199,64),(0,0,0,0)])
    expected=row*96; artifacts={}; buffers={}
    for name,prefix in [('original.png','original'),('thumbnail.png','thumbnail')]:
        path=child/name
        if path.resolve().parent!=child.resolve(): raise ValueError('PNG link refused')
        data=path.read_bytes()
        if len(data)!=record[prefix+'_bytes']: raise ValueError('staging byte length mismatch')
        w,h,rgba,chunks=decoder.decode(data)
        if (w,h)!=(192,96) or rgba!=expected: raise ValueError('independent RGBA oracle mismatch')
        if (w,h)!=((record['width'],record['height']) if prefix=='original' else (record['thumbnail_width'],record['thumbnail_height'])): raise ValueError('record dimensions mismatch')
        artifacts[name]={'path':str(path),'sha256':sha(data),'rgbaSHA256':sha(rgba),'dimensions':[w,h],'pixelCount':w*h,'chunks':chunks}
        buffers[name]=data
    # Validate everything before creating output; never replace prior evidence.
    output.mkdir(exist_ok=False,parents=True)
    for name,data in buffers.items():
        with (output/name).open('xb') as f: f.write(data)
    receipt={'source':'same-run private STAGING; not UI export, protocol fetch or committed history','quickMetadataMatchesRecord':True,'reviewedSourceBindings':bindings,'recordSHA256':sha((child/'record.json').read_bytes()),'quickSnapshotSHA256':sha(Path(quick_snapshot).read_bytes()),'artifacts':artifacts,'pass':True}
    (output/'collector-receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf8')
    return receipt
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('staging',type=Path);p.add_argument('quick_snapshot',type=Path);p.add_argument('source_manifest',type=Path);p.add_argument('output',type=Path)
    a=p.parse_args(); print(json.dumps(collect(a.staging,a.quick_snapshot,a.source_manifest,a.output),indent=2))
