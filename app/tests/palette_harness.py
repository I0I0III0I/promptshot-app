"""Native step-8 gate. NOT run by automated suites.

Explicit opt-in: python palette_harness.py --armed <label>
Reuses capture/quick/editor harnesses, launches the release executable, stops existing
PromptShot processes (Q.start_app), writes isolated test settings, creates synthetic
mires and drives mouse/keyboard. Does NOT reconfigure monitors. Run only in the
parent's exclusive desktop test slot; executable must be rebuilt from this commit.
"""
import sys


def main():
    if '--armed' not in sys.argv:
        raise SystemExit('Refus : --armed requis (ce banc manipule le bureau).')
    import json
    import subprocess

    import capture_harness as H
    import quick_harness as Q
    import editor_harness as E

    label = next((a for a in sys.argv[1:] if a != '--armed'), 'palette')
    out = H.OUT / label
    out.mkdir(parents=True, exist_ok=True)
    H.LIVE.mkdir(parents=True, exist_ok=True)
    Q.settings(favoriteColors=[])
    app = Q.start_app()
    mons = H.monitors()
    mires = H.Mires(mons)
    pump = mires.pump
    results = []
    clicks = []
    def check(name, ok, **extra):
        results.append(dict(test=name, ok=bool(ok), **extra))
        print(('OK ' if ok else 'FAIL ') + name, extra, flush=True)
        assert ok, name
    def shield():
        return Q.find_window(lambda title, cls: cls == 'PromptShotEyedropper', timeout=1)
    def control(label):
        state = E.ed(pump)
        assert state is not None, 'État éditeur absent'
        c = next(c for c in state['page']['controls'] if c['label'] == label)
        x,y,w,h = c['rect']
        Q.click((round(state['client'][0]+(x+w/2)*state['scale']), round(state['client'][1]+(y+h/2)*state['scale'])),pump)
    try:
        m = mons[0]
        H.place(m['x']+m['w']//2,m['y']+m['h']//2,pump)
        assert Q.shot('screen',pump)
        for file in ('editor_open.json','editor.json'):
            (H.LIVE/file).unlink(missing_ok=True)
        # Keep a small topmost SYNTH target outside the centered editor.
        # Lowering a full-screen mire places it behind unrelated desktop apps,
        # so its expected pixels would not actually be visible to the pipette.
        for w,m in zip(mires.wins,mons):
            w.geometry(f"96x96+{m['x']}+{m['y']}")
            w.bind('<ButtonPress-1>',lambda event:clicks.append('down'))
            w.bind('<ButtonRelease-1>',lambda event:clicks.append('up'))
        subprocess.Popen([str(H.EXE),'--annotate'])
        check('éditeur prêt',H.wait_file(H.LIVE/'editor_open.json',pump,15) is not None)
        pump(.6)
        for index,m in enumerate(mons):
            state=E.ed(pump)
            assert state is not None, 'État éditeur absent'
            candidate=None
            # Require an actual visible SYNTH pixel outside the editor. Never silently
            # qualify the canvas or desktop of another application as the screen oracle.
            for dx,dy in [(32,32),(m['w']-33,32),(32,m['h']-33),(m['w']-33,m['h']-33)]:
                x,y=m['x']+dx,m['y']+dy
                rgb=H.screen_truth(x,y,1,1)[0,0].tolist()
                if rgb==H.pattern(x,y,1,1)[0,0].tolist():
                    candidate=(x,y); break
            check(f'écran {index}: pixel synthétique visible (précondition)',candidate is not None, monitor=m)
            assert candidate is not None
            control('Pipette écran')
            check(f'écran {index}: bouclier natif visible',bool(shield()))
            H.place(*candidate,pump)
            x,y=H.cursor()
            # The screen remains frozen; independent process reads the shield's screen
            # output at the ACTUAL physical cursor location, including negative origins.
            rgb=H.screen_truth(x,y,1,1)[0,0].tolist()
            check(f'écran {index}: oracle mire physique exact',rgb==H.pattern(x,y,1,1)[0,0].tolist(),point=[x,y])
            expected='#'+''.join(f'{c:02X}' for c in rgb)
            clicks.clear()
            H.button(H.DOWN);pump(.1);H.button(H.UP);pump(.6)
            state=E.ed(pump,lambda e:e['page'].get('paletteColor')==expected)
            assert state is not None, 'État éditeur absent après pipette'
            check(f'écran {index}: couleur pipette = pixel écran',state['page'].get('paletteColor')==expected,expected=expected,actual=state['page'].get('paletteColor'),point=[x,y])
            check(f'écran {index}: clic non transmis à la mire',not clicks,events=list(clicks))
            check(f'écran {index}: fenêtres natives libérées',not shield())
            before=state['page']['paletteColor']
            control('Pipette écran');check('nouvelle pipette possible',bool(shield()))
            H.keys(0x1B);pump(.6)
            check('Échap libère le bouclier',not shield())
            cancelled=E.ed(pump)
            assert cancelled is not None
            check('Échap ne change pas la couleur',cancelled['page']['paletteColor']==before)
        state=E.ed(pump)
        assert state is not None
        chosen=state['page']['paletteColor']
        control('Ajouter aux favoris')
        saved=json.loads((Q.CFG/'settings.json').read_text(encoding='utf-8'))
        check('favori écrit dans les réglages natifs',saved.get('favoriteColors')==[chosen])
        E.close_editors(pump)
        app.terminate()
        app=Q.start_app()
        # Recreate a SYNTH capture, never capture unrelated desktop contents.
        for w,m in zip(mires.wins,mons):
            w.geometry(f"{m['w']}x{m['h']}+{m['x']}+{m['y']}")
        pump(.6)
        assert Q.shot('screen',pump)
        for file in ('editor_open.json','editor.json'):
            (H.LIVE/file).unlink(missing_ok=True)
        for w,m in zip(mires.wins,mons):
            w.geometry(f"96x96+{m['x']}+{m['y']}")
        subprocess.Popen([str(H.EXE),'--annotate'])
        check('éditeur prêt après redémarrage',H.wait_file(H.LIVE/'editor_open.json',pump,15) is not None)
        pump(.6)
        state=E.ed(pump)
        assert state is not None
        check('favori restauré dans la palette',any(c['label']==f'Favori {chosen}' for c in state['page']['controls']))
        control(f'Favori {chosen}')
        state=E.ed(pump)
        assert state is not None
        check('favori règle la couleur active',state['page']['paletteColor']==chosen)
        control('Retirer des favoris')
        saved=json.loads((Q.CFG/'settings.json').read_text(encoding='utf-8'))
        check('retrait du favori persisté',saved.get('favoriteColors')==[])
        check('configuration des écrans inchangée',H.monitors()==mons)
    finally:
        H.button(H.UP)
        H.keys(0x1B)
        E.close_editors(pump)
        app.terminate()
        mires.close()
        (out/'report.json').write_text(json.dumps(dict(monitors=mons,results=results),indent=2),encoding='utf-8')


if __name__ == '__main__':
    main()
