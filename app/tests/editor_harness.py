"""Banc de l'étape 6 : éditeur natif, source physique ou synthétique 3840×2160.

  - ouverture « Annoter » -> fenêtre montrée avec l'image dessinée : < 500 ms (5 mesures) ;
  - tracer un rectangle (outil R) -> une annotation aux bonnes coordonnées image ;
  - clic dessus -> sélection ; glisser -> déplacée du bon décalage, fluidité mesurée (p95 des images < 33 ms) ;
  - Ctrl+Z -> revient ; Ctrl+Y -> rejoue ; Suppr -> supprimée ; Ctrl+Z -> revenue.

  python editor_harness.py <label> [--fixture4k]
  --fixture4k teste le chemin normal d'ouverture avec une image générée, sans
  prétendre tester la capture d'un écran physique 4K ni reconfigurer les écrans.
"""
import json, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import capture_harness as H
import quick_harness as Q

u32 = Q.u32
results = []
record = lambda name, ok, **kw: (results.append(dict(test=name, ok=bool(ok), **kw)),
                                 print(("OK   " if ok else "ÉCHEC"), name, json.dumps(kw, ensure_ascii=False)[:260]))


def ed(pump, want=None, timeout=5):
    t = time.time(); e = None
    while time.time() - t < timeout:
        try:
            e = json.loads((H.LIVE / "editor.json").read_text(encoding="utf-8"))
            if want is None or want(e):
                return e
        except (FileNotFoundError, json.JSONDecodeError, PermissionError):
            pass
        pump(0.05)
    return e


def to_screen(e, x, y):
    """Point image -> pixel physique absolu."""
    p, k = e["page"], e["scale"]
    return (round(e["client"][0] + (p["stage"][0] + p["origin"][0] + x * p["zoom"]) * k),
            round(e["client"][1] + (p["stage"][1] + p["origin"][1] + y * p["zoom"]) * k))


def keys_ctrl(vk, pump):
    H.keys(0x11, vk); pump(0.4)


