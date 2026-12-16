"""Read back exact R1 evidence; no capture, input or new native campaign."""
import json
from pathlib import Path
HERE=Path(__file__).resolve().parent
root=HERE.parent/'out/v3-scroll-spike'
out=root/'r1-vertical-01'
r=json.loads((out/'report.json').read_text())
s=json.loads((out/'state-000000.json').read_text())
b=json.loads((root/'r1-boundaries/results.json').read_text())
assert b['status']=='PASS'
assert r['status']=='FAIL' and 'target occluded' in r['error']
assert not r['steps'] and s['events']==[] and s['offset']==0
frames=list(out.glob('frame-*.rgb'))+list(out.glob('frame-*.png'))
assert not frames and not (out/'result.rgb').exists() and not (out/'result.png').exists()
assert r['cleanup']['popen_returncode']==0
assert r['cleanup']['owned_visible_hwnds']==[] and r['cleanup']['job_empty_verified']
for name in ['probe.py','target.py','state_protocol.py','stitch_cli.rs']:
    assert (out/name).read_bytes()==(HERE/name).read_bytes()
assert (out/'scroll_stitch.rs').read_bytes()==(HERE.parents[1]/'src-tauri/src/scroll_stitch.rs').read_bytes()
(root/'r1-boundaries/boundary_tests_r1.py').write_bytes((HERE/'boundary_tests_r1.py').read_bytes())
summary={'boundary_status':b['status'],'native_status':r['status'],'events':len(s['events']),'frames':len(frames),'offset':s['offset'],'elapsed_ms':r['elapsed_ms'],'cleanup':r['cleanup'],'executed_source_copies_equal':True,'historical_reports_present':all((root/name/'report.json').is_file() for name in ['vertical-01','vertical-02'])}
(root/'r1-boundaries/verification.json').write_text(json.dumps(summary,indent=2))
print(json.dumps(summary,indent=2))
