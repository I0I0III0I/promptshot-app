"""Banc de l'étape 4 : plein écran, minuteur, fenêtre.

Mire à coordonnées absolues sur chaque écran (banc de l'étape 0). Le mode est déclenché par un 2e lancement
`promptshot.exe --capture <mode>` (relayé à l'instance en cours). Pour chaque écran :
  - plein écran : PNG = écran du curseur entier, pixel pour pixel (mire + interface système alignée) ;
  - minuteur : capture après ~3 s, écran entier, SANS la carte du minuteur ;
  - fenêtre (sans bordure) : une fenêtre de test à motif distinct ; clic dessus -> PNG = son rectangle exact ;
  - fenêtre (normale, décorée) : rectangle = cadre visible DWM (sans la bordure invisible), contenu = écran.

  python modes_harness.py <label>
"""
import ctypes, json, os, subprocess, sys, time
from ctypes import wintypes
from pathlib import Path
import numpy as np
import tkinter as tk
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
import capture_harness as H

u32, dwm = ctypes.windll.user32, ctypes.windll.dwmapi


def launch(mode):
    subprocess.Popen([str(H.EXE), "--capture", mode])


def wait_result(pump, timeout=15):
    if H.wait_file(H.LIVE / "capture.png", pump, timeout) is None or H.wait_file(H.LIVE / "result.json", pump, 5) is None:
        return None, None
    pump(0.1)
    return (json.loads((H.LIVE / "result.json").read_text(encoding="utf-8")),
            np.asarray(Image.open(H.LIVE / "capture.png").convert("RGB")))


def clear():
    for f in H.LIVE.glob("*"):
        f.unlink()


def compare(img, x, y, w, h, before, ref):
    """0 pixel faux là où la mire (ou le motif attendu) est visible ; ailleurs (interface système) image = écran figé."""
    if img.shape != (h, w, 3):
        return dict(ok=False, error=f"taille {img.shape[1]}x{img.shape[0]} au lieu de {w}x{h}")
    visible = (before == ref).all(-1)
    bad_ref = int(((img != ref).any(-1) & visible).sum())
    bad_screen = int((img != before).any(-1).sum())
    return dict(ok=bad_ref == 0 and visible.mean() > 0.9, bad_vs_reference=bad_ref, bad_vs_screen=bad_screen,
                reference_visible_pct=round(float(visible.mean()) * 100, 2))


def frame_bounds(hwnd):
    r = wintypes.RECT()
    dwm.DwmGetWindowAttribute(wintypes.HWND(hwnd), 9, ctypes.byref(r), ctypes.sizeof(r))  # EXTENDED_FRAME_BOUNDS
    return r.left, r.top, r.right - r.left, r.bottom - r.top


