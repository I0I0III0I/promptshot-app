import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Badge } from './ds/components';
import { api, type MonitorInfo, type Rect } from './api';

/**
 * Overlay plein écran d'UN moniteur : affiche l'image figée de ce moniteur à 1:1
 * (pixels physiques) et convertit la sélection CSS -> pixels physiques absolus.
 */
export function Overlay({ index }: { index: number }) {
  const [mon, setMon] = useState<MonitorInfo | null>(null);
  const [sel, setSel] = useState<{ a: [number, number]; b: [number, number] } | null>(null);
  const drag = useRef<{ a: [number, number]; raw: number[] } | null>(null);
  const dpr = window.devicePixelRatio;

  useEffect(() => { api.overlayInfo(index).then(setMon); }, [index]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') api.cancel(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (!mon) return null;

  // CSS (DIP, fractionnaire) -> pixel physique local au moniteur.
  const toPhys = (e: PointerEvent): [number, number] => [
    Math.min(mon.w - 1, Math.max(0, Math.floor(e.clientX * dpr + 1e-3))),
    Math.min(mon.h - 1, Math.max(0, Math.floor(e.clientY * dpr + 1e-3))),
  ];
  // Sélection inclusive : le pixel sous l'appui ET le pixel sous le relâchement font partie de la zone,
  // ce qui permet d'aller jusqu'au dernier pixel de l'écran.
  const rectOf = (a: [number, number], b: [number, number]): Rect => ({
    x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]) + 1, h: Math.abs(a[1] - b[1]) + 1,
  });

  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const a = toPhys(e);
    api.log(`down overlay=${index} client=(${e.clientX},${e.clientY}) phys=(${a[0] + mon.x},${a[1] + mon.y})`);
    drag.current = { a, raw: [e.clientX, e.clientY] };
    setSel({ a, b: a });
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setSel({ a: drag.current.a, b: toPhys(e) });
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const b = toPhys(e);
    api.log(`up overlay=${index} client=(${e.clientX},${e.clientY}) phys=(${b[0] + mon.x},${b[1] + mon.y})`);
    const local = rectOf(drag.current.a, b);
    const raw = { down: drag.current.raw, up: [e.clientX, e.clientY], dpr };
    drag.current = null;
    api.finish(index, { ...local, x: local.x + mon.x, y: local.y + mon.y }, raw);
  };

  const r = sel ? rectOf(sel.a, sel.b) : null;
  return (
    <div
      onPointerDown={down} onPointerMove={move} onPointerUp={up}
      style={{ position: 'fixed', inset: 0, overflow: 'hidden', cursor: 'crosshair', userSelect: 'none' }}
    >
      <img
        src={`http://frozen.localhost/${index}`} alt="" draggable={false}
        onLoad={() => api.overlayReady(index, dpr, window.innerWidth, window.innerHeight)}
        style={{ position: 'absolute', left: 0, top: 0, width: mon.w / dpr, height: mon.h / dpr, imageRendering: 'pixelated' }}
      />
      {r && (
        <>
          <div className="sel-frame" style={{
            left: r.x / dpr, top: r.y / dpr, width: r.w / dpr, height: r.h / dpr,
            outlineOffset: 0, boxShadow: '0 0 0 100vmax var(--scrim)',
          }} />
          <div style={{ position: 'absolute', left: r.x / dpr, top: (r.y + r.h) / dpr + 8 }}>
            <Badge><span className="t-mono">{r.w} × {r.h}</span></Badge>
          </div>
        </>
      )}
    </div>
  );
}
