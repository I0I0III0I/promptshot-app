"""Étape 10 : banc natif parent uniquement, aucun registre/installation.
--armed obligatoire : arrête PromptShot, lance la release, pilote bureau/dialogues.
Contrat et limites dans PROJECT_V1.md. Pas une preuve d'association Windows installée.
"""
import argparse
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import time


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--armed', action='store_true')
    parser.add_argument('--exe', type=Path)
    args = parser.parse_args()
    if not args.armed:
        raise SystemExit('Refus : --armed requis (banc réservé au parent).')
    # All native imports are behind the explicit opt-in, including desktop reads.
    import ctypes
    from PIL import Image
    import capture_harness as H
    import quick_harness as Q
    import editor_harness as E
    exe = args.exe.resolve() if args.exe else H.EXE
    out = (H.OUT / 'project-v1').resolve()
    live = out / 'live'
    live.mkdir(parents=True, exist_ok=True)
    for old in live.glob('*.json'):
        old.unlink()
    H.LIVE = live
    results = []
    processes = []

    def pump(seconds=.1):
        time.sleep(seconds)

    def check(name, ok, **details):
        results.append(dict(test=name, ok=bool(ok), **details))
        print('OK' if ok else 'FAIL', name, details, flush=True)
        if not ok:
            raise AssertionError(name)

    def encoded(w, h, color, fmt):
        stream = io.BytesIO()
        Image.new('RGB', (w, h), color).save(stream, format=fmt)
        return base64.b64encode(stream.getvalue()).decode('ascii')

    png = encoded(128, 96, (31, 91, 171), 'PNG')
    jpg = encoded(64, 96, (211, 71, 41), 'JPEG')
    webp = encoded(64, 96, (71, 171, 91), 'WEBP')
    matrix = [0, 1, -1, 0, 96, 0]
    document = dict(image=dict(w=128, h=96, ref='capture:fixture-independent', transform=matrix),
                    w=96, h=256, crop=dict(x=0, y=0, w=96, h=256),
                    sources=[dict(w=64, h=96, ref='data:image/jpeg;base64,'+jpg, transform=[0, 1, -1, 0, 96, 128]),
                             dict(w=64, h=96, ref='data:image/webp;base64,'+webp, transform=[0, 1, -1, 0, 96, 192])],
                    annotations=[dict(id='native-editable-rect', type='rectFill', color='#FF0000', thickness=2,
                                      opacity=1, transform=matrix, x=10, y=10, w=30, h=20)])
    file = dict(format='pshot', version=1, image=dict(w=128, h=96, png=png), document=document)
    original = out / 'été capture combinée.pshot'
    saved = out / 'édition enregistrée.pshot'
    second = out / 'deuxième projet.pshot'
    future = out / 'version future.pshot'
    original.write_text(json.dumps(file, ensure_ascii=False), encoding='utf-8')
    file2 = json.loads(json.dumps(file))
    file2['document']['annotations'][0]['id'] = 'second-editor'
    second.write_text(json.dumps(file2), encoding='utf-8')
    bad = dict(file, version=99)
    future.write_text(json.dumps(bad), encoding='utf-8')
    future_bytes = future.read_bytes()
    saved.unlink(missing_ok=True)
    env = dict(os.environ, PROMPTSHOT_TEST_OUT=str(live), PROMPTSHOT_CONFIG_DIR=str(out / 'config'))

    def start(path, fresh=False):
        if fresh:
            subprocess.run(['taskkill', '/F', '/IM', exe.name], capture_output=True)
        for name in ('editor.json', 'editor_open.json'):
            (live / name).unlink(missing_ok=True)
        p = subprocess.Popen([str(exe), str(path)], env=env)
        processes.append(p)
        check('fenêtre native prête', H.wait_file(live/'editor_open.json', pump, 20) is not None)
        pump(.8)
        state = E.ed(pump, lambda e: e['page']['annotations'][0]['id'] == ('second-editor' if path == second else 'native-editable-rect'), timeout=20)
        check('ouverture '+('premier lancement' if fresh else 'instance existante'), state is not None and state['page']['w'] == 96 and len(state['page'].get('sources', [])) == 2)
        assert state is not None
        return state

    def control(e, label):
        c = next(c for c in e['page']['controls'] if c['label'] == label)
        x, y, w, h = c['rect']
        Q.click((round(e['client'][0]+(x+w/2)*e['scale']), round(e['client'][1]+(y+h/2)*e['scale'])), pump)

    def type_unicode(text):
        for char in text:
            # UTF-16 units, including surrogate pairs, independent of AZERTY.
            raw = char.encode('utf-16-le')
            for i in range(0, len(raw), 2):
                unit = int.from_bytes(raw[i:i+2], 'little')
                seq = (H.KINPUT*2)(*[H.KINPUT(type=1, ki=H.KEYBDINPUT(0, unit, flag, 0, None)) for flag in (4, 6)])
                assert H.u32.SendInput(2, seq, ctypes.sizeof(H.KINPUT)) == 2

    try:
        e = start(original, fresh=True)
        before = e['page']['annotations'][0]
        Q.drag_to(E.to_screen(e, 76, 25), E.to_screen(e, 66, 40), pump)
        e = E.ed(pump, lambda v: v['page']['annotations'][0]['transform'] != before['transform'])
        check('annotation modifiable après réouverture', e is not None and e['page']['annotations'][0]['transform'] != before['transform'])
        assert e is not None
        moved = e['page']['annotations'][0]
        control(e, 'Enregistrer le projet sous (Ctrl+Alt+S)')
        dialog = Q.find_window(lambda title, cls: title == 'Enregistrer le projet éditable (sources incluses)', timeout=10)
        check('dialogue natif Enregistrer sous', bool(dialog))
        Q.u32.SetForegroundWindow(dialog)
        H.keys(0x11, 0x41)
        type_unicode(str(saved))
        H.keys(0x0D)
        deadline = time.time()+15
        while not saved.exists() and time.time() < deadline:
            pump()
        check('fichier écrit par action UI', saved.exists())
        actual = json.loads(saved.read_text(encoding='utf-8'))
        check('originaux exacts, crop, sources et annotation conservés', actual['image'] == file['image'] and actual['document']['sources'] == document['sources'] and actual['document']['crop'] == document['crop'] and actual['document']['annotations'][0] == moved)
        e = start(saved, fresh=True)
        check('réouverture après arrêt du processus (pas redémarrage Windows)', e['page']['annotations'][0] == moved)
        start(second)
        processes.append(subprocess.Popen([str(exe), str(future)], env=env))
        dialog = Q.find_window(lambda title, cls: title == 'Projet PromptShot refusé', timeout=10)
        check('version future refusée visiblement', bool(dialog))
        if dialog:
            Q.u32.SetForegroundWindow(dialog)
            H.keys(0x0D)
        check('fichier futur jamais réécrit', future.read_bytes() == future_bytes)
        quick = json.loads((live/'quick.json').read_text(encoding='utf-8')) if (live/'quick.json').exists() else {}
        check('pas de nouvelle capture', not (live/'ready.json').exists() and not (live/'result.json').exists() and not quick.get('items'))
        results.append(dict(test='association Windows installée / double-clic Explorer', skipped=True, reason='installer/registre interdit au sous-agent ; procédure parent séparée'))
        results.append(dict(test='annulation de fermeture/dialogue, disque plein et rendu exact', skipped=True, reason='tests unitaires disponibles ; qualification native parent complémentaire'))
    finally:
        subprocess.run(['taskkill', '/F', '/IM', exe.name], capture_output=True)
        for p in processes:
            if p.poll() is None:
                p.kill()
        (out/'report.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
