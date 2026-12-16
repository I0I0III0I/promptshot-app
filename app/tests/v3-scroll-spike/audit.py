"""Read-only campaign analysis; no UI actions, no launch, no cleanup."""
import hashlib,json,sys,time,subprocess,re
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[2];OUT=HERE.parent/'out/v3-scroll-spike'
pre=json.loads((OUT/'preflight.json').read_text())
reports=[json.loads((OUT/name/'report.json').read_text()) for name in ['vertical-01','vertical-02']]
summary={'native_runs':[{'status':r['status'],'error':r.get('error'),'steps':len(r['steps']),'cleanup':r.get('cleanup')} for r in reports], 'native_frames':len(list(OUT.glob('vertical-*/frame-*.rgb'))),'elapsed_since_preflight_s':time.time()-pre['time'],'baseline_files':{f:{'before':h,'after':hashlib.sha256((ROOT/f).read_bytes()).hexdigest()} for f,h in pre['hashes'].items()},'final_hashes':{},'test_result':(OUT/'green-final.txt').read_text()}
for p in [ROOT/'app/src-tauri/src/scroll_stitch.rs',*HERE.glob('*.rs'),*HERE.glob('*.py'),OUT/'core-tests.exe',OUT/'stitch-cli-final.exe']:
 summary['final_hashes'][str(p.relative_to(ROOT))]=hashlib.sha256(p.read_bytes()).hexdigest()
sys.path.insert(0,str(HERE.parent))
from native_window_owner import Win32
api=Win32();summary['owned_synth_windows_remaining']=[h for h in api.windows() if api.window(h)[1].startswith('PromptShot-S00-SYNTH-')]
summary['scope_note']='Concurrent F01 hashes may change: this mission writes only scroll_stitch.rs, v3-scroll-spike/ and out/v3-scroll-spike/.'
(OUT/'final-audit.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary,indent=2))
