"""Native settings consumers: persisted shortcut, JPEG quick-save, non-default timer.
Owned app/config/SYNTH windows only. No registry, install, CDP or monitor changes.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
import numpy as np
from PIL import Image
import capture_harness as H
import quick_harness as Q


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('label');parser.add_argument('--armed',action='store_true')
    args=parser.parse_args()
    if not args.armed or not args.label.replace('_','').isalnum():raise SystemExit('SYNTH label and --armed required')
    running=subprocess.check_output(['tasklist','/FI','IMAGENAME eq promptshot.exe','/FO','CSV','/NH'])
    assert b'"promptshot.exe"' not in running.lower(),'existing app prevents isolation'
    out=H.OUT/'settings-consumers'/args.label;out.mkdir(parents=True,exist_ok=False)
    H.LIVE=out/'live';H.LIVE.mkdir()
    # Mires writes through capture_harness.HERE; never overwrite source-side fixtures.
    H.HERE=out/'mires';H.HERE.mkdir()
    Q.CFG=out/'config';Q.SAVE=out/'saved'
    Q.settings(areaShortcut='Ctrl+Alt+F9',imageFormat='jpg',timerSeconds=1,showMagnifier=False)
    env=dict(os.environ,PROMPTSHOT_CONFIG_DIR=str(Q.CFG),PROMPTSHOT_TEST_OUT=str(H.LIVE))
    # Keep this gate non-instrumented even when invoked from a debug shell.
    env.pop('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS',None)
    checks=[];app=None;mires=None
    report={'exe_sha256':hashlib.sha256(H.EXE.read_bytes()).hexdigest(),'checks':checks,'monitors_before':H.monitors()}
    def check(name,ok,**details):
        checks.append(dict(name=name,ok=bool(ok),**details));print('OK' if ok else 'FAIL',name,details,flush=True)
        if not ok:raise AssertionError(name)
    try:
        app=subprocess.Popen([str(H.EXE)],env=env);time.sleep(4)
        mires=H.Mires(report['monitors_before']);pump=mires.pump
        m=next(m for m in report['monitors_before'] if m['primary'])
        H.place(m['x']+300,m['y']+300,pump);pump(.5)
        # The old shortcut must not produce an overlay when a different one was persisted.
        H.hotkey();pump(.7)
        check('old default shortcut is no longer registered',not (H.LIVE/'ready.json').exists())
        H.keys(0x11,0x12,0x78)  # Ctrl+Alt+F9, as saved before launch.
        ready=H.wait_file(H.LIVE/'ready.json',pump,10)
        check('saved custom shortcut triggers a real capture',ready is not None)
        x,y=m['x']+150,m['y']+150
        H.drag(x,y,x+600,y+300,pump);H.keys(0x0D)
        q=Q.quick(pump,lambda q:q.get('visible') and q.get('items') and 'c1.copy' in q.get('rects',{}),timeout=10)
        check('custom-shortcut capture reaches Quick Access',q is not None and q.get('visible') and q['items'][-1]['id']==1 and 'c1.copy' in q.get('rects',{}))
        assert q is not None
        pump(.5)
        # Split save action is the right-hand half of the actual native save control.
        r=q['rects']['c1.copy'];scale=q['monitor']['scale']
        Q.click((int(r[0]+r[2]-16*scale),int(r[1]+r[3]/2)),pump)
        saved_state=Q.quick(pump,lambda q:q.get('items') and q['items'][-1].get('saved'),timeout=10)
        saved=Path(saved_state['items'][-1]['saved']) if saved_state and saved_state.get('items') and saved_state['items'][-1].get('saved') else None
        check('real save action uses configured JPEG extension and folder',saved is not None and saved.is_file() and saved.parent==Q.SAVE and saved.suffix.lower() in ('.jpg','.jpeg'),path=str(saved))
        assert saved is not None
        with Image.open(saved) as image:
            image.load();actual=np.asarray(image.convert('RGB'));codec=image.format;size=image.size
        source=np.asarray(Image.open(H.LIVE/'capture.png').convert('RGB'))
        check('saved image is a decoded JPEG with source dimensions',codec=='JPEG' and actual.shape==source.shape,codec=codec,size=size)
        error=float(np.abs(actual.astype(np.int16)-source.astype(np.int16)).mean())
        check('JPEG keeps SYNTH image content (lossy, not exact PNG)',error<15,mean_absolute_channel_error=error)
        Q.n_before_id[0]=1
        start=time.monotonic();timed=Q.capture('timer',pump,1);elapsed=time.monotonic()-start
        check('saved one-second timer is used instead of default three seconds',timed is not None and timed.get('visible') and timed['items'][-1]['id']==2 and .9<=elapsed<2.6,elapsed_seconds=elapsed)
        frame=np.asarray(Image.open(H.LIVE/'capture.png').convert('RGB'))
        truth=H.pattern(m['x'],m['y'],m['w'],m['h'])
        check('non-default timer captures exact SYNTH screen without its UI',frame.shape==truth.shape and np.array_equal(frame,truth),size=list(frame.shape))
        preferences=json.loads((Q.CFG/'settings.json').read_text(encoding='utf-8'))
        check('consumer tests leave Windows startup disabled',preferences['launchAtStartup'] is False)
    finally:
        if app is not None:
            subprocess.run(['taskkill','/F','/T','/PID',str(app.pid)],capture_output=True)
            app.wait(timeout=10)
        if mires is not None:mires.close()
        report['monitors_after']=H.monitors()
        report['display_configuration_unchanged']=report['monitors_before']==report['monitors_after']
        (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(out)


if __name__=='__main__':main()
