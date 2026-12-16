import { useEffect, useRef, useState } from 'react';
import { Button } from '../ds/components';
import { captureApi, type Monitor } from './api';

/** Minuteur (écran « 5. MINUTEUR » du prototype) : 3 s puis capture plein écran de l'écran du curseur. */
export function TimerCard({ mon, seconds, onEnd, sessionId }: { mon: Monitor; seconds: number; onEnd: () => void; sessionId?: string }) {
  const [count, setCount] = useState(seconds);
  const done = useRef(false);
  const live = useRef(true);
  const cancelling = useRef(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const fire = async () => {
    if (done.current || cancelling.current) return;
    if (!sessionId) { setError('Identité native indisponible. Relancez la capture.'); return; }
    done.current = true; setPending(true); setError('');
    try { await captureApi.timerFire(sessionId); if (live.current && !cancelling.current) onEnd(); }
    catch (e) { if (live.current && !cancelling.current) { done.current = false; setPending(false); setError(String(e)); } }
  };
  const cancel = async () => {
    if (cancelling.current) return;
    if (!sessionId) { setError('Identité native indisponible. Relancez la capture.'); return; }
    cancelling.current = true; done.current = true; setError('');
    try { await captureApi.cancelSelection(sessionId); if (live.current) onEnd(); }
    catch (e) { if (live.current) { cancelling.current = false; done.current = false; setPending(false); setError(String(e)); } }
  };

  useEffect(() => {
    const t0 = performance.now();
    const iv = window.setInterval(() => {
      const left = seconds - Math.floor((performance.now() - t0) / 1000);
      if (left <= 0) { window.clearInterval(iv); void fire(); } else setCount(left);
    }, 100);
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

  return (
    <div style={{ position: 'fixed', inset: 0, userSelect: 'none' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'var(--scrim)' }} />
      <div role="dialog" aria-label="Minuteur" style={{
        position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 360,
        padding: 'var(--ps-s-5)', borderRadius: 'var(--ps-r-lg)', background: 'var(--s2)', boxShadow: 'var(--sh-3)',
        display: 'flex', flexDirection: 'column', gap: 'var(--ps-s-4)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--ps-s-4)' }}>
          <span className="t-mono" data-testid="timer-count" style={{
            width: 64, height: 64, flex: 'none', borderRadius: 'var(--ps-r-md)', background: 'var(--pri-bg)', color: 'var(--pri-tx)',
            fontSize: 32, fontWeight: 500, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>{count}</span>
          <div>
            <p className="t-h3">Capture dans {count} s</p>
            <p className="t-sm t-3">Plein écran · {mon.primary ? 'écran principal' : 'écran secondaire'}</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 'var(--ps-s-2)', justifyContent: 'flex-end' }}>
          <Button variant="ghost" size="sm" onClick={cancel}>Annuler</Button>
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => void fire()}>Maintenant</Button>
        </div>
        {error && <p role="alert" className="ps-help is-error">{error}</p>}
      </div>
    </div>
  );
}
