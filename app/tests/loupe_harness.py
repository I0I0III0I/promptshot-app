"""Banc de l'étape 3 : la loupe montre-t-elle exactement les pixels sous le curseur ?

Mire à coordonnées absolues sur chaque écran ; Ctrl+Maj+S ; le curseur est placé sur des pixels choisis
(centre, coins, bords). L'app écrit loupe.json (PROMPTSHOT_TEST_OUT) : grille 11 x 11 et position.
Vérifié pour chaque point :
  - la position annoncée par la loupe = pixel du curseur (absolu) ;
  - chaque case = le pixel de la mire correspondant (décodé), -1 exactement hors écran ;
  - la case centrale = le pixel sous le curseur.
Le viseur est dessiné à partir de la même position : il est vérifié par la position.

  python loupe_harness.py <label>
"""
import json, os, subprocess, sys, time
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).parent))
import capture_harness as H

N, R = 11, 5


def expected_grid(m, x, y):
    """Grille attendue : couleurs de la mire autour de (x, y) local ; -1 hors écran."""
    g = []
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            lx, ly = x + dx, y + dy
            if 0 <= lx < m["w"] and 0 <= ly < m["h"]:
                r, gg, b = H.pattern(m["x"] + lx, m["y"] + ly, 1, 1)[0, 0]
                g.append((int(r) << 16) | (int(gg) << 8) | int(b))
            else:
                g.append(-1)
    return g


def points(m):
    W, Hh = m["w"], m["h"]
    return [("centre", W // 2, Hh // 2), ("impair", 333, 211), ("coin_hg", 0, 0), ("coin_bd", W - 1, Hh - 1),
            ("bord_d", W - 1, Hh // 3), ("bord_h", W // 3, 0), ("presque_bord", 3, Hh - 4)]


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "loupe"
    mons = H.monitors()
    H.LIVE.mkdir(parents=True, exist_ok=True)
    for f in H.LIVE.glob("*"): f.unlink()
    subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
    app = subprocess.Popen([str(H.EXE)], env=dict(os.environ, PROMPTSHOT_TEST_OUT=str(H.LIVE)))
    time.sleep(4)
    mires = H.Mires(mons)
    results = []
    try:
        for mi, m in enumerate(mons):
            # Écran visé : le curseur y est avant le raccourci ; mire visible hors barre des tâches.
            H.place(m["x"] + m["w"] // 2, m["y"] + m["h"] // 2, mires.pump)
            mires.pump(0.6)
            before = H.screen_truth(m["x"], m["y"], m["w"], m["h"])  # ce qui sera figé (mire + barre des tâches)
            for f in H.LIVE.glob("*"): f.unlink()
            H.hotkey()
            if H.wait_file(H.LIVE / "ready.json", mires.pump, 15) is None:
                results.append(dict(monitor=m["name"], ok=False, error="sélection jamais prête"))
                print("ÉCHEC", m["name"], "sélection jamais prête"); continue
            mires.pump(0.3)
            for name, x, y in points(m):
                (H.LIVE / "loupe.json").unlink(missing_ok=True)
                ax, ay = m["x"] + x, m["y"] + y
                # Petit écart puis position exacte : garantit un événement « pointermove » sur le bon pixel.
                H.place(ax + (3 if x < m["w"] - 4 else -3), ay, mires.pump)
                H.place(ax, ay, mires.pump)
                got = None
                t = time.time()
                while time.time() - t < 3:
                    mires.pump(0.03)
                    p = H.LIVE / "loupe.json"
                    if p.exists():
                        try:
                            d = json.loads(p.read_text(encoding="utf-8"))
                        except ValueError:
                            continue
                        if d["abs"] == [ax, ay]:
                            got = d; break
                exp = expected_grid(m, x, y)
                if got is None:
                    results.append(dict(monitor=m["name"], point=name, ok=False, error="loupe jamais à cette position")); continue
                grid = got["grid"]
                bad = [i for i in range(N * N) if grid[i] != exp[i]]
                # Distingue mire couverte par la barre des tâches (contenu système) d'une vraie erreur.
                sys_ui = []
                for i in bad:
                    lx, ly = x + i % N - R, y + i // N - R
                    real = before[ly, lx] if exp[i] != -1 else None
                    if real is not None and ((int(real[0]) << 16) | (int(real[1]) << 8) | int(real[2])) != exp[i]:
                        sys_ui.append(i)
                real_bad = [i for i in bad if i not in sys_ui]
                ok = got["x"] == x and got["y"] == y and not real_bad and grid[R * N + R] == exp[R * N + R]
                results.append(dict(monitor=m["name"], scale=m["scale"], point=name, local=[x, y], ok=ok,
                                    loupe_pos=[got["x"], got["y"]], cases_hors_ecran=grid.count(-1),
                                    cases_fausses=len(real_bad), cases_sous_ui_systeme=len(sys_ui)))
                print(("OK  " if ok else "ÉCHEC"), m["name"], name, results[-1])
            H.keys(0x1B)  # Échap : fin de session
            mires.pump(0.6)
    finally:
        mires.close(); app.kill()
        subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
        for p in H.HERE.glob("_mire_*.ppm"): p.unlink(missing_ok=True)
    passed = sum(r["ok"] for r in results)
    out = H.OUT / label; out.mkdir(parents=True, exist_ok=True)
    (out / "report.json").write_text(json.dumps(dict(label=label, monitors=mons, results=results, passed=passed,
                                                     total=len(results)), indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{passed}/{len(results)} points exacts")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
