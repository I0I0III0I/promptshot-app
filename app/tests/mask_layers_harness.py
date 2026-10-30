"""Ordre réel des calques : un masque doit rasteriser les annotations antérieures.
Données synthétiques uniquement ; dimensions et topologie sont enregistrées.
"""
import json, subprocess, sys
from PIL import ImageGrab
import capture_harness as H
import quick_harness as Q
import editor_harness as E


def main():
    label=sys.argv[1] if len(sys.argv)>1 else 'mask-layers'
    tool=sys.argv[2] if len(sys.argv)>2 else 'blur'
    assert tool in ('blur','pixelate')
    out=H.OUT/label;out.mkdir(parents=True,exist_ok=True)
    results=[]
    def check(name,ok,**data):
        results.append(dict(test=name,ok=bool(ok),**data));print('OK' if ok else 'FAIL',name,data,flush=True)
    Q.settings();app=Q.start_app();mons=H.monitors();big=max(mons,key=lambda m:m['w']*m['h'])
    mires=H.Mires(mons);pump=mires.pump
    try:
        H.place(big['x']+big['w']//2,big['y']+big['h']//2,pump)
        q=Q.shot('screen',pump);assert q and q.get('items')
        for name in ('editor_open.json','editor.json'):(H.LIVE/name).unlink(missing_ok=True)
        for w in mires.wins:w.withdraw()
        pump(.5);rid=q['items'][-1]['id']
        Q.click(Q.center(q['rects'][f'c{rid}.annotate']),pump)
        assert H.wait_file(H.LIVE/'editor_open.json',pump,15) is not None
        hwnd=Q.find_window(lambda t,c:t=='PromptShot — éditeur');assert hwnd
        Q.u32.SetForegroundWindow(hwnd);pump(.5)
        e=E.ed(pump);assert e
        w,h=e['page']['w'],e['page']['h']
        (out/'configuration.json').write_text(json.dumps({'monitors':mons,'capture':[w,h]}),encoding='utf-8')
        def drag(key,x0,y0,x1,y1):
            nonlocal e
            H.keys(key);pump(.2)
            H.drag(*E.to_screen(e,x0,y0),*E.to_screen(e,x1,y1),pump);H.button(H.UP);pump(.5)
            H.keys(0x1B);pump(.3);e=E.ed(pump)
        def red_count(name):
            sx,sy=E.to_screen(e,w*.235,h*.40);tx,ty=E.to_screen(e,w*.5,h*.58)
            patch=ImageGrab.grab(bbox=(sx,sy,tx,ty),all_screens=True).convert('RGB');patch.save(out/(name+'.png'))
            pixels=patch.get_flattened_data() if hasattr(patch,'get_flattened_data') else patch.getdata()
            return sum(1 for p in pixels if max(abs(a-b) for a,b in zip(p,(255,75,62)))<25)
        drag(0x54,w*.24,h*.42,w*.5,h*.58)
        before=red_count('before-mask')
        check('texte antérieur visible',before>10,red_pixels=before)
        drag(0x42 if tool=='blur' else 0x58,w*.18,h*.30,w*.65,h*.72)
        anns=e['page']['annotations']
        check('ordre texte puis masque',len(anns)==2 and anns[0]['type']=='text' and anns[1]['type']==tool,types=[a['type'] for a in anns])
        after=red_count('after-mask')
        check('texte antérieur réellement masqué',after<before*.25,before=before,after=after)
        E.keys_ctrl(0x5A,pump);e=E.ed(pump)
        undone=red_count('undo-mask')
        check('annuler restaure le texte net',undone==before,before=before,after=undone)
        E.keys_ctrl(0x59,pump);e=E.ed(pump)
        redone=red_count('redo-mask')
        check('rétablir reproduit le masquage',redone==after,before=after,after=redone)
        # Commencer hors du masque pour créer un objet après lui, et non le sélectionner.
        drag(0x46,w*.10,h*.40,w*.45,h*.58)
        anns=e['page']['annotations']
        check('annotation postérieure créée',len(anns)==3 and anns[-1]['type']=='rectFill')
        later=red_count('later-vector')
        check('annotation postérieure reste au-dessus du masque',later>before*2,red_pixels=later)
        E.keys_ctrl(0x5A,pump);e=E.ed(pump)
        check('retirer la dernière annotation ne réexpose pas le texte masqué',red_count('undo-later-vector')==after)
        E.close_editors(pump)
    finally:
        mires.close();app.kill();subprocess.run(['taskkill','/F','/IM',H.EXE.name],capture_output=True)
    (out/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    print(f'{sum(r["ok"] for r in results)}/{len(results)}',flush=True)
    return 0 if all(r['ok'] for r in results) else 1
if __name__=='__main__':sys.exit(main())
