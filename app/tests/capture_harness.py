"""Banc de capture de l'APPLICATION (V1), repris du banc de l'étape 0.

Différences avec l'étape 0 : l'app tourne en continu ; chaque capture est déclenchée par le vrai
raccourci Ctrl+Maj+S (SendInput) ; l'app écrit ready.json / result.json / capture.png dans le dossier
désigné par PROMPTSHOT_TEST_OUT. Le banc mesure aussi le délai raccourci -> écran figé.

Rappel de la méthode de l'étape 0 :

Principe, pour chaque cas (moniteur, rectangle cible en pixels physiques) :
1. Une mire plein écran est affichée sur CHAQUE moniteur (fenêtre Tk DPI-aware, pixels physiques).
   Chaque pixel encode ses coordonnées absolues : R = x & 255, G = y & 255, B = ((x>>8)&15) | ((y>>8)&15)<<4.
   Une même couleur ne se répète donc pas avant 4096 px : tout décalage, même de 1 px, est détecté.
2. Le prototype est lancé en mode --capture : il gèle l'écran et ouvre ses overlays.
3. Le glisser de souris est simulé par SendInput aux coordonnées physiques absolues du rectangle.
4. On compare capture.png à la mire attendue sur ce rectangle : dimensions, origine décodée et chaque pixel.

Ce test ne touche à aucun réglage Windows. Les configurations (échelle, disposition) sont changées
à la main entre deux passes ; le script relève la configuration réelle et la note dans le rapport.
"""
import ctypes, json, subprocess, sys, time, os
from ctypes import wintypes
from pathlib import Path

ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # per-monitor v2

import numpy as np
from PIL import Image
import tkinter as tk

HERE = Path(__file__).resolve().parent
EXE = HERE.parent / "src-tauri" / "target" / "release" / "promptshot.exe"
OUT = HERE / "out"
LIVE = OUT / "_live"
u32 = ctypes.windll.user32


# ---------------------------------------------------------------- moniteurs
class MONITORINFOEX(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT),
                ("dwFlags", wintypes.DWORD), ("szDevice", wintypes.WCHAR * 32)]


def monitors():
    res = []
    proc = ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)

    def cb(h, _dc, _r, _d):
        mi = MONITORINFOEX(); mi.cbSize = ctypes.sizeof(mi)
        u32.GetMonitorInfoW(h, ctypes.byref(mi))
        dx, dy = wintypes.UINT(), wintypes.UINT()
        ctypes.windll.shcore.GetDpiForMonitor(h, 0, ctypes.byref(dx), ctypes.byref(dy))
        r = mi.rcMonitor
        wk = mi.rcWork
        res.append(dict(name=mi.szDevice, primary=bool(mi.dwFlags & 1), x=r.left, y=r.top,
                        w=r.right - r.left, h=r.bottom - r.top, scale=round(dx.value / 96, 2),
                        work=(wk.left, wk.top, wk.right, wk.bottom)))
        return 1
    u32.EnumDisplayMonitors(None, None, proc(cb), 0)
    return res


# ---------------------------------------------------------------- copie d'écran indépendante (banc)
gdi = ctypes.windll.gdi32


