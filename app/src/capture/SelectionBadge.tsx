import { Icon, Kbd } from '../ds/components';
import type { Rect } from './geometry';
import type { Box } from './loupeGeometry';

const BADGE_H = 24, GAP = 8, BADGE_W = 260;

/**
 * C2 : mesure collée à la sélection, mise à jour pendant le tracé. Taille logique (ce que l'œil voit)
 * et, hors 100 %, pixels physiques réels du fichier avec l'échelle de l'écran.
 * Placée sous le coin bas-gauche ; au-dessus si la place manque ou si le HUD est dessous ; sinon dedans.
 */
export function SelectionBadge({ rect, dpr, locked, ratio, avoid }: { rect: Rect; dpr: number; locked: boolean; ratio: string | null; avoid?: Box | null }) {
  const left = rect.x / dpr, top = rect.y / dpr, bottom = (rect.y + rect.h) / dpr;
  const vw = window.innerWidth, vh = window.innerHeight;
  const x = Math.max(4, Math.min(left, vw - BADGE_W));
  const hits = (y: number) => !!avoid && y < avoid.bottom && y + BADGE_H > avoid.top && x < avoid.right && x + BADGE_W > avoid.left;
  let y = bottom + GAP;
  if (y + BADGE_H > vh - 4 || hits(y)) y = top - GAP - BADGE_H;
  if (y < 4) y = Math.max(4, bottom - GAP - BADGE_H);
  const logical = `${Math.round(rect.w / dpr)} × ${Math.round(rect.h / dpr)}`;
  const scaled = Math.abs(dpr - 1) > 1e-3;
  return (
    <div data-testid="aio-badge" className="aio-badge" style={{ left: x, top: y }} aria-live="polite">
      <span className="aio-badge__main t-mono">
        {locked && ratio && <><Icon name="lock" size={14} />{ratio}<span aria-hidden="true"> · </span></>}
        {scaled ? logical : `${rect.w} × ${rect.h} px`}
      </span>
      {scaled && <span className="aio-badge__phys t-mono" data-tip="Taille réelle du fichier, en pixels de l’écran">{rect.w} × {rect.h} px · {Math.round(dpr * 100)} %</span>}
    </div>
  );
}

/** C1 : la dernière zone est proposée en pointillés ; Entrée ou un clic dessus la reprend. */
export function GhostSelection({ rect, dpr }: { rect: Rect; dpr: number }) {
  const left = rect.x / dpr, top = rect.y / dpr;
  const labelTop = top - 30 >= 4 ? top - 30 : top + 8;
  return <>
    <div data-testid="aio-ghost" className="aio-ghost ps-anim-fade-in" style={{ left, top, width: rect.w / dpr, height: rect.h / dpr }} />
    <div className="aio-ghost__label ps-anim-fade-in" style={{ left: Math.max(4, left), top: labelTop }}>
      <span className="t-mono">Dernière sélection · {rect.w} × {rect.h}</span>
      <span className="aio-ghost__keys">clic ou <Kbd keys="↵" /></span>
    </div>
  </>;
}
