"""Banc de test étape 0 : la zone capturée est-elle exactement la zone choisie ?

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
EXE = HERE.parent / "src-tauri" / "target" / "release" / "promptshot-etape0.exe"
OUT = HERE / "out"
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


# ---------------------------------------------------------------- un cas
def run_case(mires, mons, mi, rel, tag):
    m = mons[mi]
    x0, y0 = m["x"] + rel[0], m["y"] + rel[1]
    x1, y1 = x0 + rel[2] - 1, y0 + rel[3] - 1  # sélection inclusive : dernier pixel inclus
    expected = dict(x=x0, y=y0, w=rel[2], h=rel[3])
    out = OUT / tag; out.mkdir(parents=True, exist_ok=True)
    for f in ("ready.json", "result.json", "capture.png", "events.log"):
        (out / f).unlink(missing_ok=True)
    p = mons[[q["primary"] for q in mons].index(True)]
    place(p["x"] + p["w"] // 2, p["y"] + p["h"] // 2, mires.pump)  # éloigne la souris des bords (barre masquée)
    # Attend que l'écran soit immobile (ex. barre des tâches masquée automatiquement encore en animation).
    truth, stable_after = screen_truth(x0, y0, rel[2], rel[3]), None
    for k in range(40):
        mires.pump(0.25)
        nxt = screen_truth(x0, y0, rel[2], rel[3])
        if np.array_equal(nxt, truth):
            stable_after = round((k + 1) * 0.25, 2); break
        truth = nxt
    t0 = time.time()
    proc = subprocess.Popen([str(EXE), "--capture", "--out", str(out)])
    while not (out / "ready.json").exists():
        mires.pump(0.05)
        if time.time() - t0 > 20:
            proc.kill(); return dict(tag=tag, ok=False, error="overlays jamais prêts")
    mires.pump(0.4)  # premier rendu de l'image figée
    drag(x0, y0, x1, y1, mires.pump)
    while proc.poll() is None and time.time() - t0 < 30:
        mires.pump(0.05)
    if proc.poll() is None:
        proc.kill()
        log = (out / "events.log").read_text(encoding="utf-8") if (out / "events.log").exists() else ""
        return dict(tag=tag, ok=False, error="pas de fin de capture", events=log)
    res = json.loads((out / "result.json").read_text(encoding="utf-8"))
    img = np.asarray(Image.open(out / "capture.png").convert("RGB"))
    ref = pattern(x0, y0, rel[2], rel[3])
    same_shape = img.shape == ref.shape
    # Deux références : la mire (prouve la position absolue) et une copie d'écran indépendante prise par le
    # banc juste avant le gel (fait foi là où une interface système, ex. barre des tâches, couvre la mire).
    bad = bad_vs_mire = visible = sys_ui_check = None
    origin = None
    if same_shape:
        mire_visible = ~(truth != ref).any(-1)
        visible = round(float(mire_visible.mean()) * 100, 2)
        bad_vs_mire = int(((img != ref).any(-1) & mire_visible).sum())
        bad = int(((img != truth).any(-1) & mire_visible).sum())
        ys, xs = np.nonzero(mire_visible)
        if len(ys):  # position absolue décodée depuis un pixel de mire visible
            dx, dy = decode(img[ys[0], xs[0]])
            origin = (int(dx - xs[0]) % 4096, int(dy - ys[0]) % 4096)
        # Interface système par-dessus la mire (barre des tâches) : son contenu change d'un instant à l'autre
        # (horloge, appli active), on n'exige donc pas l'égalité, seulement l'alignement : le décalage 0 doit
        # être le meilleur parmi tous les décalages de -3 à +3 px.
        sys_ui = ~mire_visible
        if sys_ui.any():
            y_a, y_b = np.nonzero(sys_ui.any(1))[0][[0, -1]]
            a, b = img[y_a:y_b + 1].astype(int), truth[y_a:y_b + 1].astype(int)
            scores = {}
            for sy in range(-3, 4):
                for sx in range(-3, 4):
                    A = a[max(0, sy):a.shape[0] + min(0, sy), max(0, sx):a.shape[1] + min(0, sx)]
                    B = b[max(0, -sy):b.shape[0] + min(0, -sy), max(0, -sx):b.shape[1] + min(0, -sx)]
                    scores[(sx, sy)] = float(np.abs(A - B).mean())
            best = min(scores, key=scores.get)
            sys_ui_check = dict(pixels=int(sys_ui.sum()), best_shift=list(best),
                                err_shift0=round(scores[(0, 0)], 3), err_next_best=round(sorted(scores.values())[1], 3),
                                identical_pct=round(float((img == truth).all(-1)[sys_ui].mean()) * 100, 2))
    rect_ok = res["rect"] == expected
    align_ok = sys_ui_check is None or sys_ui_check["best_shift"] == [0, 0]
    ok = same_shape and bad == 0 and bad_vs_mire == 0 and rect_ok and origin == (x0 % 4096, y0 % 4096) and visible >= 90 and align_ok
    return dict(tag=tag, ok=ok, monitor=m["name"], scale=m["scale"], expected=expected, got_rect=res["rect"],
                png_size=[img.shape[1], img.shape[0]], decoded_origin=origin, bad_pixels=bad,
                bad_pixels_vs_mire=bad_vs_mire, mire_visible_pct=visible, system_ui=sys_ui_check, screen_stable_after_s=stable_after,
                overlays=res["overlays"], freeze_ms=res["freeze_ms"], dpi_awareness=res["dpi_awareness"])


def H_OUT_LOG(tag):
    p = OUT / tag / "events.log"
    return p.read_text(encoding="utf-8") if p.exists() else ""


def cases_for(m):
    """Rectangles relatifs au moniteur : petit, impair, au bord haut-gauche, au bord bas-droit, quasi plein écran."""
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
    mons = monitors()
    print("Configuration :", json.dumps(mons))
    mires = Mires(mons)
    results = []
    try:
        for mi, m in enumerate(mons):
            for name, rel in cases_for(m):
                tag = f"{label}/{mi}_{name}"
                r = run_case(mires, mons, mi, rel, tag)
                results.append(r)
                if not r["ok"] and (out_log := H_OUT_LOG(tag)): r["events"] = out_log
                print(("OK  " if r["ok"] else "ÉCHEC"), tag, {k: r.get(k) for k in ("expected", "got_rect", "png_size", "decoded_origin", "bad_pixels", "mire_visible_pct", "system_ui", "error")})
    finally:
        mires.close()
        for p in HERE.glob("_mire_*.ppm"):
            p.unlink(missing_ok=True)
    report = dict(label=label, date=time.strftime("%Y-%m-%d %H:%M"), monitors=mons, results=results,
                  passed=sum(r["ok"] for r in results), total=len(results))
    (OUT / label).mkdir(parents=True, exist_ok=True)
    (OUT / label / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{report['passed']}/{report['total']} cas exacts")
    return 0 if report["passed"] == report["total"] else 1


if __name__ == "__main__":
    sys.exit(main())
