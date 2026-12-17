"""Step 9 native gate, NOT qualified here. Explicit --armed required.
Creates synthetic quadrant mires, stops PromptShot, uses isolated settings, drives
real editor controls and reads independent screen pixels. No display reconfiguration.
Optional --drop waits for a HUMAN to drop the generated PNG from Explorer.
"""
import sys


def main():
    if '--armed' not in sys.argv:
        raise SystemExit('Refus : --armed requis (manipulation du bureau).')
    import ctypes
    import json
    import subprocess
    import time
    import tkinter as tk
    from PIL import Image, ImageDraw
    import capture_harness as H
    import quick_harness as Q
    import editor_harness as E

    label = next((a for a in sys.argv[1:] if not a.startswith('--')), 'image-v1')
    out = H.OUT / label
    out.mkdir(parents=True, exist_ok=True)
    H.LIVE.mkdir(parents=True, exist_ok=True)
    results = []
    colors = [(211, 31, 47), (23, 173, 91), (37, 83, 227), (239, 191, 43)]
    mons = H.monitors()
    big = max(mons, key=lambda m: m['w'] * m['h'])
    Q.settings()
    app = Q.start_app()
    mires = H.Mires(mons)
    pump = mires.pump

    def check(name, ok, **data):
        results.append(dict(test=name, ok=bool(ok), **data))
        print('OK' if ok else 'FAIL', name, data, flush=True)
        assert ok, name

    def state(want=None):
        e = E.ed(pump, want)
        assert e is not None and (want is None or want(e)), 'état éditeur absent/périmé'
        return e

    def control(label):
        e = state()
        c = next(c for c in e['page']['controls'] if c['label'] == label)
        x, y, w, h = c['rect']
        Q.click((round(e['client'][0] + (x+w/2)*e['scale']), round(e['client'][1] + (y+h/2)*e['scale'])), pump)
        pump(.3)

    def number(label, value):
        control(label)
        H.keys(0x11, 0x41)
        for char in str(value):
            seq = (H.KINPUT * 2)(*[H.KINPUT(type=1, ki=H.KEYBDINPUT(0, ord(char), flag, 0, None)) for flag in (4, 6)])
            assert H.u32.SendInput(2, seq, ctypes.sizeof(H.KINPUT)) == 2
        pump(.2)

    def pixels(name, points):
        e = state()
        for i, (x, y, rgb) in enumerate(points):
            sx, sy = E.to_screen(e, x, y)
            got = H.screen_truth(sx, sy, 1, 1)[0, 0].tolist()
            check(f'{name} pixel {i}', got == list(rgb), point=[x, y], expected=rgb, actual=got)
        (out / (name+'.json')).write_text(json.dumps(e, indent=2), encoding='utf-8')

    try:
        # Replace each synthetic coordinate grid with four wide constant-color cells.
        # Interior exact-color samples are independent of zoom/resampling and avoid handles.
        for win, mon in zip(mires.wins, mons):
            image = Image.new('RGB', (mon['w'], mon['h']))
            draw = ImageDraw.Draw(image)
            for i, rgb in enumerate(colors):
                x, y = (i % 2)*mon['w']//2, (i//2)*mon['h']//2
                draw.rectangle((x, y, x+mon['w']//2+1, y+mon['h']//2+1), fill=rgb)
            path = out / f"synth-{mon['name'].replace(chr(92), '_')}.ppm"
            image.save(path)
            photo = tk.PhotoImage(file=str(path)); mires.imgs.append(photo)
            for child in win.winfo_children():
                child.configure(image=photo)
        pump(.5)
        H.place(big['x']+big['w']//2, big['y']+big['h']//2, pump)
        check('capture synthétique', bool(Q.shot('screen', pump)))
        for f in ('editor.json', 'editor_open.json'):
            (H.LIVE/f).unlink(missing_ok=True)
        for win in mires.wins:
            win.withdraw()
        subprocess.Popen([str(H.EXE), '--annotate'])
        check('éditeur prêt', H.wait_file(H.LIVE/'editor_open.json', pump, 15) is not None)
        hwnd = Q.find_window(lambda title, cls: title == 'PromptShot — éditeur')
        assert hwnd
        Q.u32.SetForegroundWindow(hwnd); pump(.8)
        e = state(); w, h = e['page']['w'], e['page']['h']
        check('dimensions décodées de la capture', [w, h] == [big['w'], big['h']], dimensions=[w, h], monitors=mons)
        points = [(w*(.25+.5*(i%2)), h*(.25+.5*(i//2)), rgb) for i, rgb in enumerate(colors)]
        pixels('original', points)
        control('Rotation 90°'); state(lambda e: [e['page']['w'], e['page']['h']] == [h, w])
        points = [(h-y, x, rgb) for x, y, rgb in points]
        pixels('rotation', points)
        control('Retournement horizontal')
        points = [(h-x, y, rgb) for x, y, rgb in points]
        pixels('flip-horizontal', points)
        control('Retournement vertical')
        points = [(x, w-y, rgb) for x, y, rgb in points]
        pixels('flip-vertical', points)
        number('Largeur image', 600); number('Hauteur image', 400); control('Redimensionner')
        state(lambda e: [e['page']['w'], e['page']['h']] == [600, 400])
        points = [(x*600/h, y*400/w, rgb) for x, y, rgb in points]
        pixels('resize', points)
        E.keys_ctrl(0x5A, pump); state(lambda e: [e['page']['w'], e['page']['h']] == [h, w])
        E.keys_ctrl(0x59, pump); state(lambda e: [e['page']['w'], e['page']['h']] == [600, 400])
        pixels('redo-resize', points)
        # Native file-drop is an explicit interactive subgate, not a simulated helper call.
        drop = out / 'SYNTH-drop.png'; Image.new('RGB', (120, 400), (71, 139, 203)).save(drop)
        if '--drop' in sys.argv or '--auto-drop' in sys.argv:
            if '--auto-drop' in sys.argv:
                from pathlib import Path
                source=subprocess.Popen(['powershell.exe','-NoProfile','-STA','-File',str(Path(__file__).with_name('ole_file_source.ps1')),str(drop.resolve())],creationflags=subprocess.CREATE_NO_WINDOW)
                try:
                    source_hwnd=Q.find_window(lambda title,cls:title=='PromptShot SYNTH OLE source',timeout=15)
                    assert source_hwnd, 'source OLE SYNTH absente'
                    r=H.wintypes.RECT()
                    Q.u32.GetWindowRect(source_hwnd,ctypes.byref(r))
                    Q.drag_to(((r.left+r.right)//2,(r.top+r.bottom)//2),E.to_screen(state(),300,200),pump)
                finally:
                    source.terminate()
            else:
                print(f'Déposez depuis Explorer dans le canevas : {drop.resolve()} (90 s)', flush=True)
            e = E.ed(pump, lambda e: len(e['page'].get('sources', [])) == 1, timeout=90)
            check('dépôt OS reçu', e is not None and len(e['page'].get('sources', [])) == 1)
            assert e is not None
            check('combinaison dimensions', [e['page']['w'], e['page']['h']] == [720, 400])
            pixels('drop-combine', points+[(660, 200, (71, 139, 203))])
            E.keys_ctrl(0x5A, pump); state(lambda e: e['page']['w'] == 600)
            E.keys_ctrl(0x59, pump); state(lambda e: e['page']['w'] == 720)
            pixels('redo-combine', points+[(660, 200, (71, 139, 203))])
        else:
            results.append(dict(test='dépôt OS', skipped=True, reason='relancer avec --drop et déposer le PNG SYNTH'))
        # A transformed document must retain editable, correctly painted objects.
        e=state()
        H.keys(0x46);pump(.2)
        H.drag(*E.to_screen(e,80,60),*E.to_screen(e,200,140),pump)
        H.button(H.UP);pump(.4)
        e=state(lambda e:len(e['page']['annotations'])==1)
        annotation=e['page']['annotations'][0]
        check('annotation pleine créée',annotation['type']=='rectFill')
        color=tuple(int(annotation['color'][i:i+2],16) for i in (1,3,5))
        old_height=e['page']['h']
        control('Rotation 90°')
        pixels('annotation-rotated',[(old_height-100,140,color)])
        e=state()
        rotated=e['page']['annotations'][0]
        Q.drag_to(E.to_screen(e,old_height-100,140),E.to_screen(e,old_height-70,170),pump)
        e=state()
        moved=e['page']['annotations'][0]
        check('annotation reste éditable après rotation',moved['id']==annotation['id'] and moved['transform']!=rotated['transform'])
        pixels('annotation-moved',[(old_height-70,170,color)])
        E.close_editors(pump)
    finally:
        mires.close(); app.kill()
        subprocess.run(['taskkill', '/F', '/IM', H.EXE.name], capture_output=True)
        (out/'report.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    return 0 if all(r.get('ok', True) for r in results) else 1


if __name__ == '__main__':
    sys.exit(main())
