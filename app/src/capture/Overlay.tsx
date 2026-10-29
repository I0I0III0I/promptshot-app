import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Button, FloatingBar, Divider, Icon, Kbd } from '../ds/components';
import { captureApi, type Monitor } from './api';
import { move, nudge, rectFrom, resize, toPhys, type Handle, type Pt, type Rect } from './geometry';
import { Loupe, Crosshair } from './Loupe';

/**
 * Overlay de sélection d'UN écran (écran « Sélection de zone » du prototype).
 * La fenêtre est transparente : l'image figée est affichée dessous par une fenêtre native.
 * L'overlay ne dessine que l'assombrissement, le cadre, les poignées, la taille et la barre d'aide.
 */
type Drag =
  | { kind: 'new'; a: Pt }
  | { kind: 'move'; from: Pt; start: Rect }
  | { kind: 'handle'; h: Handle };

const HANDLES: Array<[Handle, number, number]> = [
  ['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['w', 0, 0.5], ['e', 1, 0.5], ['sw', 0, 1], ['s', 0.5, 1], ['se', 1, 1],
];
const CURSOR: Record<Handle, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

export function Overlay({ index }: { index: number }) {
  const [mon, setMon] = useState<Monitor | null>(null);
  const [active, setActive] = useState(false);
  const [sel, setSel] = useState<Rect | null>(null);
  const drag = useRef<Drag | null>(null);
  const shift = useRef(false);
  const space = useRef<{ from: Pt; start: Rect } | null>(null);
  const last = useRef<Pt>([0, 0]);
  const [hover, setHover] = useState<{ p: Pt; css: [number, number] } | null>(null);
  const [overHud, setOverHud] = useState(false);
  const dpr = window.devicePixelRatio;

  useEffect(() => { captureApi.monitor(index).then(setMon); }, [index]);

  // Nouvelle session de capture : on repart d'une sélection vide.
  useEffect(() => {
    const un = listen('capture-start', () => {
      setSel(null); drag.current = null; space.current = null; setHover(null); setActive(true);
      captureApi.monitor(index).then(setMon);
      requestAnimationFrame(() => requestAnimationFrame(() =>
        captureApi.painted(index, window.devicePixelRatio, window.innerWidth, window.innerHeight)));
    });
    return () => { un.then((f) => f()); };
  }, [index]);

  const W = mon?.w ?? 0, H = mon?.h ?? 0;
  const phys = (e: { clientX: number; clientY: number }): Pt => toPhys(e.clientX, e.clientY, dpr, W, H);

  const confirm = (r: Rect | null) => {
    if (!mon || !r) return;
    setActive(false);
    captureApi.finish(index, { ...r, x: r.x + mon.x, y: r.y + mon.y });
  };
  const cancel = () => { setActive(false); captureApi.cancel(); };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shift.current = true;
      if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
      if (e.key === 'Enter') { e.preventDefault(); confirm(sel); return; }
      if (e.key === ' ' && drag.current?.kind === 'new' && sel && !space.current) {
        e.preventDefault(); space.current = { from: last.current, start: sel }; return;
      }
      if (sel && !drag.current) {
        const n = nudge(sel, e.key, e.shiftKey, e.altKey, W, H);
        if (n) { e.preventDefault(); setSel(n); }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shift.current = false;
      if (e.key === ' ' && space.current && drag.current?.kind === 'new' && sel) {
        // Reprise du tracé depuis le coin opposé déplacé.
        drag.current = { kind: 'new', a: [sel.x === last.current[0] ? sel.x + sel.w - 1 : sel.x, sel.y === last.current[1] ? sel.y + sel.h - 1 : sel.y] };
        space.current = null;
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  });

  if (!mon || !active) return null;

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = phys(e); last.current = p;
    const target = (e.target as HTMLElement).dataset;
    if (target.handle && sel) drag.current = { kind: 'handle', h: target.handle as Handle };
    else if (target.inside && sel) drag.current = { kind: 'move', from: p, start: sel };
    else { drag.current = { kind: 'new', a: p }; setSel(rectFrom(p, p)); }
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const p = phys(e);
    setHover({ p, css: [e.clientX, e.clientY] });
    const d = drag.current; if (!d) return;
    last.current = p;
    if (space.current) {
      setSel(move(space.current.start, p[0] - space.current.from[0], p[1] - space.current.from[1], W, H));
    } else if (d.kind === 'new') setSel(rectFrom(d.a, p, e.shiftKey));
    else if (d.kind === 'move') setSel(move(d.start, p[0] - d.from[0], p[1] - d.from[1], W, H));
    else if (sel) setSel(resize(sel, d.h, p));
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d) return;
    drag.current = null; space.current = null;
    // Comme sur le prototype et CleanShot : un tracé neuf capture dès le relâchement.
    // Après déplacement ou poignée, on attend Entrée ou « Capturer ».
    if (d.kind === 'new') confirm(rectFrom(d.a, phys(e), e.shiftKey));
  };

  const css = (v: number) => v / dpr;
  return (
    <div
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => setHover(null)}
      style={{ position: 'fixed', inset: 0, cursor: 'crosshair', userSelect: 'none', overflow: 'hidden' }}
    >
      {sel ? (
        <>
          <div data-inside="1" style={{
            position: 'absolute', left: css(sel.x), top: css(sel.y), width: css(sel.w), height: css(sel.h),
            boxShadow: '0 0 0 100vmax var(--scrim)', outline: '1px solid var(--ps-white)', cursor: 'move',
          }} />
          {!drag.current && HANDLES.map(([h, fx, fy]) => (
            <span key={h} className="ann-handle" data-handle={h} style={{
              left: css(sel.x + fx * sel.w), top: css(sel.y + fy * sel.h), cursor: CURSOR[h],
            }} />
          ))}
          <span style={{
            position: 'absolute', left: css(sel.x), top: `calc(${css(sel.y + sel.h)}px + var(--ps-s-3))`,
            display: 'flex', gap: 'var(--ps-s-1)', pointerEvents: 'none',
          }}>
            <span className="ps-badge t-mono" style={{ background: 'var(--pri-bg)', color: 'var(--pri-tx)' }}>
              {Math.round(sel.w / dpr)} × {Math.round(sel.h / dpr)}
            </span>
            {dpr !== 1 && (
              <span className="ps-badge t-mono">@{Math.round(dpr * 100)} % · {sel.w} × {sel.h} px</span>
            )}
          </span>
        </>
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: 'var(--scrim)' }} />
      )}
      {hover && !overHud && (
        <>
          <Crosshair p={hover.p} dpr={dpr} />
          <Loupe index={index} p={hover.p} cursorCss={hover.css} />
        </>
      )}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onPointerEnter={() => setOverHud(true)} onPointerLeave={() => setOverHud(false)}
        style={{ position: 'absolute', left: '50%', top: 'var(--ps-s-5)', transform: 'translateX(-50%)', cursor: 'default' }}
      >
        <FloatingBar ariaLabel="Sélection de zone" style={{ gap: 'var(--ps-s-3)', padding: '0 var(--ps-s-2) 0 var(--ps-s-3)' }}>
          <span className="t-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-2)', color: 'var(--sel)', fontWeight: 500 }}>
            <Icon name="freeze" size={14} />Écran figé
          </span>
          <Divider />
          <span className="t-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-2)', fontWeight: 500 }}>
            <Icon name="area" size={14} />Zone
          </span>
          <Divider />
          <span className="t-sm t-2" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-2)' }}><Kbd keys="Maj" />carré</span>
          <span className="t-sm t-2" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-2)' }}><Kbd keys="Espace" />déplacer</span>
          <Button variant="ghost" size="sm" onClick={cancel}>Annuler</Button>
          <Button variant="primary" size="sm" disabled={!sel} onClick={() => confirm(sel)}>Capturer</Button>
        </FloatingBar>
      </div>
    </div>
  );
}
