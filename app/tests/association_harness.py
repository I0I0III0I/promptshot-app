"""Opt-in SYNTH Windows default-open gate, not an installer qualification.
Creates only previously absent HKCU .pshot / unique ProgID, verifies each write,
then removes its exact keys. Refuses existing association/UserChoice. No elevation.
"""
import argparse, base64, ctypes, io, json, os, subprocess, time, winreg
from pathlib import Path

def main():
    p=argparse.ArgumentParser();p.add_argument('--armed',action='store_true');args=p.parse_args()
    if not args.armed:raise SystemExit('--armed required: temporary HKCU association and desktop test')
    from PIL import Image
    import capture_harness as H
    import editor_harness as E
    import quick_harness as Q
    out=(H.OUT/'association-v1').resolve();live=out/'live';live.mkdir(parents=True,exist_ok=True)
    H.LIVE=live
    paths=[r'Software\Classes\.pshot',r'Software\Classes\PromptShot.V1.SynthAssociation']
    userchoice=r'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pshot\UserChoice'
    for hive,path in [(winreg.HKEY_CURRENT_USER,x) for x in paths+[userchoice]]+[(winreg.HKEY_CLASSES_ROOT,'.pshot')]:
        try:
            with winreg.OpenKey(hive,path):pass
        except FileNotFoundError:continue
        raise RuntimeError('Existing association: refusing to replace '+path)
    command='"'+str(H.EXE.resolve())+'" "%1"'
    values={paths[0]:'PromptShot.V1.SynthAssociation',paths[1]:'PromptShot SYNTH qualification',paths[1]+r'\shell\open\command':command}
    created=[];results=[]
    def check(name,ok,**details):
        results.append(dict(test=name,ok=bool(ok),**details));print('OK' if ok else 'FAIL',name,details,flush=True)
        assert ok,name
    def pump(s=.1):time.sleep(s)
    stream=io.BytesIO();Image.new('RGB',(160,120),(31,91,171)).save(stream,format='PNG')
    file=dict(format='pshot',version=1,image=dict(w=160,h=120,png=base64.b64encode(stream.getvalue()).decode()),document=dict(w=160,h=120,image=dict(w=160,h=120,ref='capture:synth-association',transform=[1,0,0,1,0,0]),annotations=[],crop=None))
    first=out/'été premier projet.pshot';second=out/'été deuxième projet.pshot'
    for path in (first,second):path.write_text(json.dumps(file),encoding='utf-8')
    saved_env={k:os.environ.get(k) for k in ('PROMPTSHOT_TEST_OUT','PROMPTSHOT_CONFIG_DIR')}
    try:
        for path,value in values.items():
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER,path) as key:
                created.append(path);winreg.SetValueEx(key,'',0,winreg.REG_SZ,value)
                check('registry readback '+path,winreg.QueryValueEx(key,'')[0]==value)
        ctypes.windll.shell32.SHChangeNotify(0x08000000,0,None,None)
        subprocess.run(['taskkill','/F','/IM',H.EXE.name],capture_output=True)
        os.environ['PROMPTSHOT_TEST_OUT']=str(live);os.environ['PROMPTSHOT_CONFIG_DIR']=str(out/'config')
        for path,phase in ((first,'cold'),(second,'existing')):
            for name in ('editor_open.json','editor.json'):(live/name).unlink(missing_ok=True)
            # ShellExecute default action resolves .pshot through Windows, no direct EXE invocation.
            os.startfile(str(path),'open')
            check('Windows default open '+phase,H.wait_file(live/'editor_open.json',pump,25) is not None)
            window=Q.find_window(lambda title,cls:title=='PromptShot — éditeur',timeout=5)
            assert window
            Q.u32.SetForegroundWindow(window);pump(.8)
            e=E.ed(pump,lambda e:e['page']['w']==160 and e['page']['h']==120,timeout=15)
            check('document loaded '+phase,e is not None and e['page']['w']==160 and e['page']['h']==120)
            assert e is not None
            x,y=E.to_screen(e,80,60);rgb=H.screen_truth(x,y,1,1)[0,0].tolist()
            check('SYNTH rendered '+phase,rgb==[31,91,171],rgb=rgb)
        check('no capture launched',not (live/'ready.json').exists() and not (live/'result.json').exists())
    finally:
        subprocess.run(['taskkill','/F','/IM',H.EXE.name],capture_output=True)
        for k,v in saved_env.items():
            if v is None:os.environ.pop(k,None)
            else:os.environ[k]=v
        # Remove only exact owned values; preserve anything concurrently changed.
        for path in created:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,path) as key:
                if winreg.QueryValueEx(key,'')[0]!=values[path]:raise RuntimeError('Registry changed: preserve '+path)
        command_path=paths[1]+r'\shell\open\command'
        order=[command_path,paths[1]+r'\shell\open',paths[1]+r'\shell',paths[1],paths[0]]
        for path in order:
            if path in created or (command_path in created and path in order[1:3]):
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER,path)
        for path in paths:
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER,path):pass
            except FileNotFoundError:
                check('temporary registry key removed '+path,True)
            else:raise RuntimeError('Registry cleanup not confirmed '+path)
        ctypes.windll.shell32.SHChangeNotify(0x08000000,0,None,None)
        (out/'report.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
if __name__=='__main__':main()
