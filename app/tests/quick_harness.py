"""Banc de l'étape 5 : Quick Access Overlay, sur la vraie application.

Réglages isolés (PROMPTSHOT_CONFIG_DIR), dossier d'enregistrement de test. Vérifie :
  pile affichée dans le coin choisi de la zone de travail de l'écran du curseur (marge 24 px × échelle),
  copier = image du presse-papiers identique à la capture, enregistrer = fichier identique,
  infos, fermer puis restaurer, pile limitée à 3, taille de carte, fermeture automatique,
  multi-écrans, et glisser-déposer vers 3 applications (Explorateur, Chrome, Edge).

  python quick_harness.py <label> [--no-drag]
"""
import ctypes, json, os, shutil, subprocess, sys, time
from ctypes import wintypes
from pathlib import Path
import numpy as np
from PIL import Image, ImageGrab
sys.path.insert(0, str(Path(__file__).parent))
import capture_harness as H

u32 = ctypes.windll.user32
CFG = H.OUT / "_cfg"
SAVE = H.OUT / "_saved"
DROP = H.OUT / "_drop"
results = []


def record(name, ok, **kw):
    results.append(dict(test=name, ok=bool(ok), **kw))
    print(("OK   " if ok else "ÉCHEC"), name, json.dumps(kw, ensure_ascii=False)[:240])


def settings(**over):
    s = dict(version=1, theme="dark", launchAtStartup=False, saveDirectory=str(SAVE), imageFormat="png",
             areaShortcut="Ctrl+Shift+S", showMagnifier=True, showCrosshair=True, timerSeconds=3,
             quickAccessSeconds=0, quickAccessPosition="bottom-left", quickAccessSize="medium")
    s.update(over)
    CFG.mkdir(parents=True, exist_ok=True)
    (CFG / "settings.json").write_text(json.dumps(s, indent=2), encoding="utf-8")


def start_app():
    subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
    for f in H.LIVE.glob("*"):
        f.unlink()
    env = dict(os.environ, PROMPTSHOT_TEST_OUT=str(H.LIVE), PROMPTSHOT_CONFIG_DIR=str(CFG))
    n_before_id[0] = 0  # les identifiants de capture repartent à 1 à chaque lancement
    p = subprocess.Popen([str(H.EXE)], env=env)
    time.sleep(4)
    return p


def quick(pump, want=None, timeout=6):
    """Dernier état publié par la pile ; attend qu'il satisfasse `want`."""
    t = time.time()
    q = None
    while time.time() - t < timeout:
        try:
            q = json.loads((H.LIVE / "quick.json").read_text(encoding="utf-8"))
            if want is None or want(q):
                return q
        except (FileNotFoundError, json.JSONDecodeError, PermissionError):
            pass
        pump(0.1)
    return q


def capture(mode, pump, n_before):
    (H.LIVE / "capture.png").unlink(missing_ok=True)
    subprocess.Popen([str(H.EXE), "--capture", mode])
    H.wait_file(H.LIVE / "capture.png", pump, 10)
    return quick(pump, lambda q: q.get("visible") and len(q.get("items", [])) >= min(n_before + 1, 3)
                 and q["items"][-1]["id"] > (n_before_id[0]))


n_before_id = [0]


def shot(mode, pump):
    q = capture(mode, pump, len(cur_items(pump)))
    if q and q.get("items"):
        n_before_id[0] = q["items"][-1]["id"]
    pump(0.6)  # rendu des vignettes + rectangles des boutons
    return quick(pump, lambda q: q.get("visible") and q.get("rects") and any(k.startswith(f"c{n_before_id[0]}.") for k in q["rects"]))


def cur_items(pump):
    q = quick(pump, timeout=0.2)
    return q.get("items", []) if q and q.get("visible") else []


def center(r, dx=None):
    x, y, w, h = r
    return (int(x + (w / 2 if dx is None else dx)), int(y + h / 2))


