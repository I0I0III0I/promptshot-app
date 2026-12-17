"""Real editor: filled rectangle has no extra preview outline; clipboard pixels agree."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import time
import numpy as np
from PIL import Image,ImageGrab
import capture_harness as H
import quick_harness as Q
import editor_harness as E


def main():
    parser=argparse.ArgumentParser();parser.add_argument('label');parser.add_argument('--armed',action='store_true');args=parser.parse_args()
    if not args.armed or not args.label.replace('_','').isalnum():raise SystemExit('label and --armed required')
    assert b'"promptshot.exe"' not in subprocess.check_output(['tasklist','/FI','IMAGENAME eq promptshot.exe','/FO','CSV','/NH']).lower(),'existing app prevents isolation'
    out=H.OUT/'filled-parity'/args.label;out.mkdir(parents=True,exist_ok=False)
    H.LIVE=out/'live';H.LIVE.mkdir();Q.CFG=out/'config';Q.SAVE=out/'saved';Q.settings()
    source=Image.new('RGB',(320,180),(31,91,171));encoded=io.BytesIO();source.save(encoded,format='PNG')
    matrix=[1,0,0,1,0,0]
    document={'image':{'w':320,'h':180,'ref':'capture:SYNTH-filled-parity','transform':matrix},'w':320,'h':180,'crop':None,'annotations':[{'id':'SYNTH-filled','type':'rectFill','x':80,'y':60,'w':120,'h':60,'transform':matrix,'color':'#FF4B3E','thickness':32,'opacity':1}]}
    project=out/'SYNTH plein sans contour.pshot';project.write_text(json.dumps({'format':'pshot','version':1,'image':{'w':320,'h':180,'png':base64.b64encode(encoded.getvalue()).decode('ascii')},'document':document}),encoding='utf-8')
    report={'exe_sha256':hashlib.sha256(H.EXE.read_bytes()).hexdigest(),'checks':[]};app=None
    def pump(seconds=.1):time.sleep(seconds)
    def check(name,ok,**details):
        report['checks'].append(dict(name=name,ok=bool(ok),**details));print('OK' if ok else 'FAIL',name,details,flush=True)
        if not ok:raise AssertionError(name)
    try:
        env=dict(os.environ,PROMPTSHOT_CONFIG_DIR=str(Q.CFG),PROMPTSHOT_TEST_OUT=str(H.LIVE));env.pop('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS',None)
        app=subprocess.Popen([str(H.EXE),str(project)],env=env)
        assert H.wait_file(H.LIVE/'editor_open.json',pump,20) is not None
        hwnd=Q.find_window(lambda t,c:t=='PromptShot — éditeur',timeout=5);assert hwnd
        Q.u32.SetForegroundWindow(hwnd);pump(.8);H.keys(0x1B);pump(.2)
        state=E.ed(pump,lambda e:e['page']['w']==320 and len(e['page']['annotations'])==1,timeout=10)
        check('SYNTH thick filled rectangle loaded',state is not None and state['page']['annotations'][0]['type']=='rectFill' and state['page']['annotations'][0]['thickness']==32)
        assert state is not None
        for name,x,y,color in [('inside',100,90,(255,75,62)),('left outside',70,90,(31,91,171)),('right outside',210,90,(31,91,171)),('bottom outside',100,130,(31,91,171))]:
            sx,sy=E.to_screen(state,x,y);pixel=ImageGrab.grab(bbox=(sx,sy,sx+1,sy+1),all_screens=True).convert('RGB').getpixel((0,0))
            assert isinstance(pixel,tuple)
            check('native preview '+name,pixel==color,actual=list(pixel),expected=list(color))
        c=next(c for c in state['page']['controls'] if c['label']=='Copier');x,y,w,h=c['rect'];scale=state['scale']
        Q.click((round(state['client'][0]+(x+w/2)*scale),round(state['client'][1]+(y+h/2)*scale)),pump);pump(.6)
        copied=ImageGrab.grabclipboard();check('real clipboard contains an image',isinstance(copied,Image.Image))
        assert isinstance(copied,Image.Image)
        actual=np.asarray(copied.convert('RGB'));expected=np.full((180,320,3),(31,91,171),dtype=np.uint8);expected[60:120,80:200]=(255,75,62)
        check('clipboard full raster matches independent fill-only oracle',actual.shape==expected.shape and np.array_equal(actual,expected),size=list(actual.shape))
        copied.save(out/'clipboard.png');(out/'editor-state.json').write_text(json.dumps(state,ensure_ascii=False,indent=2),encoding='utf-8')
    finally:
        if app is not None:
            subprocess.run(['taskkill','/F','/T','/PID',str(app.pid)],capture_output=True);app.wait(timeout=10)
        (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8');print(out)


if __name__=='__main__':main()
