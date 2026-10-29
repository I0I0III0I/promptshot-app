"""Tests natifs des formes V1 : raccourci, tracé réel et pixels écran.
Les données viennent exclusivement des mires synthétiques du banc.
"""
import json, subprocess, sys
from pathlib import Path
from PIL import ImageGrab
import capture_harness as H
import quick_harness as Q
import editor_harness as E


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else 'shapes'
    tool = sys.argv[2] if len(sys.argv) > 2 else 'rectFill'
    key = {'rectFill': 0x46, 'ellipse': 0x45}[tool]
    out = H.OUT / label
    out.mkdir(parents=True, exist_ok=True)
    Q.settings()
    app = Q.start_app()
    mons = H.monitors()
    big = max(mons, key=lambda m: m['w'] * m['h'])
    mires = H.Mires(mons)
    pump = mires.pump
    results = []
    def check(name, ok, **data):
        results.append(dict(test=name, ok=bool(ok), **data))
        print(('OK ' if ok else 'FAIL ') + name, data, flush=True)
    try:
        H.place(big['x'] + big['w']//2, big['y'] + big['h']//2, pump)
        Q.shot('screen', pump)
        for f in ('editor_open.json', 'editor.json'):
            (H.LIVE / f).unlink(missing_ok=True)
        subprocess.Popen([str(H.EXE), '--annotate'])
        assert H.wait_file(H.LIVE / 'editor_open.json', pump, 15) is not None
        e = E.ed(pump)
        for w in mires.wins:
            w.withdraw()
        pump(.7)
        hwnd=Q.find_window(lambda t,c:t=='PromptShot — éditeur')
        assert hwnd
        Q.u32.SetWindowPos(hwnd,0,0,0,0,0,0x0001|0x0002|0x0040)
        Q.u32.SetForegroundWindow(hwnd)
        pump(.5)
        e=E.ed(pump)
        # Une forme assez grande : les pixels témoins sont loin des poignées et des bords anti-crénelés.
        x0,y0,x1,y1 = 700,700,1900,1400
        H.keys(key)
        pump(.2)
        H.drag(*E.to_screen(e,x0,y0),*E.to_screen(e,x1,y1),pump)
        H.button(H.UP)
        pump(.5)
        e = E.ed(pump)
        anns = e['page']['annotations']
        check('type créé par le raccourci',len(anns)==1 and anns[0]['type']==tool, types=[a['type'] for a in anns])
        H.keys(0x1B)  # Masquer les poignées : le sommet de l'ellipse porte autrement une poignée blanche.
        pump(.3)
        e=E.ed(pump)
        # Capture d'un petit carré intérieur en coordonnées absolues (supporte les coordonnées écran négatives).
        def pixel(x,y):
            sx,sy=E.to_screen(e,x,y)
            return ImageGrab.grab(bbox=(sx,sy,sx+1,sy+1), all_screens=True).convert('RGB').getpixel((0,0))
        sx,sy=E.to_screen(e,1300,1050)
        ImageGrab.grab(bbox=(sx-250,sy-200,sx+250,sy+200),all_screens=True).save(out/'render.png')
        print('annotation',anns,'client',e['client'],'stage',e['page']['stage'],'origin',e['page']['origin'],flush=True)
        red=(255,75,62)
        if tool=='rectFill':
            check('centre opaque de couleur Spectrum rouge',pixel(1300,1050)==red,pixel=pixel(1300,1050))
        else:
            check('sommet ellipse rouge',max(abs(a-b) for a,b in zip(pixel(1300,700),red))<25,pixel=pixel(1300,700))
            check('centre non rempli',pixel(1300,1050)!=red,pixel=pixel(1300,1050))
        E.keys_ctrl(0x5A,pump)
        e=E.ed(pump)
        check('annulation supprime la forme',not e['page']['annotations'])
        E.keys_ctrl(0x59,pump)
        e=E.ed(pump)
        check('rétablissement restaure la forme',len(e['page']['annotations'])==1 and e['page']['annotations'][0]['type']==tool)
        E.close_editors(pump)
    finally:
        mires.close()
        app.kill()
        subprocess.run(['taskkill','/F','/IM',H.EXE.name],capture_output=True)
    (out/'report.json').write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf-8')
    print(f'{sum(r["ok"] for r in results)}/{len(results)}',flush=True)
    return 0 if all(r['ok'] for r in results) else 1

if __name__=='__main__':
    sys.exit(main())
