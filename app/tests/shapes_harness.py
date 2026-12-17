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
    key = {'rectFill': 0x46, 'ellipse': 0x45, 'line': 0x4C, 'arrow': 0x41, 'text': 0x54, 'counter': 0x4E, 'pencil': 0x50, 'highlighter': 0x48, 'spotlight': 0x53, 'blur': 0x42, 'pixelate': 0x58}[tool]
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
        q=Q.shot('screen', pump)
        assert q and q.get('items')
        for f in ('editor_open.json', 'editor.json'):
            (H.LIVE / f).unlink(missing_ok=True)
        for w in mires.wins:
            w.withdraw()
        pump(.5)
        rid=q['items'][-1]['id']
        Q.click(Q.center(q['rects'][f'c{rid}.annotate']),pump)
        assert H.wait_file(H.LIVE / 'editor_open.json', pump, 15) is not None
        e = E.ed(pump)
        pump(.7)
        hwnd=Q.find_window(lambda t,c:t=='PromptShot — éditeur')
        assert hwnd
        Q.u32.SetWindowPos(hwnd,0,0,0,0,0,0x0001|0x0002|0x0040)
        Q.u32.SetForegroundWindow(hwnd)
        pump(.5)
        e=E.ed(pump)
        # Ces outils sans coordonnées de contrôle absolues acceptent aussi l'écran portable.
        adaptive=tool in ('spotlight','blur','pixelate','highlighter','pencil')
        gx=min(1,e['page']['w']/3840) if adaptive else 1
        gy=min(1,e['page']['h']/2160) if adaptive else 1
        def screen(state,x,y):
            return E.to_screen(state,x*gx,y*gy)
        (out/'configuration.json').write_text(json.dumps({'monitors':mons,'capture':[e['page']['w'],e['page']['h']],'geometry_scale':[gx,gy]}),encoding='utf-8')
        # Une forme assez grande : les pixels témoins sont loin des poignées et des bords anti-crénelés.
        def read_pixel(x,y):
            sx,sy=screen(e,x,y)
            return ImageGrab.grab(bbox=(sx,sy,sx+1,sy+1),all_screens=True).convert('RGB').getpixel((0,0))
        inside_before=read_pixel(1300,1050);outside_before=read_pixel(400,500)
        moved_target_before=read_pixel(2300,1050) if tool in ('blur','pixelate') else None
        resized_target_before=read_pixel(2900,1050) if tool in ('blur','pixelate') else None
        masked_before=None
        x0,y0,x1,y1 = 700,700,1900,1400
        H.keys(key)
        pump(.2)
        H.drag(*screen(e,x0,y0),*screen(e,x1,y1),pump)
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
            sx,sy=screen(e,x,y)
            return ImageGrab.grab(bbox=(sx,sy,sx+1,sy+1), all_screens=True).convert('RGB').getpixel((0,0))
        sx,sy=screen(e,1300,1050)
        ImageGrab.grab(bbox=(sx-250,sy-200,sx+250,sy+200),all_screens=True).save(out/'render.png')
        print('annotation',anns,'client',e['client'],'stage',e['page']['stage'],'origin',e['page']['origin'],flush=True)
        red=(255,75,62)
        if tool=='rectFill':
            check('centre opaque de couleur Spectrum rouge',pixel(1300,1050)==red,pixel=pixel(1300,1050))
        elif tool in ('line', 'arrow'):
            # Axe du segment diagonal au milieu, loin des poignées.
            check('segment visible au centre',max(abs(a-b) for a,b in zip(pixel(1300,1050),red))<25,pixel=pixel(1300,1050))
        elif tool=='text':
            check('texte modèle initial',len(anns)==1 and anns[0].get('text')=='Texte')
        elif tool=='counter':
            check('compteur commence à 1',len(anns)==1 and anns[0].get('number')==1)
            check('pastille rouge visible',max(abs(v-w) for v,w in zip(pixel(715,710),red))<25,pixel=pixel(715,710))
        elif tool=='spotlight':
            check('intérieur du spotlight inchangé',pixel(1300,1050)==inside_before)
            check('extérieur du spotlight assombri',sum(pixel(400,500))<sum(outside_before))
        elif tool in ('blur','pixelate'):
            masked_before=pixel(1300,1050)
            check('zone masquée modifiée',pixel(1300,1050)!=inside_before,pixel=pixel(1300,1050),before=inside_before)
            check('extérieur de la zone masquée inchangé',pixel(400,500)==outside_before,pixel=pixel(400,500),before=outside_before)
        elif tool in ('pencil','highlighter'):
            check('points du trait conservés',len(anns)==1 and len(anns[0].get('points',[]))>=2)
            check('trait visible',pixel(1300,1050)!=inside_before,pixel=pixel(1300,1050))
            if tool=='highlighter':
                a=anns[0]
                check('épaisseur automatique et transparence',a.get('autoSize') is True and a.get('opacity')==0.35 and 1<=a['thickness']<=128,thickness=a.get('thickness'))
        else:
            check('sommet ellipse rouge',max(abs(a-b) for a,b in zip(pixel(1300,700),red))<25,pixel=pixel(1300,700))
            check('centre non rempli',pixel(1300,1050)!=red,pixel=pixel(1300,1050))
        E.keys_ctrl(0x5A,pump)
        e=E.ed(pump)
        check('annulation supprime la forme',not e['page']['annotations'])
        if tool in ('blur','pixelate'):
            check('annuler restaure les pixels originaux',pixel(1300,1050)==inside_before)
        E.keys_ctrl(0x59,pump)
        e=E.ed(pump)
        check('rétablissement restaure la forme',len(e['page']['annotations'])==1 and e['page']['annotations'][0]['type']==tool)
        if tool in ('blur','pixelate'):
            H.keys(0x1B);pump(.3);e=E.ed(pump)
            check('rétablir reproduit exactement les pixels masqués',pixel(1300,1050)==masked_before)
            Q.click(screen(e,1300,1050),pump);e=E.ed(pump)
            sx,sy=screen(e,1100,1000);tx,ty=screen(e,1900,1000)
            H.place(sx,sy,pump);H.button(H.DOWN);pump(.15)
            try:
                H.send(tx,ty,0);pump(.6);e=E.ed(pump)
                live=e['page'].get('previewAnnotations',e['page']['annotations'])
                check('aperçu du masque suit le déplacement avant relâchement',live[0]['transform'][4]>100,preview=live[0]['transform'])
                check('la nouvelle zone est masquée pendant le geste',pixel(2300,1050)!=moved_target_before,pixel=pixel(2300,1050),before=moved_target_before)
                check('ancienne zone libérée pendant le geste',pixel(1300,1050)==inside_before)
                check('historique inchangé pendant le geste',e['page']['annotations'][0]['transform'][4]==0)
            finally:
                H.button(H.UP);pump(.5)
            e=E.ed(pump)
            check('déplacement validé au relâchement',e['page']['annotations'][0]['transform'][4]>100)
            a=e['page']['annotations'][0]
            # Resize now lives in the affine frame, preserving local geometry.
            def physical_width(annotation):
                m=annotation['transform']
                return annotation['w']*(m[0]*m[0]+m[1]*m[1])**.5
            ax=a['x']+a['transform'][4];ay=a['y']+a['transform'][5]
            anchor=e['page'].get('resizeAnchor')
            check('poignée de redimensionnement présente',anchor is not None,selected=e['page']['selected'],anchor=anchor)
            assert anchor is not None
            sx=round(e['client'][0]+(e['page']['stage'][0]+anchor['x'])*e['scale'])
            sy=round(e['client'][1]+(e['page']['stage'][1]+anchor['y'])*e['scale'])
            tx=sx+round(500*gx*e['page']['zoom']*e['scale'])
            ty=sy+round(150*gy*e['page']['zoom']*e['scale'])
            H.place(sx,sy,pump);H.button(H.DOWN);pump(.15)
            try:
                H.send(tx,ty,0);pump(.6);e=E.ed(pump)
                live=e['page'].get('previewAnnotations',e['page']['annotations'])
                check('aperçu du masque suit le redimensionnement avant relâchement',physical_width(live[0])>physical_width(a)+100,preview_width=physical_width(live[0]))
                check('zone agrandie masquée pendant le geste',pixel(2900,1050)!=resized_target_before,pixel=pixel(2900,1050),before=resized_target_before)
                check('géométrie validée inchangée pendant le geste',e['page']['annotations'][0]==a)
            finally:
                H.button(H.UP);pump(.5)
            e=E.ed(pump)
            check('redimensionnement validé au relâchement',physical_width(e['page']['annotations'][0])>physical_width(a)+100)
        if tool=='arrow':
            Q.click(screen(e,1300,1050),pump)
            e=E.ed(pump)
            for style,name in [('curved','Courbe'),('double','Double'),('thin','Fine')]:
                controls=e['page'].get('controls',[])
                control=next((c for c in controls if (c['label'] or '').strip()==name),None)
                check('contrôle style '+style,control is not None)
                if control is None: continue
                rx,ry,rw,rh=control['rect']
                Q.click((round(e['client'][0]+(rx+rw/2)*e['scale']),round(e['client'][1]+(ry+rh/2)*e['scale'])),pump)
                e=E.ed(pump)
                a=e['page']['annotations'][0]
                check('style modifié '+style,a.get('style')==style)
                if style=='curved':
                    p0,p1,c=a['start'],a['end'],a['control']
                    mx=(p0['x']+2*c['x']+p1['x'])/4
                    my=(p0['y']+2*c['y']+p1['y'])/4
                    check('courbe au milieu de Bézier',max(abs(v-w) for v,w in zip(pixel(mx,my),red))<40,pixel=pixel(mx,my))
                    inputs=[c for c in e['page']['controls'] if not c['label']]
                    check('champs de courbure disponibles',len(inputs)==2)
                    if len(inputs)==2:
                        rx,ry,rw,rh=inputs[0]['rect']
                        Q.click((round(e['client'][0]+(rx+rw/2)*e['scale']),round(e['client'][1]+(ry+rh/2)*e['scale'])),pump)
                        H.keys(0x11,0x41)
                        import ctypes
                        for char in '900':
                            arr=(H.KINPUT*2)(H.KINPUT(type=1,ki=H.KEYBDINPUT(0,ord(char),4,0,None)),H.KINPUT(type=1,ki=H.KEYBDINPUT(0,ord(char),6,0,None)))
                            assert H.u32.SendInput(2,arr,ctypes.sizeof(H.KINPUT))==2
                            pump(.15)
                        H.keys(0x09);pump(.3)
                        e=E.ed(pump)
                        check('courbure modifiable',e['page']['annotations'][0]['control']['x']==900)
                elif style=='double':
                    import math
                    s,t=a['start'],a['end']; dx=t['x']-s['x'];dy=t['y']-s['y'];length=math.hypot(dx,dy)
                    for end,sign in [(s,1),(t,-1)]:
                        # Intérieur de la tête, à l'écart de l'axe : prouve le triangle rempli et non un simple trait.
                        px=end['x']+sign*dx/length*10-dy/length*3
                        py=end['y']+sign*dy/length*10+dx/length*3
                        check('tête double '+str(sign),max(abs(v-w) for v,w in zip(pixel(px,py),red))<50,pixel=pixel(px,py))
        if tool=='counter':
            Q.click(screen(e,1200,1100),pump)
            e=E.ed(pump)
            check('numérotation séquentielle',[a['number'] for a in e['page']['annotations']]==[1,2])
            Q.click(screen(e,700,700),pump)
            H.keys(0x2E);pump(.3)
            e=E.ed(pump)
            check('renumérotation après suppression',[a['number'] for a in e['page']['annotations']]==[1])
        if tool=='text':
            Q.click(screen(e,900,800),pump)
            e=E.ed(pump)
            for style in ('plain','filled','outlined','shadow','banner','speech','mono'):
                control=next((c for c in e['page'].get('controls',[]) if c['label']==style),None)
                check('contrôle texte '+style,control is not None)
                if control is None:continue
                rx,ry,rw,rh=control['rect']
                Q.click((round(e['client'][0]+(rx+rw/2)*e['scale']),round(e['client'][1]+(ry+rh/2)*e['scale'])),pump)
                e=E.ed(pump)
                a=e['page']['annotations'][0]
                check('style texte '+style,a.get('style')==style)
                sx,sy=screen(e,a['x']+10,a['y']+10)
                tx,ty=screen(e,a['x']+350,a['y']+90)
                patch=ImageGrab.grab(bbox=(sx,sy,tx,ty),all_screens=True).convert('RGB')
                red_pixels=sum(1 for p in patch.getdata() if max(abs(v-w) for v,w in zip(p,red))<25)
                check('rendu texte visible '+style,red_pixels>10,red_pixels=red_pixels)
                patch.save(out/('text_'+style+'.png'))
            fields=[c for c in e['page']['controls'] if not c['label']]
            check('champ contenu disponible',len(fields)>=1)
            if fields:
                rx,ry,rw,rh=fields[0]['rect']
                Q.click((round(e['client'][0]+(rx+rw/2)*e['scale']),round(e['client'][1]+(ry+rh/2)*e['scale'])),pump)
                H.keys(0x11,0x41)
                import ctypes
                for char in 'Validation V1':
                    arr=(H.KINPUT*2)(H.KINPUT(type=1,ki=H.KEYBDINPUT(0,ord(char),4,0,None)),H.KINPUT(type=1,ki=H.KEYBDINPUT(0,ord(char),6,0,None)))
                    assert H.u32.SendInput(2,arr,ctypes.sizeof(H.KINPUT))==2
                    pump(.05)
                H.keys(0x09);pump(.3)
                e=E.ed(pump)
                check('contenu texte éditable',e['page']['annotations'][0]['text']=='Validation V1',text=e['page']['annotations'][0]['text'])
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
