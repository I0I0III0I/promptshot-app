"""Native SYNTH gate for keyboard pause and visible Quick Access save errors.
--armed required. Isolated config; no registry/display changes or personal paths.
"""
import argparse
import csv
import hashlib
import json
import os
import socket
from pathlib import Path
import subprocess


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--armed',action='store_true')
    parser.add_argument('--label',required=True)
    parser.add_argument('--webview-evidence',action='store_true')
    args=parser.parse_args()
    if not args.armed:raise SystemExit('--armed required')
    import capture_harness as H
    import quick_harness as Q
    from PIL import Image,ImageGrab
    out=(Path(__file__).parent/'out'/'quick-feedback'/args.label).resolve()
    out.mkdir(parents=True,exist_ok=False)
    live=out/'live';live.mkdir()
    config=out/'config';config.mkdir()
    blocker=out/'SYNTH save destination';blocker.write_text('SYNTH regular file, not a directory',encoding='utf-8')
    running=subprocess.check_output(['tasklist','/FI',f'IMAGENAME eq {H.EXE.name}','/FO','CSV','/NH'],text=True,encoding='oem')
    assert not any(row and row[0].lower()==H.EXE.name.lower() for row in csv.reader(running.splitlines())), 'Existing PromptShot instance prevents isolation.'
    H.LIVE=live
    settings={'version':1,'theme':'dark','launchAtStartup':False,'saveDirectory':str(blocker),
        'imageFormat':'png','areaShortcut':'Ctrl+Shift+S','showMagnifier':True,'showCrosshair':True,
        'timerSeconds':3,'quickAccessSeconds':3,'quickAccessPosition':'bottom-left','quickAccessSize':'medium'}
    (config/'settings.json').write_text(json.dumps(settings),encoding='utf-8')
    mons=H.monitors();m=next(m for m in mons if m['primary'])
    report={'exe_sha256':hashlib.sha256(H.EXE.read_bytes()).hexdigest(),'monitors_before':mons,'checks':[]}
    port=None
    if args.webview_evidence:
        with socket.socket() as reserved:
            reserved.bind(('127.0.0.1',0));port=reserved.getsockname()[1]
    report['visual_channel']='CDP actual WebView, explicit debug arguments' if port else 'Desktop capture excludes Quick Access; not visual UI evidence'
    mires=None;process=None
    def check(name,ok,**details):
        report['checks'].append({'name':name,'ok':bool(ok),**details})
        print(('OK ' if ok else 'FAIL ')+name,details,flush=True)
        assert ok,name
    def snapshot(name,q):
        if port:
            subprocess.run(['node',str(Path(__file__).with_name('capture_quick_view.mjs')),str(port),str(out/name)],check=True)
            return json.loads((out/f'{name}.json').read_text(encoding='utf-8'))
        x,y,w,h=q['window']
        ImageGrab.grab(bbox=(x,y,x+w,y+h),all_screens=True).save(out/f'desktop-excluded-{name}.png')
        return None
    try:
        mires=H.Mires(mons);pump=mires.pump
        env=dict(os.environ,PROMPTSHOT_TEST_OUT=str(live),PROMPTSHOT_CONFIG_DIR=str(config))
        if port:
            env['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS']=env.get('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS','')+f' --remote-debugging-port={port} --remote-debugging-address=127.0.0.1'
        process=subprocess.Popen([str(H.EXE)],env=env)
        pump(4)
        H.place(m['x']+m['w']//2,m['y']+m['h']//2,pump)
        q=Q.shot('screen',pump)
        check('capture card visible',bool(q and q.get('visible') and q.get('items')))
        assert q is not None
        rid=q['items'][-1]['id']
        hwnd=Q.find_window(lambda title,cls:title=='PromptShot — accès rapide',timeout=5)
        check('Quick Access foreground for keyboard',bool(hwnd and Q.u32.SetForegroundWindow(hwnd)))
        H.keys(0x09);pump(.2)
        H.place(m['x']+m['w']//2,m['y']+100,pump)
        pump(4)
        q=Q.quick(pump)
        check('keyboard focus pauses beyond three-second deadline',bool(q and q.get('visible') and q.get('items')))
        focused=snapshot('keyboard-focus',q)
        if focused:check('actual WebView confirms card keyboard focus',focused['hasFocus'] and focused['cardFocused'])
        H.keys(0x09);pump(.2);H.keys(0x09);pump(4)
        q=Q.quick(pump)
        check('Tab between card buttons keeps countdown paused',bool(q and q.get('visible') and q.get('items')))
        assert q is not None
        # Real native filesystem rejection, not a mocked IPC failure.
        r=q['rects'][f'c{rid}.copy']
        Q.click((int(r[0]+r[2]-16*q['monitor']['scale']),int(r[1]+r[3]/2)),pump)
        pump(1)
        q=Q.quick(pump)
        check('failed save never claims a saved path',bool(q and q['items'] and q['items'][-1]['saved'] is None))
        error=snapshot('save-error',q)
        if error:
            check('visible save failure and retry action in actual renderer',any('Échec' in t['text'] and 'Réessayer' in t['text'] for t in error['toasts']))
            width,height=error['viewport']
            check('error toast fits inside native viewport',all(t['rect']['x']>=0 and t['rect']['y']>=0 and t['rect']['x']+t['rect']['w']<=width+1 and t['rect']['y']+t['rect']['h']<=height+1 for t in error['toasts']))
            box=error['documentBox']
            check('error has no document overflow or native scrollbars',all(scroll<=client for scroll,client in zip(box['scroll'],box['client'])),document_box=box,stack=error['stackBox'])
        pump(4)
        q=Q.quick(pump)
        check('failed save preserves the capture beyond timeout',bool(q and q.get('visible') and q.get('items')))
        assert q is not None
        blocker.unlink();blocker.mkdir()
        if error:
            retry=next(t['retry'] for t in error['toasts'] if t.get('retry'))
            scale=q['monitor']['scale']
            Q.click((round(q['window'][0]+(retry['x']+retry['w']/2)*scale),round(q['window'][1]+(retry['y']+retry['h']/2)*scale)),pump)
        else:
            r=q['rects'][f'c{rid}.copy']
            Q.click((int(r[0]+r[2]-16*q['monitor']['scale']),int(r[1]+r[3]/2)),pump)
        q=Q.quick(pump,lambda state:bool(state.get('items') and state['items'][-1].get('saved')))
        saved=q['items'][-1].get('saved') if q and q.get('items') else None
        check('save recovers after fixing the synthetic destination',bool(saved and Path(saved).is_file() and Path(saved).parent==blocker))
        assert isinstance(saved,str)
        with Image.open(saved) as image,Image.open(live/'capture.png') as expected:
            check('recovered file matches capture',image.size==expected.size and image.convert('RGBA').tobytes()==expected.convert('RGBA').tobytes())
        snapshot('save-recovered',q)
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
