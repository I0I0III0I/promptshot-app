"""Offline readback only. Never opens a window or sends input."""
import json, hashlib, re
from pathlib import Path
import numpy as np
from PIL import Image
from probe import oracle
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent/'out/v3-scroll-content'
summary={}
for axis in ('vertical','horizontal'):
    out=ROOT/(axis+'-01')
    r=json.loads((out/'report.json').read_text())
    states=[json.loads(p.read_text()) for p in sorted(out.glob('state-*.json'))]
    frames=sorted(out.glob('frame-*.rgb'))
    offsets=[0]+[s['offset_after_oracle'] for s in r['steps']]
    full=oracle(640,1800) if axis=='vertical' else oracle(1800,480)
    retained=[]
    for i,p in enumerate(frames):
        a=np.frombuffer(p.read_bytes(),np.uint8).reshape(480,640,3)
        assert np.array_equal(a,np.array(Image.open(p.with_suffix('.png')).convert('RGB')))
        off=offsets[i]
        expected=full[off:off+480,:] if axis=='vertical' else full[:,off:off+640]
        bad=int(np.any(a!=expected,axis=2).sum())
        assert bad==0
        retained.append({'frame':p.name,'oracle_offset':off,'compared_pixels':640*480,'bad_pixels':bad})
    assert r['cursor_restored'] is True and 'cleanup_error' not in r
    assert all(r['cleanup'][k] for k in ('app_exit_verified','owned_processes_exit_verified','job_empty_verified'))
    assert r['cleanup']['owned_visible_hwnds']==[]
    assert r['physical_client']['canvas']==[120,143,640,480]
    assert r['physical_client']['margins_ltrb']==[32]*4
    for name,h in r['hashes'].items():
        assert hashlib.sha256(Path(name).read_bytes()).hexdigest()==h
    for name in ('probe.py','target.py','state_protocol.py','stitch_cli.rs'):
        assert (out/name).read_bytes()==(HERE/name).read_bytes()
    if axis=='vertical':
        assert r['status']=='PASS' and r['stitch_returncode']==0 and len(frames)==len(offsets)==9
        assert json.loads((out/'target.stderr.txt').read_text())['topmost_restored'] is True
        a=np.frombuffer((out/'result.rgb').read_bytes(),np.uint8).reshape(full.shape)
        assert np.array_equal(a,full)
        assert np.array_equal(np.array(Image.open(out/'result.png').convert('RGB')),full)
        assert not np.array(Image.open(out/'diff.png')).any()
        shifts=[int(v) for v in re.findall(r'Moved\((\d+)\)',(out/'stitch.stdout.txt').read_text())]
        assert shifts==r['oracle_deltas']
        assert not any(s['frame_oracle_bad_pixels'] for s in r['steps'])
    else:
        assert len(frames)==1 and r['status']=='FAIL'
        assert 'PyEval_RestoreThread' in (out/'target.stderr.txt').read_text()
        assert not (out/'result.rgb').exists() and 'stitch_command' not in r
    times=[s['input_to_stability_ms'] for s in r['steps'] if s['input_to_stability_ms'] is not None]
    summary[axis]={'status':r['status'],'retained_frames':retained,'reported_offsets_including_unretained':offsets,'states_count':len(states),'target_events':states[-1]['events'],'cleanup':r['cleanup'],'cursor_restored':r['cursor_restored'],'elapsed_ms':r['elapsed_ms'],'input_stability_range_ms':[min(times),max(times)] if times else None,'stitch_wall_ms':r.get('stitch_wall_ms'),'encode_ms':r.get('encode_ms'),'comparison':r.get('comparison'),'cli_stdout':(out/'stitch.stdout.txt').read_text() if (out/'stitch.stdout.txt').exists() else None}
(ROOT/'readback.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
print(json.dumps(summary,indent=2))
