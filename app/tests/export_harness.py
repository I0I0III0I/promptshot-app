"""Native export gate, RESERVED TO PARENT. --armed required.
Stops PromptShot; opens SYNTH editable .pshot by argv; drives real UI, native
save dialog, clipboard and OLE accept/reject targets. Never run concurrently
with desktop work. No registry/install or monitor changes. See EXPORT_V1.md.
"""
import argparse
import ctypes
import json
import os
from pathlib import Path
import subprocess
import time
from export_fixture import write_fixture,inspect_png


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--armed',action='store_true')
    p.add_argument('--exe',type=Path,required=True)
    args=p.parse_args()
    if not args.armed:raise SystemExit('Refus : --armed requis ; banc natif réservé au parent.')
    # All desktop imports/COM construction remain behind explicit opt-in.
    import tkinter as tk
    from PIL import Image,ImageGrab
    import capture_harness as H
    import quick_harness as Q
    import editor_harness as E
    from ole_file_target import OleFileTarget
    exe=args.exe.resolve()
    assert exe.is_file(),exe
    out=(Path(__file__).resolve().parent/'out'/'export-v1').resolve()
    live=out/'live';live.mkdir(parents=True,exist_ok=True)
    for old in live.glob('*.json'):old.unlink()
    project,oracle=write_fixture(out)
    saved=out/'SYNTH été aplati.png';saved.unlink(missing_ok=True)
    H.LIVE=live
    results=[];targets=[];process=None
    root=tk.Tk();root.title('SYNTH OLE target — parent only')
    root.geometry('360x200+40+80');root.attributes('-topmost',True)
    accept=tk.Label(root,text='OLE accept CF_HDROP',width=36,height=4);accept.pack(fill='both',expand=True)
    reject=tk.Label(root,text='OLE reject',width=36,height=4);reject.pack(fill='both',expand=True)
    root.update()

    def pump(seconds=.1):
        until=time.monotonic()+seconds
        while time.monotonic()<until:
            root.update();time.sleep(.01)

    def check(name,ok,**details):
        results.append(dict(test=name,ok=bool(ok),**details))
        print('OK' if ok else 'FAIL',name,details,flush=True)
        if not ok:raise AssertionError(name)

    def state(predicate=lambda e:True):
        e=E.ed(pump,predicate,timeout=20)
        check('état éditeur demandé disponible',e is not None and predicate(e))
        assert e is not None
        return e

    def control_point(e,label):
        c=next(c for c in e['page']['controls'] if c['label']==label)
        x,y,w,h=c['rect']
        return round(e['client'][0]+(x+w/2)*e['scale']),round(e['client'][1]+(y+h/2)*e['scale'])

    def click(label):Q.click(control_point(state(),label),pump)

    def type_unicode(text):
        for char in text:
            raw=char.encode('utf-16-le')
            for i in range(0,len(raw),2):
                unit=int.from_bytes(raw[i:i+2],'little')
                seq=(H.KINPUT*2)(*[H.KINPUT(type=1,ki=H.KEYBDINPUT(0,unit,flag,0,None)) for flag in (4,6)])
                assert H.u32.SendInput(2,seq,ctypes.sizeof(H.KINPUT))==2

    def assert_image(image):
        image=image.convert('RGBA')
        check('dimensions physiques du crop',list(image.size)==oracle['size'],actual=list(image.size))
        for sample in oracle['samples']:
            actual=list(image.getpixel(tuple(sample['point'])))
            check('oracle pixel indépendant '+str(sample['point']),actual==sample['rgba'],actual=actual,expected=sample['rgba'])
        return image

    def drag(widget,cancel=False):
        e=state();src=control_point(e,'Glisser')
        editor=Q.find_window(lambda title,cls:title=='PromptShot — éditeur',timeout=5)
        check('fenêtre source éditeur',bool(editor));Q.u32.SetForegroundWindow(editor);pump(.2)
        dst=(widget.winfo_rootx()+widget.winfo_width()//2,widget.winfo_rooty()+widget.winfo_height()//2)
        H.place(*src,pump);pump(.3)  # WebView receives pointer entry before the press.
        H.send(*src,H.DOWN);pump(1.2)  # raster/PNG preparation while genuinely pressed

        try:
            for i in range(1,31):
                H.send(round(src[0]+(dst[0]-src[0])*i/30),round(src[1]+(dst[1]-src[1])*i/30),0);pump(.03)
            pump(.3)
            if cancel:
                # OLE polls Escape's down state; an atomic down/up batch can be missed.
                key=H.KINPUT(type=1,ki=H.KEYBDINPUT(0x1B,0,0,0,None))
                H.u32.SendInput(1,ctypes.byref(key),ctypes.sizeof(key))
                try:pump(.3)
                finally:
                    key=H.KINPUT(type=1,ki=H.KEYBDINPUT(0x1B,0,2,0,None))
                    H.u32.SendInput(1,ctypes.byref(key),ctypes.sizeof(key))
        finally:
            H.send(*dst,H.UP);pump(.5)


    try:
        targets.append(OleFileTarget(accept.winfo_id(),True))
        targets.append(OleFileTarget(reject.winfo_id(),False))
        subprocess.run(['taskkill','/F','/IM',exe.name],capture_output=True)
        env=dict(os.environ,PROMPTSHOT_TEST_OUT=str(live),PROMPTSHOT_CONFIG_DIR=str(out/'config'))
        process=subprocess.Popen([str(exe),str(project)],env=env)
        check('fenêtre éditeur présentée',H.wait_file(live/'editor_open.json',pump,25) is not None)
        editor=Q.find_window(lambda title,cls:title=='PromptShot — éditeur',timeout=5)
        check('éditeur visible',bool(editor));Q.u32.SetForegroundWindow(editor);pump(.8)
        e=state(lambda e:e['page']['w']==640 and len(e['page']['annotations'])==5)
        check('sources JPEG/WebP restaurées',len(e['page'].get('sources',[]))==2)
        # Exact new filename, not a quick-save setting or project serialization.
        click('Enregistrer en PNG')
        dialog=Q.find_window(lambda title,cls:title=='Enregistrer en PNG — image aplatie',timeout=10)
        check('dialogue Windows PNG',bool(dialog));Q.u32.SetForegroundWindow(dialog)
        pump(.6)  # IFileDialog exists before its filename field receives focus.
        H.keys(0x11,0x41);type_unicode(str(saved));H.keys(0x0D)
        state(lambda e:'PNG enregistré' in e['page'].get('outputStatus',''))
        check('fichier exact choisi',saved.is_file())
        png=saved.read_bytes();image=assert_image(inspect_png(png))
        # Cancel must neither overwrite the completed file nor mark project saved.
        click('Enregistrer en PNG')
        dialog=Q.find_window(lambda title,cls:title=='Enregistrer en PNG — image aplatie',timeout=10)
        check('second dialogue annulable',bool(dialog));Q.u32.SetForegroundWindow(dialog);H.keys(0x1B)
        state(lambda e:'annul' in e['page'].get('outputStatus',''))
        check('annulation conserve le fichier',saved.read_bytes()==png)
        click('Copier');state(lambda e:e['page'].get('outputStatus')=='Image copiée')
        clipboard=ImageGrab.grabclipboard()
        check('presse-papiers Windows image',isinstance(clipboard,Image.Image))
        assert isinstance(clipboard,Image.Image)
        check('pixels copie = PNG exacts',clipboard.convert('RGBA').size==image.size and clipboard.convert('RGBA').tobytes()==image.tobytes())
        drag(accept)
        state(lambda e:e['page'].get('outputStatus')=='Image déposée')
        check('vrai OLE CF_HDROP reçu',len(targets[0].paths)==1 and not targets[0].errors,events=targets[0].events,errors=targets[0].errors)
        dropped=Path(targets[0].paths[0]);check('fichier aplati encore lisible après retour OLE',dropped.is_file())
        check('octets drag = PNG final neuf',dropped.read_bytes()==png)
        assert_image(inspect_png(dropped.read_bytes()))
        drag(reject)
        state(lambda e:'annul' in e['page'].get('outputStatus',''))
        check('cible refus OLE sans fichier reçu',not targets[1].paths and 'enter' in targets[1].events,events=targets[1].events)
        before=len(targets[0].paths);drag(accept,cancel=True)
        state(lambda e:'annul' in e['page'].get('outputStatus',''))
        check('Échap annule le drag',len(targets[0].paths)==before)
        results.append(dict(test='visuel DS/thèmes, 3 applications externes et performances',skipped=True,reason='recette parent distincte, non prouvée par cible OLE synthétique'))
    finally:
        H.send(0,0,H.UP)
        for target in targets:target.close()
        root.destroy()
        subprocess.run(['taskkill','/F','/IM',exe.name],capture_output=True)
        if process and process.poll() is None:process.kill()
        (out/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    return 0


if __name__=='__main__':raise SystemExit(main())
