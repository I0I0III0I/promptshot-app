import {
  useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState,
  type CSSProperties, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode,
} from 'react';
import {
  PARAMS, createBar, fracture, geometry, release, scrollFromCursor, shed, step, thumbPos, type BarState, type Geo,
} from '../lib/liquidPhysics';

export interface GooeyScrollProps {
  children: ReactNode;
  orientation?: 'vertical' | 'horizontal';
  /** Nom accessible de la barre. */
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
  /** Style du conteneur défilant (padding, gap…). */
  viewportStyle?: CSSProperties;
  /** Masque la barre quand le contenu tient sans défiler (défaut : true). */
  hideWhenFits?: boolean;
}

function usePrefersReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return r;
}

/**
 * Conteneur défilant avec scrollbar « fluide aimanté ».
 * Le défilement reste natif (molette, trackpad, clavier, lecteurs d'écran) ;
 * seule la barre est dessinée. La physique tourne en requestAnimationFrame
 * uniquement pendant une interaction, puis s'arrête.
 */
export function GooeyScroll({ children, orientation = 'vertical', ariaLabel = 'Défilement', className, style, viewportStyle, hideWhenFits = true }: GooeyScrollProps) {
  const V = orientation === 'vertical';
  const T = PARAMS.thickness;
  const reduced = usePrefersReducedMotion();
  const filterId = 'ps-goo-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const vpId = 'ps-vp-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const vp = useRef<HTMLDivElement>(null);
  const st = useRef<BarState>(createBar());
  const geo = useRef<Geo>({ L: 0, len: 0, max: 0 });
  const scrollRef = useRef(0);
  const raf = useRef<number | null>(null);
  const last = useRef(0);
  const drag = useRef<{ rect: DOMRect; scale: number } | null>(null);
  const [, redraw] = useReducer((x: number) => (x + 1) % 1e9, 0);
  /* La barre n'apparaît qu'au survol ou pendant un défilement, puis s'efface. */
  const [active, setActive] = useState(false);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wake = () => {
    setActive(true);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setActive(false), 900);
  };
  useEffect(() => () => { if (idle.current) clearTimeout(idle.current); }, []);

  const measure = useCallback(() => {
    const el = vp.current;
    if (!el) return;
    const L = V ? el.clientHeight : el.clientWidth;
    const content = V ? el.scrollHeight : el.scrollWidth;
    geo.current = geometry(L, L, content);
    scrollRef.current = V ? el.scrollTop : el.scrollLeft;
    redraw();
  }, [V]);

  useLayoutEffect(() => {
    measure();
    const el = vp.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [measure]);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  const tick = useCallback((t: number) => {
    const dt = last.current ? (t - last.current) / 1000 : 0.016;
    last.current = t;
    const alive = step(st.current, geo.current, thumbPos(geo.current, scrollRef.current), dt);
    redraw();
    raf.current = alive ? requestAnimationFrame(tick) : null;
  }, []);
  const loop = useCallback(() => {
    if (raf.current == null) { last.current = 0; raf.current = requestAnimationFrame(tick); }
  }, [tick]);

  const setScroll = (s: number) => {
    const el = vp.current;
    if (!el) return;
    if (V) el.scrollTop = s; else el.scrollLeft = s;
  };

  /* Défilement natif → la barre suit ; un geste rapide détache une goutte. */
  const onScroll = () => {
    const el = vp.current;
    if (!el) return;
    const g = geo.current;
    const s = V ? el.scrollTop : el.scrollLeft;
    const oldPos = thumbPos(g, scrollRef.current), newPos = thumbPos(g, s);
    scrollRef.current = s;
    if (!reduced && !drag.current) shed(st.current, g, oldPos, newPos);
    if (g.max > 0) wake();
    redraw();
    loop();
  };

  const readCursor = (e: { clientX: number; clientY: number }, rect: DOMRect, scale: number) => {
    const along = V ? (e.clientY - rect.top) / scale : (e.clientX - rect.left) / scale;
    const across = (V ? (e.clientX - rect.left) / scale : (e.clientY - rect.top) / scale) - T / 2;
    st.current.q = along;
    st.current.ql = Math.max(-9, Math.min(9, across));
  };

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const g = geo.current;
    if (g.max <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = ((V ? rect.height : rect.width) / g.L) || 1;   // robuste au zoom CSS
    readCursor(e, rect, scale);
    const pos = thumbPos(g, scrollRef.current);
    const s = st.current;
    s.grab = s.q >= pos && s.q <= pos + g.len ? s.q - (pos + g.len / 2) : 0;
    if (!reduced) fracture(s, g, pos);
    setScroll(scrollFromCursor(g, s));
    drag.current = { rect, scale };
    e.currentTarget.setPointerCapture(e.pointerId);
    redraw();
    loop();
  };
  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current) {
      if (!st.current.hover) { st.current.hover = true; redraw(); }
      return;
    }
    readCursor(e, drag.current.rect, drag.current.scale);
    setScroll(scrollFromCursor(geo.current, st.current));
    loop();
  };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    release(st.current);
    redraw();
    loop();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const g = geo.current;
    const view = g.L;
    const map: Record<string, number> = { ArrowDown: 44, ArrowRight: 44, ArrowUp: -44, ArrowLeft: -44, PageDown: view * 0.9, PageUp: -view * 0.9 };
    let target: number;
    if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = g.max;
    else if (map[e.key] !== undefined) target = scrollRef.current + map[e.key];
    else return;
    e.preventDefault();
    setScroll(Math.max(0, Math.min(g.max, target)));
  };

  /* ---------- rendu ---------- */
  const g = geo.current, s = st.current;
  const pos = thumbPos(g, scrollRef.current);
  const baseW = (s.hover || s.held ? PARAMS.thumbHover : PARAMS.thumb) + s.pulse * 5;
  let tA = pos, tLen = g.len, tW = baseW;
  if (!s.held && s.reform < 1) {
    const k = 1 - Math.pow(1 - s.reform, 3);
    const center = s.rfB + (pos + g.len / 2 - s.rfB) * k;
    tLen = s.rfD + (g.len - s.rfD) * k;
    tW = s.rfD + (baseW - s.rfD) * k;
    tA = center - tLen / 2;
  }
  const resting = !s.held && s.reform >= 1 && !drag.current;
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  const thumbStyle: CSSProperties = V
    ? { top: tA, height: tLen, width: tW, left: (T - tW) / 2, transition: resting ? `width 140ms ${ease}, left 140ms ${ease}` : 'none' }
    : { left: tA, width: tLen, height: tW, top: (T - tW) / 2, transition: resting ? `height 140ms ${ease}, top 140ms ${ease}` : 'none' };
  const stretch = 1 + Math.min(0.45, Math.abs(s.vb) / 1200), cross = 1 / Math.sqrt(stretch);
  const pct = g.max ? Math.round((scrollRef.current / g.max) * 100) : 0;
  const fits = g.max <= 0;

  return (
    <div className={['ps-lscroll', V ? 'ps-lscroll--v' : 'ps-lscroll--h', className].filter(Boolean).join(' ')} style={style}>
      <div ref={vp} id={vpId} className="ps-lscroll__vp" style={viewportStyle} onScroll={onScroll}>
        {children}
      </div>
      <div
        className={['ps-lscroll__bar', s.held && 'is-held', active && 'is-active', fits && hideWhenFits && 'is-hidden'].filter(Boolean).join(' ')}
        role="scrollbar"
        aria-orientation={orientation}
        aria-controls={vpId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={ariaLabel}
        tabIndex={fits ? -1 : 0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => { if (!drag.current && s.hover) { s.hover = false; redraw(); } }}
        onKeyDown={onKeyDown}
      >
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
          <filter id={filterId} x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4.2" result="b" />
            <feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8" result="g" />
            <feComposite in="SourceGraphic" in2="g" operator="atop" />
          </filter>
        </svg>
        <div className="ps-lscroll__line" />
        <div className="ps-lscroll__goo" style={{ filter: `url(#${filterId})` }}>
          {!s.held && <span className="ps-lscroll__blob" style={thumbStyle} />}
          {s.held && (
            <span
              className="ps-lscroll__blob"
              style={{
                left: V ? T / 2 + s.bl - s.rb : s.b - s.rb,
                top: V ? s.b - s.rb : T / 2 + s.bl - s.rb,
                width: s.rb * 2, height: s.rb * 2,
                transform: V ? `scale(${cross}, ${stretch})` : `scale(${stretch}, ${cross})`,
              }}
            />
          )}
          {s.frags.map((d) => {
            const st2 = 1 + Math.min(0.8, Math.abs(d.v) / 500), cr = 1 / Math.sqrt(st2);
            const cx = V ? T / 2 + d.lat : d.p, cy = V ? d.p : T / 2 + d.lat;
            return (
              <span
                key={d.id}
                className="ps-lscroll__blob"
                style={{
                  left: cx - d.rx, top: cy - d.ry, width: d.rx * 2, height: d.ry * 2, borderRadius: d.br,
                  transform: `rotate(${d.rot}deg) scale(${V ? cr : st2}, ${V ? st2 : cr})`,
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