def screen_truth(x, y, w, h):
    """Copie GDI faite par le banc lui-même (processus distinct, DPI-aware v2) : ce qui est réellement à l'écran."""
    class BIH(ctypes.Structure):
        _fields_ = [("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG),
                    ("biPlanes", wintypes.WORD), ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
                    ("biSizeImage", wintypes.DWORD), ("a", wintypes.LONG), ("b", wintypes.LONG),
                    ("c", wintypes.DWORD), ("d", wintypes.DWORD)]
    gdi.CreateCompatibleBitmap.restype = ctypes.c_void_p
    gdi.CreateCompatibleDC.restype = ctypes.c_void_p
    u32.GetDC.restype = ctypes.c_void_p
    sdc = u32.GetDC(None); mdc = gdi.CreateCompatibleDC(ctypes.c_void_p(sdc))
    bmp = gdi.CreateCompatibleBitmap(ctypes.c_void_p(sdc), w, h)
    gdi.SelectObject(ctypes.c_void_p(mdc), ctypes.c_void_p(bmp))
    gdi.BitBlt(ctypes.c_void_p(mdc), 0, 0, w, h, ctypes.c_void_p(sdc), x, y, 0x00CC0020 | 0x40000000)
    bi = BIH(ctypes.sizeof(BIH), w, -h, 1, 32, 0, 0, 0, 0, 0, 0)
    buf = ctypes.create_string_buffer(w * h * 4)
    gdi.GetDIBits(ctypes.c_void_p(mdc), ctypes.c_void_p(bmp), 0, h, buf, ctypes.byref(bi), 0)
    gdi.DeleteObject(ctypes.c_void_p(bmp)); gdi.DeleteDC(ctypes.c_void_p(mdc)); u32.ReleaseDC(None, ctypes.c_void_p(sdc))
    return np.frombuffer(buf.raw, np.uint8).reshape(h, w, 4)[:, :, 2::-1].copy()


# ---------------------------------------------------------------- mire
def pattern(x0, y0, w, h):
    xs = np.arange(x0, x0 + w, dtype=np.int64)[None, :].repeat(h, 0)
    ys = np.arange(y0, y0 + h, dtype=np.int64)[:, None].repeat(w, 1)
    return np.stack([xs & 255, ys & 255, ((xs >> 8) & 15) | (((ys >> 8) & 15) << 4)], -1).astype(np.uint8)


def decode(px):
    """Coordonnées absolues modulo 4096 (la mire ne se répète pas avant 4096 px)."""
    r, g, b = (int(v) for v in px)
    return r | ((b & 15) << 8), g | ((b >> 4) << 8)


class Mires:
    """Une fenêtre Tk sans bordure par moniteur, chacune couvrant exactement son moniteur."""
    def __init__(self, mons):
        self.root = tk.Tk(); self.root.withdraw()
        self.wins, self.imgs = [], []
        for m in mons:
            w = tk.Toplevel(self.root); w.overrideredirect(True)
            ppm = HERE / f"_mire_{len(self.wins)}.ppm"
            Image.fromarray(pattern(m["x"], m["y"], m["w"], m["h"])).save(ppm)
            img = tk.PhotoImage(file=str(ppm)); self.imgs.append(img)
            tk.Label(w, image=img, bd=0, highlightthickness=0).place(x=0, y=0)
            w.geometry(f"{m['w']}x{m['h']}+{m['x']}+{m['y']}")  # « +-1920 » = x négatif depuis la gauche
            w.attributes("-topmost", True)
            self.wins.append(w)
        self.pump(0.8)
        for w, m in zip(self.wins, mons):  # verrou : rectangle physique réel de la mire
            hwnd = u32.GetParent(w.winfo_id()) or w.winfo_id()
            r = wintypes.RECT(); u32.GetWindowRect(hwnd, ctypes.byref(r))
            got = (r.left, r.top, r.right - r.left, r.bottom - r.top)
            assert got == (m["x"], m["y"], m["w"], m["h"]), f"mire mal placée sur {m['name']}: {got}"

    def pump(self, secs):
        end = time.time() + secs
        while time.time() < end:
            self.root.update(); time.sleep(0.01)

    def close(self):
        self.root.destroy()


# ---------------------------------------------------------------- souris (SendInput, coordonnées absolues bureau virtuel)
class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_void_p)]
class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("mi", MOUSEINPUT)]

assert ctypes.sizeof(INPUT) == (40 if ctypes.sizeof(ctypes.c_void_p) == 8 else 28)

MOVE, ABS, VDESK, DOWN, UP = 0x1, 0x8000, 0x4000, 0x2, 0x4


def send(x, y, flags):
    vx, vy = u32.GetSystemMetrics(76), u32.GetSystemMetrics(77)
    vw, vh = u32.GetSystemMetrics(78), u32.GetSystemMetrics(79)
    nx = round((x - vx) * 65535 / (vw - 1)); ny = round((y - vy) * 65535 / (vh - 1))
    i = INPUT(type=0, mi=MOUSEINPUT(nx, ny, 0, flags | MOVE | ABS | VDESK, 0, None))
    n = u32.SendInput(1, ctypes.byref(i), ctypes.sizeof(INPUT))
    assert n == 1, f"SendInput a échoué (erreur {ctypes.GetLastError()})"


def button(flag):
    """Clic au point courant du curseur, sans le déplacer (pas d'arrondi de normalisation)."""
    i = INPUT(type=0, mi=MOUSEINPUT(0, 0, 0, flag, 0, None))
    assert u32.SendInput(1, ctypes.byref(i), ctypes.sizeof(INPUT)) == 1


def cursor():
    p = wintypes.POINT(); u32.GetCursorPos(ctypes.byref(p)); return p.x, p.y


def place(x, y, pump):
    """Place le curseur au pixel physique exact (SetCursorPos, processus DPI-aware v2)."""
    for _ in range(10):
        u32.SetCursorPos(x, y); pump(0.04)
        if cursor() == (x, y):
            return True
    return False


