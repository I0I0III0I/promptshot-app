"""Capture SYNTH-only native editor evidence. --armed required; no display changes.
This gathers observations, not a passing visual-conformance verdict.
"""
import argparse
import ctypes
import csv
import hashlib
import json
import os

from pathlib import Path
import subprocess
import sys
import time
from typing import Any, cast
from native_window_owner import Win32, launch_owned


def owned_window_call(owner, hwnd, operation, *args):
    owner.attest(hwnd)
    return operation(hwnd, *args)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--armed',action='store_true')
    parser.add_argument('--label',required=True)
    parser.add_argument('--webview-evidence',action='store_true')
    args=parser.parse_args()
    if not args.armed:raise SystemExit('--armed required: exclusive desktop use')
    import capture_harness as H
    import quick_harness as Q
    import editor_harness as E
    from export_fixture import write_fixture
    from PIL import ImageGrab
    out=(Path(__file__).parent/'out'/'ui-review'/args.label).resolve()
    out.mkdir(parents=True,exist_ok=False)
    live=out/'live';live.mkdir()
    H.LIVE=live
    project,_=write_fixture(out)
    def pump(seconds=.1):time.sleep(seconds)
    running=subprocess.check_output(['tasklist','/FI',f'IMAGENAME eq {H.EXE.name}','/FO','CSV','/NH'],text=True,encoding='oem')
    assert not any(row and row[0].lower()==H.EXE.name.lower() for row in csv.reader(running.splitlines())), 'Close the existing PromptShot instance before this isolated test.'
    env=os.environ.copy()
    env['PROMPTSHOT_TEST_OUT']=str(live)
    env['PROMPTSHOT_CONFIG_DIR']=str(out/'config')
    port=None
    if args.webview_evidence:
        # Editor has a separate WebView environment; a fixed shared port exposes only the hub.
        env['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS']=env.get('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS','')+' --remote-debugging-port=0 --remote-debugging-address=127.0.0.1'
    process=None;owner=None;api=Win32()
    try:
        started=time.time()
        owner,process=launch_owned(api,str(H.EXE),popen=cast(Any,lambda command,**kwargs:subprocess.Popen([*command,str(project)],env=env,**kwargs)))
        assert H.wait_file(live/'editor_open.json',pump,25) is not None
        hwnd=owner.find('PromptShot — éditeur')
        assert hwnd
        owned_window_call(owner,hwnd,Q.u32.SetForegroundWindow);pump(.8)
        if args.webview_evidence:
            base=Path(os.environ['LOCALAPPDATA'])/'dev.promptshot.app'/'EditorWebView'
            deadline=time.monotonic()+10
            while port is None and time.monotonic()<deadline:
                for candidate in (base/'DevToolsActivePort',base/'EBWebView'/'DevToolsActivePort'):
                    if candidate.exists() and candidate.stat().st_mtime>=started:
                        port=int(candidate.read_text(encoding='utf-8').splitlines()[0]);break
                if port is None:pump(.1)
            assert port is not None,'Fresh editor-specific CDP endpoint not found'
        observations=[]
        for label,minimum in [('default',False),('minimum',True)]:
            if minimum:
                previous=E.ed(pump)
                assert previous is not None
                scale=previous['scale']
                outer=H.wintypes.RECT();client=H.wintypes.RECT()
                assert owned_window_call(owner,hwnd,Q.u32.GetWindowRect,ctypes.byref(outer))
                assert owned_window_call(owner,hwnd,Q.u32.GetClientRect,ctypes.byref(client))
                border_w=outer.right-outer.left-client.right
                border_h=outer.bottom-outer.top-client.bottom
                # Keep the measured monitor/DPI: moving to (80,80) can trigger WM_DPICHANGED.
                assert owned_window_call(owner,hwnd,Q.u32.SetWindowPos,0,0,0,round(720*scale)+border_w,round(480*scale)+border_h,0x0016)
                pump(.8)
            state=E.ed(pump)
            assert state and state['page']['w']==640
            client=H.wintypes.RECT()
            assert owned_window_call(owner,hwnd,Q.u32.GetClientRect,ctypes.byref(client))
            width,height=client.right,client.bottom
            origin=H.wintypes.POINT(0,0)
            assert owned_window_call(owner,hwnd,Q.u32.ClientToScreen,ctypes.byref(origin))
            x,y=origin.x,origin.y
            image=out/f'editor-{label}.png'
            owner.attest(hwnd)
            assert api.front()==hwnd,'owned editor must be foreground before desktop evidence'
            ImageGrab.grab(bbox=(x,y,x+width,y+height),all_screens=True).save(image)
            css_width,css_height=width/state['scale'],height/state['scale']
            horizontal_clips=[]
            for control in state['page']['controls']:
                left,top,w,h=control['rect']
                if w>0 and h>0 and (left < -1 or left+w > css_width+1):
                    horizontal_clips.append(control)
            observations.append({'view':label,'physical':[width,height],
                'css':[css_width,css_height],'horizontal_clips':horizontal_clips,
                'screenshot':str(image),'state':state})
            if port:
                prefix=out/f'keyboard-{label}'
                subprocess.run(['node',str(Path(__file__).with_name('native_editor_layout.mjs')),str(port),str(prefix)],check=True)
                observations[-1]['native_layout']=json.loads(prefix.with_suffix('.json').read_text(encoding='utf-8'))
        report={'synthetic':True,'verdict':'OBSERVATIONS_ONLY',
            'exe':str(H.EXE),'exe_sha256':hashlib.sha256(H.EXE.read_bytes()).hexdigest(),
            'monitors':H.monitors(),'observations':observations}
        (out/'observations.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in report.items() if k!='observations'},ensure_ascii=False))
        for observation in observations:
            print(observation['view'],observation['css'],
                  'horizontal clips:',[c['label'] for c in observation['horizontal_clips']])
        print(out)
    finally:
        cleanup:dict[str,object]={'ok':False}
        primary_error=sys.exception()
        cleanup_errors=[]
        try:
            if owner is not None:cleanup.update(owner.cleanup())
        except Exception as error:
            cleanup_errors.append(f'owner cleanup: {error!r}')
        try:
            if process is not None:process.wait(timeout=10)
        except Exception as error:
            cleanup_errors.append(f'process wait: {error!r}')
        for handle in api.owned[:]:
            try:
                api.close(handle)
            except Exception as error:
                cleanup_errors.append(f'owned handle close: {error!r}')
        try:
            if process is not None:
                if process.poll() is None:raise RuntimeError('owned process exit not observed')
                getattr(process,'_handle').Close()
        except Exception as error:
            cleanup_errors.append(f'Popen handle close: {error!r}')
        cleanup['ok']=not cleanup_errors
        if cleanup_errors:cleanup['errors']=cleanup_errors
        try:
            (out/'cleanup.json').write_text(json.dumps(cleanup,indent=2),encoding='utf-8')
        except Exception as error:
            if primary_error is None:raise
            primary_error.add_note(f'cleanup report publication failed: {error!r}')
        if cleanup_errors:
            message='; '.join(cleanup_errors)
            if primary_error is None:raise RuntimeError(message)
            primary_error.add_note(message)


if __name__=='__main__':main()
