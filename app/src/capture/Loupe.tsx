import { useEffect, useRef, useState } from 'react';
import { captureApi } from './api';
import type { Pt } from './geometry';
import { hex, loupePos, LOUPE_CELL, LOUPE_N, LOUPE_SIZE, LOUPE_W, type Box } from './loupeGeometry';

/**
 * Viseur et loupe (design « Screenshots · Zone + loupe »). Couleurs : uniquement des variables du design
 * system ; les transparences du design sont obtenues par color-mix sur ces variables.
 * C11 : pointillés bicolores (clair + sombre) lisibles sur fond blanc comme sur fond noir,
 * pixel visé cerclé de blanc ET de noir, loupe détourée et jamais posée sur le HUD.
 */
const dashes = (dir: string) =>
  `repeating-linear-gradient(${dir}, color-mix(in srgb, var(--ps-white) 85%, transparent) 0 4px, color-mix(in srgb, var(--ps-black) 60%, transparent) 4px 8px)`;

/** Lignes pointillées passant exactement par le pixel physique visé (1 pixel physique d'épaisseur). */
export function Crosshair({ p, dpr }: { p: Pt; dpr: number }) {
  const t = 1 / dpr;
  return (
    <>
      <div data-testid="crosshair-v" style={{ position: 'absolute', left: p[0] / dpr, top: 0, width: t, height: '100%', background: dashes('180deg'), pointerEvents: 'none' }} />
      <div data-testid="crosshair-h" style={{ position: 'absolute', top: p[1] / dpr, left: 0, height: t, width: '100%', background: dashes('90deg'), pointerEvents: 'none' }} />
    </>
  );
}

export function Loupe({ index, p, cursorCss, avoid }: { index: number; p: Pt; cursorCss: [number, number]; avoid?: Box | null }) {
  const [grid, setGrid] = useState<number[]>([]);
  const busy = useRef(false);
  const want = useRef<Pt>(p);
  want.current = p;

  // Une requête à la fois ; la plus récente position gagne (pas de file d'attente pendant un mouvement rapide).
  useEffect(() => {
    if (busy.current) return;
    const run = (q: Pt) => {
      busy.current = true;
      captureApi.magnifier(index, q[0], q[1]).then((g) => {
        busy.current = false;
        setGrid(Array.isArray(g) ? g : []);
        const n = want.current;
        if (n[0] !== q[0] || n[1] !== q[1]) run(n);
      }, () => { busy.current = false; });
    };
    run(p);
  }, [index, p[0], p[1]]);

  const [lx, ly] = loupePos(cursorCss[0], cursorCss[1], window.innerWidth, window.innerHeight, avoid);
  const mid = (LOUPE_N - 1) / 2;
  const center = hex(grid[mid * LOUPE_N + mid]);
  const band = 'color-mix(in srgb, var(--ps-white) 12%, transparent)';
  return (
    <div data-testid="loupe" className="ps-loupe" style={{ position: 'absolute', left: lx, top: ly, width: LOUPE_W, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, pointerEvents: 'none' }}>
      <div className="ps-loupe__lens" style={{ position: 'relative', width: LOUPE_SIZE, height: LOUPE_SIZE, borderRadius: 'var(--ps-r-md)', overflow: 'hidden', background: 'var(--s1)' }}>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: `repeat(${LOUPE_N}, ${LOUPE_CELL}px)`, gridAutoRows: LOUPE_CELL }}>
          {Array.from({ length: LOUPE_N * LOUPE_N }, (_, i) => {
            const h = hex(grid[i]);
            return <span key={i} style={{ background: h ? `#${h}` : 'transparent', boxShadow: 'inset 0 0 0 .5px color-mix(in srgb, var(--ps-black) 22%, transparent)' }} />;
          })}
        </div>
        <div style={{ position: 'absolute', left: mid * LOUPE_CELL, top: 0, width: LOUPE_CELL, height: LOUPE_SIZE, background: band }} />
        <div style={{ position: 'absolute', top: mid * LOUPE_CELL, left: 0, height: LOUPE_CELL, width: LOUPE_SIZE, background: band }} />
        <div data-testid="loupe-target" style={{ position: 'absolute', left: mid * LOUPE_CELL, top: mid * LOUPE_CELL, width: LOUPE_CELL, height: LOUPE_CELL, boxShadow: '0 0 0 1.5px var(--ps-white), 0 0 0 2.5px var(--ps-black)' }} />
      </div>
      <div className="ps-float ps-loupe__info" data-testid="loupe-info" style={{ alignSelf: 'stretch', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, height: 24, padding: '0 8px', borderRadius: 'var(--ps-r-sm)', whiteSpace: 'nowrap' }}>
        <span className="t-mono" style={{ fontSize: 'var(--ps-fs-cap)', color: 'var(--tx-2)', fontVariantNumeric: 'tabular-nums' }}>{p[0]}, {p[1]}</span>
        {center && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-1)' }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: `#${center}`, boxShadow: 'inset 0 0 0 1px var(--line-2)' }} />
            <span className="t-mono" style={{ fontSize: 'var(--ps-fs-cap)' }}>#{center}</span>
          </span>
        )}
      </div>
    </div>
  );
}