def drag(x0, y0, x1, y1, pump):
    assert place(x0, y0, pump), f"curseur impossible à placer en {x0},{y0}: {cursor()}"
    button(DOWN); pump(0.08)
    steps = 12
    for k in range(1, steps + 1):
        u32.SetCursorPos(round(x0 + (x1 - x0) * k / steps), round(y0 + (y1 - y0) * k / steps)); pump(0.02)
    assert place(x1, y1, pump), f"curseur impossible à placer en {x1},{y1}: {cursor()}"
    button(UP); pump(0.1)



# ---------------------------------------------------------------- clavier (raccourci global)
class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_void_p), ("_pad", ctypes.c_byte * 8)]
class KINPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("ki", KEYBDINPUT)]

assert ctypes.sizeof(KINPUT) == ctypes.sizeof(INPUT)


def keys(*vks):
    seq = [(v, 0) for v in vks] + [(v, 2) for v in reversed(vks)]
    arr = (KINPUT * len(seq))(*[KINPUT(type=1, ki=KEYBDINPUT(v, 0, f, 0, None)) for v, f in seq])
    assert u32.SendInput(len(seq), arr, ctypes.sizeof(KINPUT)) == len(seq)


def hotkey():
    keys(0x11, 0x10, 0x53)  # Ctrl + Maj + S


def wait_file(p, pump, timeout):
    t = time.time()
    while not p.exists():
        pump(0.005)
        if time.time() - t > timeout:
            return None
    return time.time() - t