def close_editors(pump):
    def match(t, c):
        return t == "PromptShot — éditeur"
    deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        h = Q.find_window(match, timeout=0.5)
        if not h:
            return
        u32.PostMessageW(h, 0x0010, 0, 0); pump(0.6)
        dialog=Q.find_window(lambda t,c:t=='Modifications non enregistrées' and c=='#32770',timeout=1)
        if dialog:
            # These harnesses own only synthetic test documents. IDNO is locale-independent.
            u32.GetDlgItem.restype=H.wintypes.HWND
            button=u32.GetDlgItem(dialog,7)
            assert button, 'bouton Non du dialogue absent'
            u32.SendMessageW(button,0x00F5,0,0);pump(.5)  # BM_CLICK, including TaskDialog
    raise AssertionError('fermeture des éditeurs de test expirée')


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "editor"
    fixture4k='--fixture4k' in sys.argv[2:]
    mons = H.monitors()
    big = max(mons, key=lambda m: m["w"] * m["h"])
    expected={'w':3840,'h':2160} if fixture4k else big
    H.LIVE.mkdir(parents=True, exist_ok=True)
    Q.settings()
    app = Q.start_app()
    mires = H.Mires(mons)
    pump = mires.pump
    try:
        # ---------------------------------------------------- ouverture (5 fois)
        record("précondition du banc : source >= 3840 × 2160",expected['w']>=3840 and expected['h']>=2160,taille=[expected['w'],expected['h']],moniteurs=mons,source='synthetic_fixture' if fixture4k else 'physical_capture')
        times = []
        for k in range(5):
            H.place(big["x"] + big["w"] // 2, big["y"] + big["h"] // 2, pump); pump(0.3)
            if fixture4k:
                (H.LIVE/'fixture.json').unlink(missing_ok=True)
                subprocess.Popen([str(H.EXE),'--test-image-4k'])
                fixture=H.wait_file(H.LIVE/'fixture.json',pump,15)
                assert fixture is not None, 'injection de fixture synthétique non disponible'
                fixture=json.loads((H.LIVE/'fixture.json').read_text(encoding='utf-8'))
                assert fixture.get('source')=='synthetic_coordinate_grid' and fixture.get('w')==3840 and fixture.get('h')==2160
                pump(.6)
            else:
                Q.shot("screen", pump)
            for f in ("editor_open.json", "editor.json"):
                (H.LIVE / f).unlink(missing_ok=True)
            subprocess.Popen([str(H.EXE), "--annotate"])
            if H.wait_file(H.LIVE / "editor_open.json", pump, 10) is None:
                times.append(None); continue
            pump(0.2)
            o = json.loads((H.LIVE / "editor_open.json").read_text(encoding="utf-8"))
            diagnostic=H.OUT/label;diagnostic.mkdir(parents=True,exist_ok=True)
            (diagnostic/f'opening_{k}.json').write_text(json.dumps(o,indent=2),encoding='utf-8')
            marks=o.get('page_marks_ms',{})
            spans=[o.get(key,-1) for key in ('page_ready_ms','placed_ms','topmost_cleared_ms','foreground_ms')]
            valid_native=all(x>=0 for x in spans) and spans==sorted(spans) and spans[-1]<=o['open_ms']+.1 and o.get('request_ms',-1)>=o['open_ms']-.1
            valid_page=all(marks.get(b,-1)>=marks.get(a,0) for a,b in [('image_request','image'),('info_request','info_received'),('source_canvas_begin','source_canvas_done'),('ready_effect','raf_1'),('raf_1','painted')])
            valid_dimensions=marks.get('decoded_width')==expected['w'] and marks.get('decoded_height')==expected['h']
            record(f'traces segmentées cohérentes, ouverture {k+1}',valid_native and valid_page and valid_dimensions)
            protocol=H.LIVE/f"image_{o.get('capture_id')}.json"
            if protocol.exists():(diagnostic/f'protocol_{k}.json').write_bytes(protocol.read_bytes())
            times.append(o["request_ms"])
            if k < 4:
                close_editors(pump)
        ok = all(t is not None and t < 500 for t in times)
        record("ouverture de l'éditeur sur source 4K < 500 ms (snapshot inclus)", ok, ms=times)

        e = ed(pump, lambda e: e["page"]["w"] == expected["w"])
        record("image entière, dimensions d'origine", e and e["page"]["w"] == expected["w"] and e["page"]["h"] == expected["h"],
               taille=[e["page"]["w"], e["page"]["h"]] if e else None, zoom=e["page"]["zoom"] if e else None)
        for w in mires.wins:  # les mires (toujours au-dessus) masqueraient l'éditeur
            w.withdraw()
        pump(0.6)

        # ---------------------------------------------------- tracer un rectangle
        x0, y0, x1, y1 = 600, 400, 1800, 1100
        H.drag(*to_screen(e, x0, y0), *to_screen(e, x1, y1), pump)
        H.button(H.UP); pump(0.5)
        e = ed(pump, lambda e: len(e["page"]["annotations"]) == 1)
        a = e["page"]["annotations"][0] if e["page"]["annotations"] else None
        tol = 2 / e["page"]["zoom"]  # un pixel physique d'écran = 1/zoom pixel image (arrondis)
        ok = a and a["type"] == "rect" and all(abs(v - w) <= tol for v, w in zip((a["x"], a["y"], a["w"], a["h"]), (x0, y0, x1 - x0, y1 - y0)))
        record("tracer un rectangle -> annotation aux coordonnées image", ok,
               annotation={k: a[k] for k in ("x", "y", "w", "h")} if a else None, tolerance=round(tol, 2))
        record("le nouveau rectangle est sélectionné", a and e["page"]["selected"] == a["id"])

        # ---------------------------------------------------- désélection puis sélection par clic sur le bord
        Q.click(to_screen(e, 200, 200), pump)
        e = ed(pump, lambda e: e["page"]["selected"] is None)
        record("clic à côté -> désélection", e["page"]["selected"] is None)
        Q.click(to_screen(e, a["x"], a["y"] + a["h"] / 2), pump)
        e = ed(pump, lambda e: e["page"]["selected"] == a["id"])
        record("clic sur le bord -> sélection", e["page"]["selected"] == a["id"])

        # ---------------------------------------------------- déplacement + fluidité
        dx, dy = 500, 300
        # Saisie sur le bord haut, au quart : hors des poignées de redimensionnement (coins et milieux).
        sx, sy = to_screen(e, a["x"] + a["w"] / 4, a["y"])
        tx, ty = to_screen(e, a["x"] + a["w"] / 4 + dx, a["y"] + dy)
        H.place(sx, sy, pump); H.button(H.DOWN); pump(0.1)
        # ~1 s de glisser, une position toutes les 8 ms (attente active : sleep() a une granularité de 15,6 ms).
        n = 120; t0 = time.perf_counter(); gaps = []
        for k in range(1, n + 1):
            H.send(round(sx + (tx - sx) * k / n), round(sy + (ty - sy) * k / n), 0)
            gaps.append(time.perf_counter())
            while time.perf_counter() - t0 < k * 0.008:
                pass
        g = sorted(b - a for a, b in zip(gaps, gaps[1:]))
        print("   souris : intervalle médian", round(g[len(g) // 2] * 1000, 1), "ms")
        H.button(H.UP); pump(0.5)
        e = ed(pump, lambda e: e["page"]["annotations"][0]["transform"][4] != 0)
        m = e["page"]["annotations"][0]["transform"]
        ok = abs(m[4] - dx) <= tol and abs(m[5] - dy) <= tol
        record("glisser -> déplacé du bon décalage", ok, decalage=[round(m[4], 1), round(m[5], 1)], attendu=[dx, dy])
        fr = e["page"]["frames"]
        record("déplacement fluide sur image 4K (p95 entre images < 33 ms)", fr and fr["p95"] < 33.4,
               images=fr)

        # ---------------------------------------------------- annuler / rétablir / supprimer
        keys_ctrl(0x5A, pump)  # Ctrl+Z
        e = ed(pump, lambda e: e["page"]["annotations"] and e["page"]["annotations"][0]["transform"][4] == 0)
        record("Ctrl+Z annule le déplacement", e["page"]["annotations"][0]["transform"][4] == 0)
        keys_ctrl(0x59, pump)  # Ctrl+Y
        e = ed(pump, lambda e: e["page"]["annotations"] and e["page"]["annotations"][0]["transform"][4] != 0)
        record("Ctrl+Y rétablit le déplacement", e["page"]["annotations"][0]["transform"][4] != 0)
        Q.click(to_screen(e, a["x"] + dx, a["y"] + a["h"] / 2 + dy), pump)
        H.keys(0x2E); pump(0.4)  # Suppr
        e = ed(pump, lambda e: not e["page"]["annotations"])
        record("Suppr supprime l'annotation sélectionnée", not e["page"]["annotations"])
        keys_ctrl(0x5A, pump)
        e = ed(pump, lambda e: len(e["page"]["annotations"]) == 1)
        record("Ctrl+Z restaure l'annotation supprimée", len(e["page"]["annotations"]) == 1)
        for _ in range(3):
            keys_ctrl(0x5A, pump)
        e = ed(pump, lambda e: not e["page"]["canUndo"])
        record("tout annuler -> document vide, plus rien à annuler", not e["page"]["annotations"] and not e["page"]["canUndo"])
        close_editors(pump)
    finally:
        mires.close(); app.kill()
        subprocess.run(["taskkill", "/F", "/IM", H.EXE.name], capture_output=True)
    passed = sum(r["ok"] for r in results)
    out = H.OUT / label; out.mkdir(parents=True, exist_ok=True)
    (out / "report.json").write_text(json.dumps(dict(label=label, results=results), indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{passed}/{len(results)} tests réussis")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
