"""Read retained R2 owned-target pixels only; no native calls or campaign."""
from pathlib import Path
import json
from PIL import Image
import numpy as np
p=Path(__file__).resolve().parents[1]/'out/v3-scroll-spike/r2-vertical-01'
r=json.loads((p/'report.json').read_text())
a=np.array(Image.open(p/'frame-00.png').convert('RGB'))
b=np.array(Image.open(p/'oracle.png').convert('RGB'))[:480,:640]
d=np.any(a!=b,axis=2); yy,xx=np.where(d)
s={'status':r['status'],'error':r['error'],'activation':r['activation'],'frame_shape':list(a.shape),'compared_pixels':int(d.size),'bad_pixels':int(d.sum()),'bad_bbox_xyxy':[int(xx.min()),int(yy.min()),int(xx.max()),int(yy.max())] if len(xx) else None,'per_channel_bad_values':np.count_nonzero(a!=b,axis=(0,1)).tolist(),'rgb_file_equals_png':(p/'frame-00.rgb').read_bytes()==a.tobytes(),'first_mismatch':{'xy':[int(xx[0]),int(yy[0])],'actual':a[yy[0],xx[0]].tolist(),'expected':b[yy[0],xx[0]].tolist()} if len(xx) else None,'cleanup':r['cleanup'],'cursor_restored':r['cursor_restored'],'topmost_restored':json.loads((p/'target.stderr.txt').read_text())['topmost_restored'],'frames':len(list(p.glob('frame-*.rgb'))),'steps':len(r['steps']),'stitch_reached':'stitch_command' in r,'historical_reports_present':all((p.parent/n/'report.json').is_file() for n in ['vertical-01','vertical-02','r1-vertical-01'])}
assert s['rgb_file_equals_png'] and s['topmost_restored'] and s['cursor_restored']
assert all(r['cleanup'][k] for k in ['app_exit_verified','owned_processes_exit_verified','job_empty_verified'])
assert r['cleanup']['popen_returncode']==0 and not r['cleanup']['owned_visible_hwnds']
assert s['historical_reports_present']
Image.fromarray((d*255).astype(np.uint8)).save(p/'initial-diff.png')
(p/'analysis.json').write_text(json.dumps(s,indent=2))
print(json.dumps(s,indent=2))