# ---------------------------------------------------------------- un cas
def run_case(mires, mons, mi, rel, tag):
    m = mons[mi]
    x0, y0 = m["x"] + rel[0], m["y"] + rel[1]
    x1, y1 = x0 + rel[2] - 1, y0 + rel[3] - 1
    expected = dict(x=x0, y=y0, w=rel[2], h=rel[3])
    for f in LIVE.glob("*"):
        f.unlink()
    # Le curseur est placé sur l'écran visé AVANT le raccourci (l'overlay actif suit le curseur).
    place(m["x"] + m["w"] // 2, m["y"] + m["h"] // 2, mires.pump)
    truth, stable_after = screen_truth(x0, y0, rel[2], rel[3]), None
    for k in range(40):
        mires.pump(0.25)
        nxt = screen_truth(x0, y0, rel[2], rel[3])
        if np.array_equal(nxt, truth):
            stable_after = round((k + 1) * 0.25, 2); break
        truth = nxt
    t_key = time.perf_counter()
    hotkey()
    if wait_file(LIVE / "ready.json", mires.pump, 15) is None:
        return dict(tag=tag, ok=False, error="sélection jamais prête")
    seen_ms = round((time.perf_counter() - t_key) * 1000)
    ready = json.loads((LIVE / "ready.json").read_text(encoding="utf-8"))
    mires.pump(0.15)
    drag(x0, y0, x1, y1, mires.pump)
    keys(0x0D)  # Explicit confirmation after the now-adjustable selection.
    if wait_file(LIVE / "capture.png", mires.pump, 15) is None or wait_file(LIVE / "result.json", mires.pump, 5) is None:
        return dict(tag=tag, ok=False, error="pas de capture", ready=ready)
    res = json.loads((LIVE / "result.json").read_text(encoding="utf-8"))
    mires.pump(0.3)
    truth_after = screen_truth(x0, y0, rel[2], rel[3])  # 2e référence, juste après la capture
    img = np.asarray(Image.open(LIVE / "capture.png").convert("RGB"))
    out = OUT / tag; out.mkdir(parents=True, exist_ok=True)
    for f in LIVE.glob("*"):
        (out / f.name).write_bytes(f.read_bytes())
    ref = pattern(x0, y0, rel[2], rel[3])
    same_shape = img.shape == ref.shape
    bad = bad_vs_mire = visible = origin = sys_ui_check = None
    if same_shape:
        mire_visible = ~(truth != ref).any(-1)
        visible = round(float(mire_visible.mean()) * 100, 2)
        bad_vs_mire = int(((img != ref).any(-1) & mire_visible).sum())
        bad = int(((img != truth).any(-1) & mire_visible).sum())
        ys, xs = np.nonzero(mire_visible)
        if len(ys):
            dx, dy = decode(img[ys[0], xs[0]])
            origin = (int(dx - xs[0]) % 4096, int(dy - ys[0]) % 4096)
        # Interface système par-dessus la mire (barre des tâches) : son contenu change d'un instant à l'autre
        # (horloge, survol). Règle de l'étape 0 : on exige l'alignement, pas l'égalité — le décalage 0
        # doit être le meilleur parmi tous les décalages de -3 à +3 px.
        sys_ui = ~mire_visible
        if sys_ui.any():
            y_a, y_b = np.nonzero(sys_ui.any(1))[0][[0, -1]]
            a = img[y_a:y_b + 1].astype(int)
            checks = []
            # Deux références (avant le raccourci, après la capture) : l'interface système peut changer
            # entre les deux ; on retient la plus proche de la capture.
            for ref_img in (truth, truth_after):
                b = ref_img[y_a:y_b + 1].astype(int)
                scores = {}
                for sy in range(-3, 4):
                    for sx in range(-3, 4):
                        A = a[max(0, sy):a.shape[0] + min(0, sy), max(0, sx):a.shape[1] + min(0, sx)]
                        B = b[max(0, -sy):b.shape[0] + min(0, -sy), max(0, -sx):b.shape[1] + min(0, -sx)]
                        scores[(sx, sy)] = float(np.abs(A - B).mean())
                best = min(scores, key=lambda k: scores[k])
                checks.append(dict(best_shift=list(best), err=round(scores[(0, 0)], 3),
                                   identical_pct=round(float((img == ref_img).all(-1)[sys_ui].mean()) * 100, 2)))
            pick = min(checks, key=lambda c: c["err"])
            sys_ui_check = dict(pixels=int(sys_ui.sum()), **pick, references=checks)
    rect_ok = res["rect"] == expected
    covers = all(o["covers_monitor"] for o in ready["overlays"])
    align_ok = sys_ui_check is None or sys_ui_check["best_shift"] == [0, 0]
    ok = bool(same_shape and bad == 0 and bad_vs_mire == 0 and rect_ok and covers and align_ok
              and origin == (x0 % 4096, y0 % 4096) and visible >= 90)
    return dict(tag=tag, ok=ok, monitor=m["name"], scale=m["scale"], expected=expected, got_rect=res["rect"],
                png_size=[img.shape[1], img.shape[0]], decoded_origin=origin, bad_pixels=bad, bad_pixels_vs_mire=bad_vs_mire,
                mire_visible_pct=visible, system_ui=sys_ui_check, overlays_cover=covers, timings=ready["timings"], seen_by_harness_ms=seen_ms,
                screen_stable_after_s=stable_after)


def cases_for(m):
    W, H = m["w"], m["h"]
    return [
        ("petit", (101, 77, 37, 23)),
        ("impair", (333, 211, 641, 397)),
        ("coin_haut_gauche", (0, 0, 257, 129)),
        ("coin_bas_droit", (W - 300, H - 200, 300, 200)),
        ("large", (5, 5, W - 10, H - 10)),
    ]


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "config"
    repeat = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    mons = monitors()
    print("Configuration :", json.dumps(mons))
    LIVE.mkdir(parents=True, exist_ok=True)
    subprocess.run(["taskkill", "/F", "/IM", EXE.name], capture_output=True)
    env = dict(os.environ, PROMPTSHOT_TEST_OUT=str(LIVE))
    app = subprocess.Popen([str(EXE)], env=env)
    time.sleep(4)  # démarrage : overlays préparés en arrière-plan
    mires = Mires(mons)
    results = []
    try:
        for rep in range(repeat):
            for mi, m in enumerate(mons):
                for name, rel in cases_for(m):
                    tag = f"{label}/{rep}_{mi}_{name}"
                    r = run_case(mires, mons, mi, rel, tag)
                    results.append(r)
                    t = r.get("timings", {})
                    print(("OK  " if r["ok"] else "ÉCHEC"), tag, {k: r.get(k) for k in ("got_rect", "bad_pixels", "error")},
                          "figé", t.get("ecran_fige_ms"), "ms · sélection prête", t.get("selection_prete_ms"), "ms")
    finally:
        mires.close()
        app.kill()
        subprocess.run(["taskkill", "/F", "/IM", EXE.name], capture_output=True)
        for p in HERE.glob("_mire_*.ppm"):
            p.unlink(missing_ok=True)
    fige = [r["timings"]["ecran_fige_ms"] for r in results if r.get("timings")]
    prete = [r["timings"]["selection_prete_ms"] for r in results if r.get("timings") and "selection_prete_ms" in r["timings"]]
    report = dict(label=label, date=time.strftime("%Y-%m-%d %H:%M"), monitors=mons, results=results,
                  passed=sum(r["ok"] for r in results), total=len(results),
                  ecran_fige_ms=dict(median=sorted(fige)[len(fige) // 2], max=max(fige)) if fige else None,
                  selection_prete_ms=dict(median=sorted(prete)[len(prete) // 2], max=max(prete)) if prete else None)
    (OUT / label).mkdir(parents=True, exist_ok=True)
    (OUT / label / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{report['passed']}/{report['total']} cas exacts · écran figé {report['ecran_fige_ms']} · sélection prête {report['selection_prete_ms']}")
    return 0 if report["passed"] == report["total"] else 1


if __name__ == "__main__":
    sys.exit(main())