def click(pt, pump):
    assert H.place(*pt, pump), f"curseur non placé en {pt}"
    pump(0.25)  # survol : la couche d'actions apparaît
    H.button(H.DOWN); pump(0.05); H.button(H.UP); pump(0.4)


def same_pixels(a, b):
    a, b = np.asarray(a.convert("RGB")), np.asarray(b.convert("RGB"))
    return a.shape == b.shape and int((a != b).any(-1).sum()) == 0, a.shape, b.shape


def check_corner(q, mon_name, pos, size_css):
    wl, wt, wr, wb = q["work_area"]
    x, y, w, h = q["window"]
    k = q["monitor"]["scale"]
    m = round(24 * k)
    ok_x = (x == wl + m) if pos == "bottom-left" else (x + w == wr - m)
    ok = q["monitor"]["name"] == mon_name and ok_x and y + h == wb - m and abs(w - round(size_css * k)) <= 1
    return ok, dict(window=q["window"], work_area=q["work_area"], scale=k, monitor=q["monitor"]["name"])


# ------------------------------------------------------------------------------------------- glisser
def all_windows():
    out = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cb(h, _):
        out.append(h); return True
    u32.EnumWindows(cb, 0)
    return out


def find_window(pred, timeout=15, exclude=()):
    """Première fenêtre visible satisfaisant pred(titre, classe), hors `exclude` (fenêtres déjà ouvertes)."""
    t = time.time()
    while time.time() - t < timeout:
        found = []

        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def cb(h, _):
            if u32.IsWindowVisible(h):
                n = u32.GetWindowTextLengthW(h)
                b = ctypes.create_unicode_buffer(n + 1); u32.GetWindowTextW(h, b, n + 1)
                c = ctypes.create_unicode_buffer(256); u32.GetClassNameW(h, c, 256)
                if h not in exclude and pred(b.value, c.value):
                    found.append(h)
            return True
        u32.EnumWindows(cb, 0)
        if found:
            return found[0]
        time.sleep(0.3)
    return None


def title(h):
    n = u32.GetWindowTextLengthW(h); b = ctypes.create_unicode_buffer(n + 1); u32.GetWindowTextW(h, b, n + 1); return b.value


def drag_to(src, dst, pump):
    """Glisser avec de vrais mouvements de souris (SendInput) : certaines cibles (Paint, Edge) ignorent
    les simples repositionnements du curseur pendant la boucle OLE."""
    assert H.place(*src, pump)
    pump(0.3)
    H.send(*src, H.DOWN); pump(0.1)
    for k in range(1, 6):
        H.send(src[0] + 3 * k, src[1] - 3 * k, 0); pump(0.03)
    pump(0.5)
    for k in range(1, 41):
        H.send(round(src[0] + (dst[0] - src[0]) * k / 40), round(src[1] + (dst[1] - src[1]) * k / 40), 0); pump(0.03)
    for k in range(6):  # quelques survols sur place : la cible confirme l'effet « copier »
        H.send(dst[0] + (k % 2), dst[1], 0); pump(0.1)
    H.send(*dst, H.UP); pump(1.5)


