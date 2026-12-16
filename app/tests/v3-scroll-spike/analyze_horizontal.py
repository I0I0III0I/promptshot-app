"""H01 offline readback: no UI/input/capture; preserve failed nominal evidence."""
import json, hashlib
from pathlib import Path
import numpy as np
from PIL import Image
from probe import HERE, oracle
root=HERE.parent/'out/v3-horizontal-01'
d=json.loads((root/'callback-diagnostic/report.json').read_text())
n=root/'nominal';r=json.loads((n/'report.json').read_text())
assert d['status']=='PASS' and d['sendinput_return']==1
assert d['state']['offset']==240
assert len(d['state']['events'])==1
e=d['state']['events'][0]
assert e['native_message']==0x20e and e['delta']==120 and e['kind']=='WM_MOUSEHWHEEL'
assert e['received_thread']==e['gui_thread']==e['applied_thread']
assert e['offset_before']==0 and e['offset_after']==240
assert d['cursor_restored'] is True
frames=sorted(n.glob('frame-*.rgb'));assert len(frames)==1
full=oracle(1800,480)
a=np.frombuffer(frames[0].read_bytes(),np.uint8).reshape(480,640,3)
assert np.array_equal(a,np.array(Image.open(n/'frame-00.png').convert('RGB')))
assert np.array_equal(full,np.array(Image.open(n/'oracle.png').convert('RGB')))
bad=np.any(a!=full[:,:640],axis=2)
assert int(bad.sum())==r['initial_comparison']['bad_pixels']
assert r['status']=='FAIL' and r['steps']==[] and 'stitch_command' not in r
assert not (n/'result.rgb').exists() and not (n/'result.png').exists()
states=[json.loads(p.read_text()) for p in sorted(n.glob('state-*.json'))]
assert states[0]['offset']==0 and states[0]['events']==[]
assert all(e['kind']=='WM_MOUSEWHEEL' for e in states[-1]['events'])
matching_offsets=[off for off in range(1161) if np.array_equal(a,full[:,off:off+640])]
for report,directory in [(d,root/'callback-diagnostic'),(r,n)]:
 assert all(report['cleanup'][k] is True for k in ('app_exit_verified','owned_processes_exit_verified','job_empty_verified'))
 assert report['cleanup']['popen_returncode']==0 and report['cleanup']['owned_visible_hwnds']==[]
 assert 'cleanup_error' not in report
 assert json.loads((directory/'target.stderr.txt').read_text())=={'topmost_restored':True}
for name,h in r['hashes'].items():
 assert hashlib.sha256(Path(name).read_bytes()).hexdigest()==h
for name in ('probe.py','target.py','state_protocol.py','stitch_cli.rs'):
 assert (n/name).read_bytes()==(HERE/name).read_bytes()
colors,counts=np.unique(a.reshape(-1,3),axis=0,return_counts=True)
indices=np.argsort(counts)[-8:][::-1]
summary={'diagnostic_status':d['status'],'diagnostic_event':e,'nominal_status':r['status'],'nominal_error':r['error'],'retained_frames':[p.name for p in frames],'initial_bad_pixels':int(bad.sum()),'initial_compared_pixels':int(bad.size),'initial_full_frame_matching_offsets_offline':matching_offsets,'initial_dominant_rgb':[{'rgb':colors[i].tolist(),'pixels':int(counts[i])} for i in indices],'initial_unique_colors':len(colors),'nominal_states_count':len(states),'nominal_final_events':states[-1]['events'],'nominal_final_offset':states[-1]['offset'],'nominal_elapsed_ms':r['elapsed_ms'],'nominal_cursor':r['cursor_restored'],'diagnostic_cleanup':d['cleanup'],'nominal_cleanup':r['cleanup'],'nominal_geometry':r['physical_client'],'hashes_verified':r['hashes'],'reached_stitcher':False,'full_result_comparison':'NOT REACHED','readback':'PASS: evidence consistent; NOT horizontal capture PASS'}
(root/'readback.json').write_text(json.dumps(summary,indent=2))
print(json.dumps(summary,indent=2))
