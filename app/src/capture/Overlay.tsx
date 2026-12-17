import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { captureApi, type Monitor, type ScrollAxis } from './api';

import { AllInOne } from './AllInOneHud';
import { WindowSelect } from './WindowSelect';
import { TimerCard } from './TimerCard';
import { ScrollCapture } from './ScrollCapture';
import type { WinInfo } from './windowHit';

/**
 * Overlay d'UN écran, créé une fois au démarrage et réutilisé. Chaque « capture-start » choisit l'écran
 * à monter (zone, fenêtre ou minuteur) ; la clé de session remonte le composant avec un état neuf.
 * La fenêtre est transparente : en zone et fenêtre, l'image figée est affichée dessous (fenêtre native).
 */
interface Start { rect?: import('./geometry').Rect; target?: 'window'; sessionId?: string; axis?: ScrollAxis; allInOne?: boolean; initialMode?: 'scroll' | 'ocr'; copyText?: boolean; mode: 'area' | 'window' | 'timer' | 'scroll'; active: number; windows?: WinInfo[]; seconds?: number; showMagnifier?: boolean; showCrosshair?: boolean }

export function Overlay({ index }: { index: number }) {
  const generation = useRef(0);
  const [mon, setMon] = useState<Monitor | null>(null);
  const [session, setSession] = useState<(Start & { key: number }) | null>(null);

  useEffect(() => { captureApi.monitor(index).then(setMon); }, [index]);

  useEffect(() => {
    const un = listen<Start>('capture-start', (e) => {
      const st = e.payload;
      // Minuteur : seul l'overlay de l'écran du curseur est affiché.
      if (st.mode === 'timer' && st.active !== index) { setSession(null); return; }
      setSession({ ...st, key: ++generation.current });
      captureApi.monitor(index).then(setMon);
      requestAnimationFrame(() => requestAnimationFrame(() =>
        captureApi.painted(index, window.devicePixelRatio, window.innerWidth, window.innerHeight)));
    });
    const consumed = listen<{ sessionId: string; requestId: number; initiator: string }>('window-transparent-started', ({ payload }) => {
      // The native dispatch consumes exactly this frozen selection on every screen.
      // Only its initiating HUD survives; old broadcasts cannot consume a retrigger.
      setSession(current => current?.sessionId === payload.sessionId && payload.initiator !== `overlay-${index}` ? null : current);
    });
    const cancelled = listen<{ sessionId: string }>('capture-selection-cancelled', ({ payload }) => {
      setSession(current => current?.sessionId === payload.sessionId ? null : current);
    });
    const scrolling = listen<{ sessionId: string; initiator: string; axis?: ScrollAxis }>('scroll-started', ({payload}) => {
      setSession(current => current?.sessionId !== payload.sessionId || current.mode === 'scroll' ? current : payload.initiator !== `overlay-${index}` ? null : {...current, axis: payload.axis ?? 'vertical', allInOne: false, mode: 'scroll', key: ++generation.current});
    });
    const scrollEnded = listen<{sessionId:string}>('scroll-ended', ({payload}) => {
      setSession(current => current?.sessionId === payload.sessionId ? null : current);
    });
    return () => { un.then((f) => f()); consumed.then(f => f()); cancelled.then(f => f()); scrolling.then(f=>f()); scrollEnded.then(f=>f()); };
  }, [index]);

  if (!mon || !session) return null;
  const end = () => setSession(current => current?.key === session.key ? null : current);
  if (session.allInOne) return <AllInOne key={session.key} initialMode={session.initialMode} copyText={session.copyText} initialActive={session.active} sessionId={session.sessionId} seconds={session.seconds} mon={mon} onEnd={end} showMagnifier={session.showMagnifier} showCrosshair={session.showCrosshair} />;
  switch (session.mode) {
    case 'scroll': return session.sessionId ? <ScrollCapture key={session.key} sessionId={session.sessionId} axis={session.axis ?? 'vertical'}/> : null;
    case 'area': return <AllInOne key={session.key} initialActive={session.active} sessionId={session.sessionId} seconds={session.seconds} mon={mon} onEnd={end} showMagnifier={session.showMagnifier} showCrosshair={session.showCrosshair} />;
    case 'window': return <WindowSelect key={session.key} initialActive={session.active} mon={mon} windows={session.windows ?? []} onEnd={end} sessionId={session.sessionId} />;
    case 'timer': return <TimerCard key={session.key} sessionId={session.sessionId} mon={mon} seconds={session.seconds ?? 3} rect={session.rect} target={session.target} onEnd={end} />;
  }
}
