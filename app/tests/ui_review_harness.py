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
import time


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--armed',action='store_true')
    parser.add_argument('--label',required=True)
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
    process=None
    try:
        process=subprocess.Popen([str(H.EXE),str(project)],env=env)
        assert H.wait_file(live/'editor_open.json',pump,25) is not None
        hwnd=Q.find_window(lambda title,cls:title=='PromptShot — éditeur',timeout=5)
        assert hwnd
        Q.u32.SetForegroundWindow(hwnd);pump(.8)
        observations=[]
        for label,minimum in [('default',False),('minimum',True)]:
            if minimum:
                previous=E.ed(pump)
                assert previous is not None
                scale=previous['scale']
                outer=H.wintypes.RECT();client=H.wintypes.RECT()
                assert Q.u32.GetWindowRect(hwnd,ctypes.byref(outer))
                assert Q.u32.GetClientRect(hwnd,ctypes.byref(client))
                border_w=outer.right-outer.left-client.right
                border_h=outer.bottom-outer.top-client.bottom
                assert Q.u32.SetWindowPos(hwnd,0,80,80,round(720*scale)+border_w,round(480*scale)+border_h,0x0014)
                pump(.8)
            state=E.ed(pump)
            assert state and state['page']['w']==640
            client=H.wintypes.RECT()
            assert Q.u32.GetClientRect(hwnd,ctypes.byref(client))
            width,height=client.right,client.bottom
            origin=H.wintypes.POINT(0,0)
            assert Q.u32.ClientToScreen(hwnd,ctypes.byref(origin))
            x,y=origin.x,origin.y
            image=out/f'editor-{label}.png'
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
        if process is not None:
            subprocess.run(['taskkill','/F','/T','/PID',str(process.pid)],capture_output=True)
            process.wait(timeout=10)


if __name__=='__main__':main()
