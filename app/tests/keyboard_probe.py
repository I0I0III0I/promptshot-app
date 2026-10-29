"""Test clavier : après Ctrl+Maj+S l overlay a le clavier sans clic ; Échap ferme ; un 2e raccourci rouvre."""
import ctypes, os, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import capture_harness as H
u32 = ctypes.windll.user32


def fg():
    h = u32.GetForegroundWindow(); b = ctypes.create_unicode_buffer(200); u32.GetWindowTextW(h, b, 200)
    c = ctypes.create_unicode_buffer(200); u32.GetClassNameW(h, c, 200)
    return f"{b.value!r} [{c.value}]"


H.LIVE.mkdir(parents=True, exist_ok=True)
for f in H.LIVE.glob("*"): f.unlink()
subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
app = subprocess.Popen([str(H.EXE)], env=dict(os.environ, PROMPTSHOT_TEST_OUT=str(H.LIVE)))
time.sleep(4)
mires = H.Mires(H.monitors())
mons = H.monitors()
for label, use_mire in (("avec mire au premier plan", True),):
    H.place(mons[0]["x"] + 500, mons[0]["y"] + 500, mires.pump); mires.pump(0.5)
    print("avant :", fg())
    H.hotkey(); mires.pump(1.5)
    print("après raccourci :", fg(), "| figée :", bool(u32.FindWindowW("PromptShotFrozen", None)))
    H.keys(0x1B); mires.pump(1.0)
    print("après Échap :", fg(), "| figée :", bool(u32.FindWindowW("PromptShotFrozen", None)))
    H.hotkey(); mires.pump(1.5)
    print("2e raccourci :", fg(), "| figée :", bool(u32.FindWindowW("PromptShotFrozen", None)))
mires.close(); app.kill(); subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
for p in H.HERE.glob("_mire_*.ppm"): p.unlink(missing_ok=True)
