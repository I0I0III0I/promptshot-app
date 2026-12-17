"""Recadrage natif : sélection, ratio, magnétisme, historique (mire synthétique)."""
import json, subprocess, sys
from pathlib import Path
from PIL import ImageGrab
import capture_harness as H
import quick_harness as Q
import editor_harness as E


def main():
    out=H.OUT/(sys.argv[1] if len(sys.argv)>1 else 'crop')
    out.mkdir(parents=True,exist_ok=True)
    results=[]
    def check(test,ok,**data):
        results.append(dict(test=test,ok=bool(ok),**data));print('OK' if ok else 'FAIL',test,data,flush=True)
    Q.settings();app=Q.start_app();mons=H.monitors();big=max(mons,key=lambda m:m['w']*m['h']);mires=H.Mires(mons);pump=mires.pump
    try:
        H.place(big['x']+big['w']//2,big['y']+big['h']//2,pump)
        q=Q.shot('screen',pump)
        assert q and q.get('items')
        for name in ('editor_open.json','editor.json'):(H.LIVE/name).unlink(missing_ok=True)
        for w in mires.wins:w.withdraw()
        pump(.5)
        rid=q['items'][-1]['id']
        Q.click(Q.center(q['rects'][f'c{rid}.annotate']),pump)
        assert H.wait_file(H.LIVE/'editor_open.json',pump,15) is not None
        hwnd=Q.find_window(lambda t,c:t=='PromptShot — éditeur');assert hwnd
        Q.u32.SetWindowPos(hwnd,0,0,0,0,0,0x0001|0x0002|0x0040);Q.u32.SetForegroundWindow(hwnd);pump(.5)
        e=E.ed(pump);assert e
        def pixel(x,y):
            sx,sy=E.to_screen(e,x,y)
            return ImageGrab.grab(bbox=(sx,sy,sx+1,sy+1),all_screens=True).convert('RGB').getpixel((0,0))
        outside_before=pixel(400,500);inside_before=pixel(1300,1050)
        H.keys(0x43);pump(.3)
        H.drag(*E.to_screen(e,700,700),*E.to_screen(e,1900,1400),pump);H.button(H.UP);pump(.4)
        e=E.ed(pump);r=e['page'].get('crop');tol=3/e['page']['zoom']
        check('recadrage libre',r is not None and all(abs(r[k]-v)<=tol for k,v in dict(x=700,y=700,w=1200,h=700).items()),crop=r)
        check('aucune annotation créée',len(e['page']['annotations'])==0)
        check('extérieur assombri',sum(pixel(400,500))<sum(outside_before))
        check('intérieur préservé',pixel(1300,1050)==inside_before)
        E.keys_ctrl(0x5A,pump);e=E.ed(pump)
        check('annuler recadrage',e['page'].get('crop') is None)
        E.keys_ctrl(0x59,pump);e=E.ed(pump)
        check('rétablir recadrage',e['page'].get('crop')==r and r is not None)
        control=next((c for c in e['page'].get('controls',[]) if c['label']=='1:1'),None)
        check('ratio carré disponible',control is not None)
        if control:
            rx,ry,rw,rh=control['rect'];Q.click((round(e['client'][0]+(rx+rw/2)*e['scale']),round(e['client'][1]+(ry+rh/2)*e['scale'])),pump)
            e=E.ed(pump)
            H.drag(*E.to_screen(e,2100,800),*E.to_screen(e,2800,1100),pump);H.button(H.UP);pump(.4)
            e=E.ed(pump);r=e['page'].get('crop')
            check('ratio carré respecté',r is not None and abs(r['w']-r['h'])<=1,crop=r)
            free=next(c for c in e['page']['controls'] if c['label']=='Libre')
            rx,ry,rw,rh=free['rect'];Q.click((round(e['client'][0]+(rx+rw/2)*e['scale']),round(e['client'][1]+(ry+rh/2)*e['scale'])),pump)
            e=E.ed(pump)
            H.drag(*E.to_screen(e,3,400),*E.to_screen(e,1200,1100),pump);H.button(H.UP);pump(.4)
            e=E.ed(pump);r=e['page'].get('crop')
            check('magnétisme au bord gauche',r is not None and r['x']==0,crop=r)
        E.close_editors(pump)
    finally:
        mires.close();app.kill();subprocess.run(['taskkill','/F','/IM',H.EXE.name],capture_output=True)
    (out/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    print(f'{sum(r["ok"] for r in results)}/{len(results)}')
    return 0 if all(r['ok'] for r in results) else 1
if __name__=='__main__':sys.exit(main())
