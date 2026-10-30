"""Native V1 area-adjustment acceptance gate on an exclusive SYNTH desktop.
--armed required. No display reconfiguration, no user configuration writes.
RED if release immediately captures; GREEN requires keyboard, handle and Enter.
"""
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--armed',action='store_true')
    parser.add_argument('--label',required=True)
    args=parser.parse_args()
    if not args.armed:raise SystemExit('--armed required')
    import capture_harness as H
    import quick_harness as Q
    import numpy as np
    from PIL import Image,ImageGrab
    out=(Path(__file__).parent/'out'/'area-adjust'/args.label).resolve()
    out.mkdir(parents=True,exist_ok=False)
    live=out/'live';live.mkdir()
    config=out/'config';config.mkdir()
    (config/'settings.json').write_text(json.dumps({'version':1,'theme':'dark','launchAtStartup':False,
        'saveDirectory':str(out/'saved'),'imageFormat':'png','areaShortcut':'Ctrl+Shift+S',
        'showMagnifier':True,'showCrosshair':True,'timerSeconds':3,'quickAccessSeconds':0,
        'quickAccessPosition':'bottom-left','quickAccessSize':'medium'}),encoding='utf-8')
    running=subprocess.check_output(['tasklist','/FI',f'IMAGENAME eq {H.EXE.name}','/FO','CSV','/NH'],text=True,encoding='oem')
    assert not any(row and row[0].lower()==H.EXE.name.lower() for row in csv.reader(running.splitlines())), 'An existing PromptShot instance prevents isolation.'
    H.LIVE=live
    mons=H.monitors();m=next(m for m in mons if m['primary'])
    assert m['w']>=1000 and m['h']>=800
    x,y=m['x'],m['y']
    report={'exe':str(H.EXE),'exe_sha256':hashlib.sha256(H.EXE.read_bytes()).hexdigest(),
            'monitors_before':mons,'checks':[]}
    mires=None;process=None
    def check(name,ok,**details):
        report['checks'].append({'name':name,'ok':bool(ok),**details})
        print(('OK ' if ok else 'FAIL ')+name,details,flush=True)
        assert ok,name
    try:
        mires=H.Mires(mons);pump=mires.pump
        check('SYNTH mire visible before capture',np.array_equal(H.screen_truth(x+300,y+300,400,300),H.pattern(x+300,y+300,400,300)))
        env=dict(os.environ,PROMPTSHOT_TEST_OUT=str(live),PROMPTSHOT_CONFIG_DIR=str(config))
        process=subprocess.Popen([str(H.EXE)],env=env);pump(4)
        H.place(x+300,y+300,pump);H.hotkey()
        check('area overlay ready',H.wait_file(live/'ready.json',pump,15) is not None)
        H.drag(x+300,y+300,x+600,y+500,pump);pump(.5)
        work=m['work']
        ImageGrab.grab(bbox=tuple(work),all_screens=True).save(out/'after-release.png')
        check('release keeps the selection adjustable',not (live/'result.json').exists() and not (live/'capture.png').exists())
        H.keys(0x10,0x27);pump(.15)  # Shift+Right = 10 physical pixels.
        H.keys(0x28);pump(.15)       # Down = one physical pixel.
        H.drag(x+611,y+502,x+650,y+530,pump);pump(.2)
        check('handle release still waits for confirmation',not (live/'capture.png').exists())
        H.keys(0x0D)
        check('Enter produces a capture',H.wait_file(live/'capture.png',pump,10) is not None)
        img=np.asarray(Image.open(live/'capture.png').convert('RGB'))
        expected=H.pattern(x+310,y+301,341,230)
        check('keyboard adjustment and handle produce exact pixels',img.shape==expected.shape and np.array_equal(img,expected),actual_shape=list(img.shape),expected_shape=list(expected.shape))
        (out/'adjusted.png').write_bytes((live/'capture.png').read_bytes())
        (out/'adjusted-result.json').write_bytes((live/'result.json').read_bytes())
        for cycle in range(2):
            for name in ('ready.json','capture.png','result.json'):
                (live/name).unlink(missing_ok=True)
            H.hotkey()
            check(f'keyboard-only retrigger {cycle+1}',H.wait_file(live/'ready.json',pump,10) is not None)
            H.keys(0x1B);pump(.4)
            visible=Q.find_window(lambda title,cls:title=='PromptShot — sélection',timeout=1)
            check(f'Escape closes the overlay without capture {cycle+1}',not visible and not (live/'capture.png').exists())
    finally:
        if process is not None:
            subprocess.run(['taskkill','/F','/T','/PID',str(process.pid)],capture_output=True)
            process.wait(timeout=10)
        if mires is not None:mires.close()
        report['monitors_after']=H.monitors()
        report['display_configuration_unchanged']=report['monitors_after']==mons
        (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(out,flush=True)


if __name__=='__main__':main()
