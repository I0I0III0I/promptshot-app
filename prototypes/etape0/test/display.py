r"""Réglages d'affichage pour le banc de l'étape 0 (échelle, position, écran actif).

  python display.py status
  python display.py scale <\\.\DISPLAYn> <pct>      # 100, 125, 150...
  python display.py pos <\\.\DISPLAYn> <x> <y>      # position physique d'un écran secondaire
  python display.py only-external | extend          # 1 écran (externe seul) / 2 écrans

L'échelle passe par DisplayConfigSetDeviceInfo (type -4, non documenté mais utilisé par les outils
d'administration courants) : c'est ce que fait Paramètres > Affichage > Échelle.
"""
import ctypes, json, sys
from ctypes import wintypes

ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
u32 = ctypes.windll.user32
SCALES = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500]


class HDR(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("size", ctypes.c_uint32), ("lo", wintypes.DWORD),
                ("hi", wintypes.LONG), ("id", ctypes.c_uint32)]
class SRCNAME(ctypes.Structure):
    _fields_ = [("h", HDR), ("name", wintypes.WCHAR * 32)]
class DPIGET(ctypes.Structure):
    _fields_ = [("h", HDR), ("min", ctypes.c_int), ("cur", ctypes.c_int), ("max", ctypes.c_int)]
class DPISET(ctypes.Structure):
    _fields_ = [("h", HDR), ("rel", ctypes.c_int)]


def sources():
    np_, nm = ctypes.c_uint32(), ctypes.c_uint32()
    assert u32.GetDisplayConfigBufferSizes(2, ctypes.byref(np_), ctypes.byref(nm)) == 0
    paths = (ctypes.c_byte * (72 * np_.value))(); modes = (ctypes.c_byte * (64 * nm.value))()
    assert u32.QueryDisplayConfig(2, ctypes.byref(np_), paths, ctypes.byref(nm), modes, None) == 0
    out = {}
    for i in range(np_.value):
        lo, hi, sid = ctypes.c_uint32.from_buffer(paths, i * 72).value, ctypes.c_int32.from_buffer(paths, i * 72 + 4).value, ctypes.c_uint32.from_buffer(paths, i * 72 + 8).value
        n = SRCNAME(HDR(1, ctypes.sizeof(SRCNAME), lo, hi, sid))
        assert u32.DisplayConfigGetDeviceInfo(ctypes.byref(n)) == 0
        out[n.name] = (lo, hi, sid)
    return out


def src(name):
    """Accepte « DISPLAY1 » ou « \\\\.\\DISPLAY1 »."""
    for k, v in sources().items():
        if k.upper().endswith(name.upper().lstrip("\\.")):
            return k, v
    raise KeyError(f"écran inconnu : {name} (connus : {list(sources())})")


def get_scale(name):
    lo, hi, sid = src(name)[1]
    g = DPIGET(HDR(-3, ctypes.sizeof(DPIGET), lo, hi, sid))
    assert u32.DisplayConfigGetDeviceInfo(ctypes.byref(g)) == 0
    rec = abs(g.min)
    return SCALES[rec + g.cur], SCALES[rec], (SCALES[rec + g.min], SCALES[min(len(SCALES) - 1, rec + g.max)])


def set_scale(name, pct):
    lo, hi, sid = src(name)[1]
    g = DPIGET(HDR(-3, ctypes.sizeof(DPIGET), lo, hi, sid)); u32.DisplayConfigGetDeviceInfo(ctypes.byref(g))
    rel = SCALES.index(pct) - abs(g.min)
    assert g.min <= rel <= g.max, f"{pct} % hors plage pour {name}"
    s = DPISET(HDR(-4, ctypes.sizeof(DPISET), lo, hi, sid), rel)
    assert u32.DisplayConfigSetDeviceInfo(ctypes.byref(s)) == 0
    assert get_scale(name)[0] == pct


class DEVMODE(ctypes.Structure):
    _fields_ = [("dmDeviceName", wintypes.WCHAR * 32), ("dmSpecVersion", wintypes.WORD), ("dmDriverVersion", wintypes.WORD),
                ("dmSize", wintypes.WORD), ("dmDriverExtra", wintypes.WORD), ("dmFields", wintypes.DWORD),
                ("x", wintypes.LONG), ("y", wintypes.LONG), ("dmDisplayOrientation", wintypes.DWORD), ("dmDisplayFixedOutput", wintypes.DWORD),
                ("dmColor", ctypes.c_short), ("dmDuplex", ctypes.c_short), ("dmYResolution", ctypes.c_short), ("dmTTOption", ctypes.c_short),
                ("dmCollate", ctypes.c_short), ("dmFormName", wintypes.WCHAR * 32), ("dmLogPixels", wintypes.WORD),
                ("dmBitsPerPel", wintypes.DWORD), ("dmPelsWidth", wintypes.DWORD), ("dmPelsHeight", wintypes.DWORD),
                ("dmDisplayFlags", wintypes.DWORD), ("dmDisplayFrequency", wintypes.DWORD), ("r", wintypes.DWORD * 8)]


def set_pos(name, x, y):
    name = src(name)[0]
    dm = DEVMODE(); dm.dmSize = ctypes.sizeof(DEVMODE)
    assert u32.EnumDisplaySettingsW(name, -1, ctypes.byref(dm))
    dm.x, dm.y, dm.dmFields = x, y, 0x20
    r = u32.ChangeDisplaySettingsExW(name, ctypes.byref(dm), None, 0x1 | 0x10000000, None)
    assert r == 0, f"ChangeDisplaySettingsEx {r}"
    assert u32.ChangeDisplaySettingsExW(None, None, None, 0, None) == 0


def topology(flag):
    r = u32.SetDisplayConfig(0, None, 0, None, 0x80 | flag)  # SDC_APPLY | TOPOLOGY_*
    assert r == 0, f"SetDisplayConfig {r}"


def status():
    sys.path.insert(0, __file__.rsplit("\\", 1)[0])
    from harness import monitors
    res = []
    for m in monitors():
        cur, rec, rng = get_scale(m["name"])
        res.append(dict(m, scale_pct=cur, recommended=rec, range=rng))
    return res


if __name__ == "__main__":
    c = sys.argv[1]
    if c == "scale": set_scale(sys.argv[2], int(sys.argv[3]))
    elif c == "pos": set_pos(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]))
    elif c == "only-external": topology(0x8)
    elif c == "extend": topology(0x4)
    print(json.dumps(status(), indent=1))
