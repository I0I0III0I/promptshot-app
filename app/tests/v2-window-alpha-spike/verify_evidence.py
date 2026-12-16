"""Offline evidence replay/mutation checks; never launches a process or reads pixels."""
import hashlib,json,platform,sys
from pathlib import Path
from oracle import analyze,W,H,EXPECTED_BGRA
HERE=Path(__file__).resolve().parent
OUT=HERE.parent/'out/v2-window-alpha-spike'
C=OUT/'campaign-02'

def main():
    report={'environment':{'windows_version':list(sys.getwindowsversion()),'machine':platform.machine(),'python':sys.version},'replay':{},'mutations':{}}
    for label in ('baseline','occluded'):
        raw=(C/f'{label}.bgra').read_bytes();san=(C/f'{label}.sanitized.rgba').read_bytes()
        replay=analyze(raw,san,label=='occluded');report['replay'][label]=replay
        assert replay['pass']
    raw=(C/'baseline.bgra').read_bytes();san=(C/'baseline.sanitized.rgba').read_bytes()
    opaque=bytearray(raw);opaque[3::4]=bytes([255])*(W*H)
    report['mutations']['opaque_alpha_rejected']=not analyze(opaque,san)['pass']
    dirty=bytearray(san);dirty[144*4]=123
    report['mutations']['dirty_transparent_rgb_rejected']=not analyze(raw,dirty)['pass']
    rgb=bytearray(raw);rgb[10*4]^=1
    report['mutations']['wrong_rgb_rejected']=not analyze(rgb,san)['pass']
    report['mutations']['stale_baseline_as_occluded_rejected']=not analyze(raw,san,True)['pass']
    report['mutations']['bad_extent_rejected']=not analyze(raw[:-1],san)['pass']
    assert all(report['mutations'].values())
    other=(C/'occluded.bgra').read_bytes()
    diffs=[i//4 for i in range(0,len(raw),4) if raw[i:i+4]!=other[i:i+4]]
    report['occlusion_changed_pixel_count']=len(diffs)
    report['only_fresh_4x4_marker_changed']=diffs==[y*W+x for y in range(4) for x in range(4)]
    assert report['only_fresh_4x4_marker_changed']
    receipt=json.loads((C/'custody-final.json').read_text())
    assert receipt['cleanup_verified'] and receipt['same_creation_filetime'] and receipt['topology_unchanged'] and receipt['status']=='PASS'
    report['verified_status']='PASS'
    (OUT/'verification.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    # Record the exact locally inspected generated bindings and core null ABI semantics.
    cache=Path.home()/'.cargo/registry/src/index.crates.io-1949cf8c6b5b557f'
    bindings={
      'windows-0.61.3/src/Windows/Win32/System/WinRT/Graphics/Capture/mod.rs':['pub unsafe fn CreateForWindow'],
      'windows-0.61.3/src/Windows/Graphics/Capture/mod.rs':['pub fn CreateFreeThreaded','pub fn TryGetNextFrame','pub fn StartCapture','pub fn SetIsCursorCaptureEnabled'],
      'windows-0.61.3/src/Windows/Win32/System/WinRT/Direct3D11/mod.rs':['pub unsafe fn CreateDirect3D11DeviceFromDXGIDevice','pub unsafe fn GetInterface'],
      'windows-0.61.3/src/Windows/Win32/Graphics/Direct3D11/mod.rs':['pub unsafe fn D3D11CreateDevice<','pub unsafe fn Map<','pub unsafe fn CreateTexture2D('],
      'windows-core-0.61.2/src/type.rs':['unsafe fn from_abi(abi: Self::Abi) -> Result<Self> {'],
    }
    api=[]
    for rel,needles in bindings.items():
        p=cache/rel;data=p.read_bytes();lines=data.decode().splitlines()
        api.append({'path':str(p),'sha256':hashlib.sha256(data).hexdigest(),'excerpts':[{'line':i+1,'text':'\n'.join(lines[i:i+12])}for i,line in enumerate(lines)if any(n in line for n in needles)]})
    (OUT/'cached-api-inspection.json').write_text(json.dumps(api,indent=2),encoding='utf-8')
    paths=[p for p in HERE.rglob('*') if p.is_file() and '__pycache__' not in p.parts]
    paths += [p for p in OUT.rglob('*') if p.is_file() and not any(x in p.parts for x in ('target','private-temp','__pycache__')) and p.name!='SHA256SUMS.txt']
    paths += [OUT/'target/debug/v2-window-alpha-spike.exe']
    paths=sorted(set(paths))
    lines=[f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.relative_to(HERE.parents[2]).as_posix()}' for p in paths]
    (OUT/'SHA256SUMS.txt').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    # Verify each just-published manifest entry against file bytes.
    for line in (OUT/'SHA256SUMS.txt').read_text().splitlines():
        digest,rel=line.split('  ',1);assert hashlib.sha256((HERE.parents[2]/rel).read_bytes()).hexdigest()==digest
    print(json.dumps({'status':'PASS','mutation_checks':report['mutations'],'marker_changed_pixels':len(diffs),'manifest_entries':len(paths),'exe_sha256':hashlib.sha256((OUT/'target/debug/v2-window-alpha-spike.exe').read_bytes()).hexdigest()},indent=2))
if __name__=='__main__':main()
