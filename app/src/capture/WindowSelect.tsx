import { useState, useEffect, type PointerEvent as RPointerEvent } from 'react';
import { Badge, Button, FloatingBar, Icon } from '../ds/components';
import { captureApi, type Monitor } from './api';
import { toPhys } from './geometry';
import { windowAt, type WinInfo } from './windowHit';

/**
 * Mode fenêtre (écran « 4. FENÊTRE » du prototype) : la fenêtre sous le curseur est encadrée,
 * un clic la capture. Les options « Ombre » et « Arrière-plan » du prototype relèvent de la V2.
 */
export function WindowSelect({ mon, windows, onEnd }: { mon: Monitor; windows: WinInfo[]; onEnd: () => void }) {
  const [hot, setHot] = useState<WinInfo | null>(null);
  const dpr = window.devicePixelRatio;

  const pick = (e: { clientX: number; clientY: number }) => {
    const [px, py] = toPhys(e.clientX, e.clientY, dpr, mon.w, mon.h);
    return windowAt(windows, px + mon.x, py + mon.y);
  };
  const cancel = () => { onEnd(); captureApi.cancel(); };
  const capture = (w: WinInfo | null) => { if (!w) return; onEnd(); captureApi.finishWindow(w.hwnd); };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      if (e.key === 'Enter') { e.preventDefault(); capture(hot); }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  });

  const onDown = (e: RPointerEvent<HTMLDivElement>) => { if (e.button === 0) capture(pick(e)); };
  const css = (v: number) => v / dpr;
  return (
    <div
      onPointerMove={(e) => setHot(pick(e))} onPointerDown={onDown} onPointerLeave={() => setHot(null)}
      style={{ position: 'fixed', inset: 0, cursor: 'pointer', userSelect: 'none', overflow: 'hidden' }}
    >
      {hot ? (
        <>
          <div data-testid="window-hit" style={{
            position: 'absolute', left: css(hot.x - mon.x), top: css(hot.y - mon.y), width: css(hot.w), height: css(hot.h),
            boxShadow: '0 0 0 100vmax var(--scrim)', outline: '2px solid var(--sel)', outlineOffset: -2, pointerEvents: 'none',
          }} />
          <span style={{
            position: 'absolute', left: Math.max(0, css(hot.x - mon.x)),
            top: `max(0px, calc(${css(hot.y - mon.y)}px - var(--ps-s-8)))`, pointerEvents: 'none',
          }}>
            <Badge tone="accent" icon="window">{hot.title || 'Fenêtre'} · {hot.w} × {hot.h}</Badge>
          </span>
        </>
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: 'var(--scrim)' }} />
      )}
      <div onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}
        style={{ position: 'absolute', left: '50%', bottom: 'var(--ps-s-10)', transform: 'translateX(-50%)', cursor: 'default' }}>
        <FloatingBar ariaLabel="Capture de fenêtre" style={{ gap: 'var(--ps-s-3)', padding: '0 var(--ps-s-2) 0 var(--ps-s-3)' }}>
          <span className="t-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-2)', fontWeight: 500 }}>
            <Icon name="window" size={14} />Cliquez sur une fenêtre
          </span>
          <Button variant="ghost" size="sm" onClick={cancel}>Annuler</Button>
        </FloatingBar>
      </div>
    </div>
  );
}