def drag_tests(q, pump, prim):
    """Explorateur (copie du fichier), Chrome et Edge (ouvrent l'image), une cible à la fois, Chrome en instance isolée (profil temporaire), Edge en session invité : les fenêtres de l'utilisateur ne sont pas touchées."""
    rid = q["items"][-1]["id"]
    thumb = center(q["rects"][f"c{rid}.thumb"])
    tx, ty = prim["x"] + 700, prim["y"] + 120
    shutil.rmtree(DROP, ignore_errors=True); DROP.mkdir(parents=True)
    prof = H.OUT / "_edge"
    edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
    chrome = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    targets = [
        ("Explorateur", lambda: subprocess.Popen(["explorer.exe", str(DROP)]),
         lambda t, c: c == "CabinetWClass" and "_drop" in t, lambda h: any(DROP.glob("PromptShot*.png"))),
        ("Chrome", lambda: subprocess.Popen([chrome, f"--user-data-dir={prof}_chrome", "--no-first-run", "--no-default-browser-check", "--new-window", "about:blank"]),
         lambda t, c: c == "Chrome_WidgetWin_1" and "Chrome" in t, lambda h: "PromptShot" in title(h)),
        ("Edge", lambda: subprocess.Popen([edge, "--guest", "--no-first-run", "--new-window", "about:blank"]),
         lambda t, c: c == "Chrome_WidgetWin_1" and "Edge" in t, lambda h: "PromptShot" in title(h)),
    ]
    # Les mires (fenêtres « toujours au-dessus » plein écran) recevraient le dépôt : masquées le temps du glisser.
    for w in MIRES.wins:
        w.withdraw()
    pump(0.5)
    for name, launch, match, done in targets:
        before = set(all_windows())  # une fenêtre Chrome/Edge déjà ouverte par l'utilisateur ne doit pas être prise
        launch()
        h = find_window(match, exclude=before)
        if not h:
            record(f"glisser vers {name}", False, error="fenêtre cible introuvable"); continue
        pump(1.5)
        u32.ShowWindow(h, 9)
        u32.SetWindowPos(h, 0, tx, ty, 1400, 1000, 0x0040)
        u32.SetForegroundWindow(h); pump(1.5)
        (H.LIVE / "drag.json").unlink(missing_ok=True)
        drag_to(thumb, (tx + 700, ty + 550), pump)
        t = time.time()
        while time.time() - t < 8 and not done(h):
            pump(0.3)
        d = {}
        try:
            d = json.loads((H.LIVE / "drag.json").read_text(encoding="utf-8"))
        except Exception:
            pass
        under = u32.GetAncestor(u32.WindowFromPoint(wintypes.POINT(tx + 700, ty + 550)), 2)
        record(f"glisser vers {name}", done(h) and d.get("dropped"), drop=d, title=title(h),
               sous_le_curseur=title(under))
        u32.PostMessageW(h, 0x0010, 0, 0); pump(1.5)   # WM_CLOSE
        dlg = find_window(lambda t, c: c == "#32770" and "Paint" in t, timeout=1)
        if dlg:
            u32.SetForegroundWindow(dlg); H.keys(0x4E); pump(0.5)  # « Ne pas enregistrer » (N)
    for w in MIRES.wins:
        w.deiconify(); w.attributes("-topmost", True)
    pump(0.8)
    pump(2)
    for br in ("chrome", "edge"):
        shutil.rmtree(f"{prof}_{br}", ignore_errors=True)


MIRES = None


