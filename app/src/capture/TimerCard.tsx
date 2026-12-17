import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button, Kbd } from '../ds/components';
import { captureApi, type Monitor } from './api';
import type { Rect } from './geometry';
import { friendly } from './messages';
import './timerCard.css';

const R = 30, C = 2 * Math.PI * R;
const CARD_W = 340, CARD_H = 170, GAP = 16;
/** La carte ne recouvre jamais la zone minutée : dessous, sinon dessus, sinon en bas de l'écran. */
function cardPlace(zone: { x: number; y: number; w: number; h: number } | null): CSSProperties | undefined {
  if (!zone) return undefined;
  const vw = window.innerWidth, vh = window.innerHeight;
  const left = Math.min(Math.max(8, zone.x + zone.w / 2 - CARD_W / 2), vw - CARD_W - 8);
  const top = zone.y + zone.h + GAP + CARD_H <= vh - 8 ? zone.y + zone.h + GAP
    : zone.y - GAP - CARD_H >= 8 ? zone.y - GAP - CARD_H : vh - CARD_H - 24;
  return { left, top, translate: 'none' };
}

/**
 * Minuteur (écran « 5. MINUTEUR » du prototype). C12 : anneau de progression continu autour du chiffre,
 * un seul compte à l'écran. C6 : zone tracée (`rect`) ou plein écran de l'écran du curseur.
 */
export function TimerCard({ mon, seconds, onEnd, sessionId, rect, target }: { mon: Monitor; seconds: number; onEnd: () => void; sessionId?: string; rect?: Rect; target?: 'window' }) {
  const [count, setCount] = useState(seconds);
  const done = useRef(false);
  const live = useRef(true);
  const cancelling = useRef(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const ring = useRef<SVGCircleElement>(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const lost = 'Ce minuteur n’est plus actif. Relancez la capture.';
  const fire = async () => {
    if (done.current || cancelling.current) return;
    if (!sessionId) { setError(lost); return; }
    done.current = true; setPending(true); setError('');
    try { await captureApi.timerFire(sessionId); if (live.current && !cancelling.current) onEnd(); }
    catch (e) { if (live.current && !cancelling.current) { done.current = false; setPending(false); setError(friendly(e, 'La capture n’a pas pu partir. Appuyez sur Entrée pour réessayer.')); } }
  };
  const cancel = async () => {
    if (cancelling.current) return;
    if (!sessionId) { setError(lost); return; }
    cancelling.current = true; done.current = true; setError('');
    try { await captureApi.cancelSelection(sessionId); if (live.current) onEnd(); }
    catch (e) { if (live.current) { cancelling.current = false; done.current = false; setPending(false); setError(friendly(e, 'Annulation impossible. Réessayez.')); } }
  };

  useEffect(() => {
    const t0 = performance.now();
    const iv = window.setInterval(() => {
      const elapsed = performance.now() - t0;
      const left = seconds - Math.floor(elapsed / 1000);
      // L'anneau suit le temps réel (pas seulement les secondes entières).
      if (ring.current) ring.current.style.strokeDashoffset = String(C * Math.min(1, elapsed / (seconds * 1000)));
      if (left <= 0) { window.clearInterval(iv); void fire(); } else setCount(left);
    }, 50);
    return () => window.clearInterval(iv);
  }, [seconds]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      if (e.key === 'Enter') { e.preventDefault(); fire(); }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  });

  const dpr = window.devicePixelRatio || 1;
  const local = rect ? { x: (rect.x - mon.x) / dpr, y: (rect.y - mon.y) / dpr, w: rect.w / dpr, h: rect.h / dpr } : null;
  const what = target === 'window' ? 'Fenêtre sous le curseur, menus ouverts compris' : rect ? `Zone · ${rect.w} × ${rect.h} px` : `Plein écran · ${mon.primary ? 'écran principal' : 'cet écran'}`;
  // C6 Fenêtre : la carte vit dans une petite fenêtre ; l'écran reste libre pour ouvrir un menu.
  const backdrop = target === 'window' ? null : local
    ? <div data-testid="timer-zone" className="ps-timer__zone" style={{ left: local.x, top: local.y, width: local.w, height: local.h }} />
    : <div style={{ position: 'absolute', inset: 0, background: 'var(--scrim)' }} />;
  return (
    <div style={{ position: 'fixed', inset: 0, userSelect: 'none' }}>
      {backdrop}
      <div role="dialog" aria-label="Minuteur" className="ps-float ps-timer ps-anim-pop-in" style={cardPlace(local)}>
        <div className="ps-timer__dial">
          <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
            <circle cx="36" cy="36" r={R} className="ps-timer__track" />
            <circle ref={ring} cx="36" cy="36" r={R} className="ps-timer__ring" strokeDasharray={C} strokeDashoffset={0} />
          </svg>
          <span className="t-mono ps-timer__count" data-testid="timer-count" aria-live="polite">{count}</span>
        </div>
        <div className="ps-timer__text">
          <p className="t-h3">{pending ? 'Capture…' : target === 'window' ? 'Ouvrez votre menu' : 'Capture imminente'}</p>
          <p className="t-sm t-3">{what}</p>
        </div>
        <div className="ps-timer__actions">
          <Button variant="ghost" size="sm" onClick={cancel}>Annuler<Kbd keys="Échap" /></Button>
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => void fire()}>Maintenant<Kbd keys="↵" /></Button>
        </div>
        {error && <p role="alert" className="ps-help is-error ps-timer__error">{error}</p>}
      </div>
    </div>
  );
}
