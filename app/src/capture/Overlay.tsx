import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { captureApi, type Monitor } from './api';
import { AreaSelect } from './AreaSelect';
import { WindowSelect } from './WindowSelect';
import { TimerCard } from './TimerCard';
import type { WinInfo } from './windowHit';

/**
 * Overlay d'UN écran, créé une fois au démarrage et réutilisé. Chaque « capture-start » choisit l'écran
 * à monter (zone, fenêtre ou minuteur) ; la clé de session remonte le composant avec un état neuf.
 * La fenêtre est transparente : en zone et fenêtre, l'image figée est affichée dessous (fenêtre native).
 */
interface Start { mode: 'area' | 'window' | 'timer'; active: number; windows?: WinInfo[]; seconds?: number; showMagnifier?: boolean; showCrosshair?: boolean }

export function Overlay({ index }: { index: number }) {
  const [mon, setMon] = useState<Monitor | null>(null);
  const [session, setSession] = useState<(Start & { key: number }) | null>(null);

  useEffect(() => { captureApi.monitor(index).then(setMon); }, [index]);

  useEffect(() => {
    const un = listen<Start>('capture-start', (e) => {
      const st = e.payload;
      // Minuteur : seul l'overlay de l'écran du curseur est affiché.
      if (st.mode === 'timer' && st.active !== index) { setSession(null); return; }
      setSession({ ...st, key: performance.now() });
      captureApi.monitor(index).then(setMon);
      requestAnimationFrame(() => requestAnimationFrame(() =>
        captureApi.painted(index, window.devicePixelRatio, window.innerWidth, window.innerHeight)));
    });
    return () => { un.then((f) => f()); };
  }, [index]);

  if (!mon || !session) return null;
  const end = () => setSession(null);
  switch (session.mode) {
    case 'area': return <AreaSelect key={session.key} index={index} mon={mon} onEnd={end} showMagnifier={session.showMagnifier} showCrosshair={session.showCrosshair} />;
    case 'window': return <WindowSelect key={session.key} mon={mon} windows={session.windows ?? []} onEnd={end} />;
    case 'timer': return <TimerCard key={session.key} mon={mon} seconds={session.seconds ?? 3} onEnd={end} />;
  }
}