def main():
    global MIRES
    label = sys.argv[1] if len(sys.argv) > 1 else "quick"
    mons = H.monitors()
    prim = next(m for m in mons if m.get("primary", m["x"] == 0 and m["y"] == 0))
    H.LIVE.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(SAVE, ignore_errors=True)
    settings()
    app = start_app()
    mires = MIRES = H.Mires(mons)
    pump = mires.pump
    try:
        # ------------------------------------------------ 1. capture -> pile dans le coin bas gauche
        H.place(prim["x"] + prim["w"] // 2, prim["y"] + prim["h"] // 2, pump); pump(0.5)
        q = shot("screen", pump)
        ok, info = check_corner(q, prim["name"], "bottom-left", 272) if q else (False, {})
        record("pile affichée, coin bas gauche de l'écran du curseur", ok and len(q["items"]) == 1, **info)
        rid = q["items"][-1]["id"]
        capture_png = Image.open(H.LIVE / "capture.png"); capture_png.load()

        # ------------------------------------------------ 2. copier -> presse-papiers
        click(center(q["rects"][f"c{rid}.copy"], dx=40), pump)
        quick(pump, lambda q: q["items"] and q["items"][-1]["copied"])
        pump(0.3)
        clip = ImageGrab.grabclipboard()
        same = same_pixels(clip, capture_png) if isinstance(clip, Image.Image) else (False, None, None)
        q = quick(pump, lambda q: q["items"] and q["items"][-1]["copied"])
        record("copier : presse-papiers = capture, pixel pour pixel", same[0] and q["items"][-1]["copied"],
               clip=str(same[1]), capture=str(same[2]))

        # ------------------------------------------------ 3. enregistrer -> fichier
        r = q["rects"][f"c{rid}.copy"]
        click((int(r[0] + r[2] - 16 * q["monitor"]["scale"]), int(r[1] + r[3] / 2)), pump)
        q = quick(pump, lambda q: q["items"] and q["items"][-1]["saved"])
        saved = q["items"][-1]["saved"] if q else None
        ok = bool(saved) and Path(saved).exists() and Path(saved).parent == SAVE
        same = same_pixels(Image.open(saved), capture_png) if ok else (False,)
        record("enregistrer : fichier PNG dans le dossier des réglages = capture", ok and same[0], path=saved)

        # ------------------------------------------------ 4. infos -> la carte s'agrandit
        h0 = q["window"][3]
        click(center(q["rects"][f"c{rid}.info"]), pump)
        q = quick(pump, lambda q: q["window"][3] > h0)
        record("infos : panneau affiché", q["window"][3] > h0, avant=h0, apres=q["window"][3])
        click(center(q["rects"][f"c{rid}.info"]), pump)

        # ------------------------------------------------ 5. fermer puis restaurer
        q = quick(pump, lambda q: q["window"][3] == h0)
        click(center(q["rects"][f"c{rid}.close"]), pump)
        q = quick(pump, lambda q: not q["visible"])
        record("fermer : pile masquée", not q["visible"])
        subprocess.Popen([str(H.EXE), "--restore"])
        q = quick(pump, lambda q: q["visible"] and q["items"])
        record("restaurer : dernière capture fermée revenue", q["visible"] and q["items"][-1]["id"] == rid)

        # ------------------------------------------------ 6. pile limitée à 3
        for _ in range(3):
            q = shot("screen", pump)
        record("pile limitée à 3 cartes", len(q["items"]) == 3, ids=[i["id"] for i in q["items"]])

        # ------------------------------------------------ 7. glisser-déposer vers 3 applications
        if "--no-drag" not in sys.argv:
            drag_tests(q, pump, prim)

        # ------------------------------------------------ 8. multi-écrans
        for m in mons:
            H.place(m["x"] + m["w"] // 2, m["y"] + m["h"] // 2, pump); pump(0.4)
            q = shot("screen", pump)
            ok, info = check_corner(q, m["name"], "bottom-left", 272)
            record(f"multi-écrans : pile sur {m['name']}", ok, **info)
    finally:
        mires.close(); app.kill()

    # ------------------------------------------------ 9. bas droite, grande taille, fermeture auto 3 s
    settings(quickAccessPosition="bottom-right", quickAccessSize="large", quickAccessSeconds=3)
    app = start_app()
    mires = H.Mires(mons)
    pump = mires.pump
    try:
        H.place(prim["x"] + 200, prim["y"] + 200, pump); pump(0.4)
        t = time.time()
        q = shot("screen", pump)
        ok, info = check_corner(q, prim["name"], "bottom-right", 336)
        record("réglages : coin bas droite et grande taille", ok, **info)
        q = quick(pump, lambda q: not q["visible"], timeout=8)
        dt = round(time.time() - t, 1)
        record("fermeture automatique après 3 s", not q["visible"] and 2.5 <= dt <= 5.5, secondes=dt)
    finally:
        mires.close(); app.kill()
        subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)

    passed = sum(r["ok"] for r in results)
    out = H.OUT / label; out.mkdir(parents=True, exist_ok=True)
    (out / "report.json").write_text(json.dumps(dict(label=label, monitors=mons, results=results), indent=2,
                                                ensure_ascii=False), encoding="utf-8")
    print(f"{passed}/{len(results)} tests réussis")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
