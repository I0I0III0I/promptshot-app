"""Sonde de diagnostic : un seul glisser, avec trace du curseur et du journal de l'overlay."""
import subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import harness as H

mons = H.monitors()
mi = int(sys.argv[1]) if len(sys.argv) > 1 else 1
m = mons[mi]
mires = H.Mires(mons)
out = H.OUT / "probe"; out.mkdir(parents=True, exist_ok=True)
for f in out.glob("*"): f.unlink()
p = subprocess.Popen([str(H.EXE), "--capture", "--out", str(out)])
while not (out / "ready.json").exists(): mires.pump(0.05)
mires.pump(0.6)
x0, y0 = m["x"] + 101, m["y"] + 77
for k in range(3):
    ok = H.place(x0, y0, mires.pump)
    print("place", (x0, y0), ok, H.cursor())
    mires.pump(0.3)
    print("  après 300 ms :", H.cursor())
H.send(x0, y0, H.DOWN); mires.pump(0.2)
H.send(x0 + 40, y0 + 30, 0); mires.pump(0.2)
print("après move:", H.cursor())
H.send(x0 + 40, y0 + 30, H.UP); mires.pump(1.0)
print("exit:", p.poll())
print((out / "events.log").read_text(encoding="utf-8") if (out / "events.log").exists() else "aucun événement")
if p.poll() is None: p.kill()
mires.close()