class TestWindow:
    """Fenêtre de test au premier plan affichant un motif distinct de la mire (bleu inversé)."""
    def __init__(self, root, x, y, w, h, decorated):
        self.w = tk.Toplevel(root)
        if not decorated:
            self.w.overrideredirect(True)
        self.w.title("PromptShot banc fenêtre")
        self.ref = H.pattern(x, y, w, h); self.ref[..., 2] ^= 0xFF
        ppm = H.HERE / "_mire_win.ppm"; Image.fromarray(self.ref).save(ppm)
        self.img = tk.PhotoImage(file=str(ppm))
        tk.Label(self.w, image=self.img, bd=0, highlightthickness=0).place(x=0, y=0)
        self.w.attributes("-topmost", True)
        self.decorated = decorated
        self.want = (x, y, w, h)
        # Même méthode que les mires (validée) : géométrie Tk = position du coin haut-gauche de la fenêtre.
        self.w.geometry(f"{w}x{h}+{x}+{y}")
        root.update(); time.sleep(0.3); root.update()
        self.hwnd = u32.GetParent(self.w.winfo_id()) or self.w.winfo_id()
        # Origine réelle de la zone cliente (le motif y commence), en pixels physiques.
        pt = wintypes.POINT(0, 0); u32.ClientToScreen(self.w.winfo_id(), ctypes.byref(pt))
        self.client = (pt.x, pt.y)

    def close(self):
        self.w.destroy()


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "modes"
    mons = H.monitors()
    H.LIVE.mkdir(parents=True, exist_ok=True)
    clear()
    subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
    app = subprocess.Popen([str(H.EXE)], env=dict(os.environ, PROMPTSHOT_TEST_OUT=str(H.LIVE)))
    time.sleep(4)
    mires = H.Mires(mons)
    results = []

    def record(r):
        results.append(r)
        print(("OK  " if r["ok"] else "ÉCHEC"), json.dumps(r, ensure_ascii=False)[:260])

    try:
        for mi, m in enumerate(mons):
            W, Hh = m["w"], m["h"]
            # ---------------------------------------------------------------- plein écran
            H.place(m["x"] + W // 2, m["y"] + Hh // 2, mires.pump); mires.pump(0.8)
            before = H.screen_truth(m["x"], m["y"], W, Hh)
            clear(); launch("screen")
            res, img = wait_result(mires.pump)
            if res is None:
                record(dict(mode="screen", monitor=m["name"], ok=False, error="pas de capture"))
            else:
                c = compare(img, m["x"], m["y"], W, Hh, before, H.pattern(m["x"], m["y"], W, Hh))
                rect_ok = res["rect"] == dict(x=m["x"], y=m["y"], w=W, h=Hh)
                record(dict(mode="screen", monitor=m["name"], scale=m["scale"], rect=res["rect"], **{**c, "ok": c["ok"] and rect_ok}))
            mires.pump(0.5)

            # ---------------------------------------------------------------- minuteur
            H.place(m["x"] + W // 3, m["y"] + Hh // 3, mires.pump); mires.pump(0.8)
            before = H.screen_truth(m["x"], m["y"], W, Hh)
            clear(); t = time.time(); launch("timer")
            mires.pump(1.0)
            card_visible = bool((H.screen_truth(m["x"], m["y"], W, Hh) != before).any())  # carte affichée pendant le décompte
            res, img = wait_result(mires.pump, 10)
            delay = round(time.time() - t, 2)
            if res is None:
                record(dict(mode="timer", monitor=m["name"], ok=False, error="pas de capture"))
            else:
                c = compare(img, m["x"], m["y"], W, Hh, before, H.pattern(m["x"], m["y"], W, Hh))
                rect_ok = res["rect"] == dict(x=m["x"], y=m["y"], w=W, h=Hh)
                record(dict(mode="timer", monitor=m["name"], scale=m["scale"], delay_s=delay, card_visible_during=card_visible,
                            **{**c, "ok": c["ok"] and rect_ok and card_visible and 3.0 <= delay <= 5.0}))
            mires.pump(0.5)

            # ---------------------------------------------------------------- fenêtres
            for decorated in (False, True):
                x, y, w, h = m["x"] + 211, m["y"] + 173, 517, 331
                tw = TestWindow(mires.root, x, y, w, h, decorated)
                mires.pump(0.6)
                fb = frame_bounds(tw.hwnd)
                print("  fenêtre de test :", "décorée" if decorated else "sans bordure", "cadre", fb, "client", tw.client)
                H.place(x + w // 2, y + h // 2, mires.pump); mires.pump(0.4)
                before = H.screen_truth(*fb)
                clear(); launch("window")
                if H.wait_file(H.LIVE / "ready.json", mires.pump, 15) is None:
                    record(dict(mode="window", monitor=m["name"], ok=False, error="sélection jamais prête")); tw.close(); continue
                mires.pump(0.4)
                H.button(H.DOWN); mires.pump(0.05); H.button(H.UP)
                res, img = wait_result(mires.pump)
                tw.close()
                if res is None:
                    record(dict(mode="window", decorated=decorated, monitor=m["name"], ok=False, error="pas de capture")); continue
                want = dict(x=fb[0], y=fb[1], w=fb[2], h=fb[3])
                if decorated:
                    # Le cadre (titre, bordure) n'est pas du motif : on exige l'égalité avec l'écran figé, et le motif
                    # dans la zone cliente.
                    bad = int((img != before).any(-1).sum()) if img.shape == before.shape else -1
                    cx0, cy0 = tw.client[0] - fb[0], tw.client[1] - fb[1]
                    client = img[cy0:cy0 + h, cx0:cx0 + w] if img.shape == before.shape else None
                    bad_client = corners = -1
                    if client is not None and client.shape == tw.ref.shape:
                        diff = (client != tw.ref).any(-1)
                        # Coins arrondis de Windows 11 (rayon 8 px logiques) : dessinés par le système, exclus du
                        # motif. La capture doit quand même y être identique à l'écran (bad_vs_screen).
                        r = int(np.ceil(8 * m["scale"])) + 2
                        corner = np.zeros_like(diff)
                        corner[-r:, :r] = True
                        corner[-r:, -r:] = True
                        corners = int((diff & corner).sum())
                        bad_client = int((diff & ~corner).sum())
                    c = dict(bad_vs_screen=bad, bad_in_client=bad_client, rounded_corner_px=corners, ok=bad == 0 and bad_client == 0)
                else:
                    assert tw.client == (x, y), f"fenêtre de test mal placée : {tw.client}"
                    c = compare(img, x, y, w, h, before, tw.ref)
                record(dict(mode="window", decorated=decorated, monitor=m["name"], scale=m["scale"], expected=want,
                            rect=res["rect"], **{**c, "ok": c["ok"] and res["rect"] == want}))
                mires.pump(0.5)
    finally:
        mires.close(); app.kill()
        subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
        for p in H.HERE.glob("_mire_*.ppm"):
            p.unlink(missing_ok=True)
    passed = sum(r["ok"] for r in results)
    out = H.OUT / label; out.mkdir(parents=True, exist_ok=True)
    (out / "report.json").write_text(json.dumps(dict(label=label, monitors=mons, results=results, passed=passed,
                                                     total=len(results)), indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{passed}/{len(results)} cas exacts")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
