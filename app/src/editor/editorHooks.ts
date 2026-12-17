import { useEffect, useMemo, useRef } from 'react';

/** Dernière valeur rendue, lisible depuis un effet ou un gestionnaire sans le réabonner. */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/**
 * Gestionnaires à identité stable qui appellent toujours la version du dernier rendu :
 * un composant mémoïsé (React.memo) qui les reçoit n'est pas re-rendu à chaque rendu du parent.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- signatures quelconques, transmises telles quelles
export function useStableHandlers<T extends Record<string, (...args: any[]) => unknown>>(handlers: T): T {
  const latest = useLatest(handlers);
  const keys = Object.keys(handlers).join('\n');
  return useMemo(() => Object.fromEntries(keys.split('\n').map(k => [k, (...args: unknown[]) => latest.current[k](...args)])) as T, [keys, latest]);
}

/** Valeur conservée tant que sa clé structurelle ne change pas (évite de recalculer un aperçu coûteux). */
export function useStableByKey<T>(value: T, key: string): T {
  const cache = useRef<{ key: string; value: T } | null>(null);
  if (!cache.current || cache.current.key !== key) cache.current = { key, value };
  return cache.current.value;
}

export interface FrameBatch {
  /** Programme `job` à la prochaine image ; un nouveau job du même canal remplace le précédent. */
  schedule(channel: string, job: () => void): void;
  /** Exécute tout de suite le job en attente du canal (valeur finale d'un geste). */
  flush(channel: string): void;
  /** Abandonne le job en attente du canal. */
  cancel(channel: string): void;
}

/**
 * Regroupe les mises à jour d'état des mouvements de souris en une seule par image
 * (requestAnimationFrame) : un seul rendu de l'éditeur par image affichée, quel que soit
 * le nombre d'événements reçus. L'image en attente est annulée au démontage.
 */
export function useFrameBatch(): FrameBatch {
  const frame = useRef<number | null>(null);
  const jobs = useRef(new Map<string, () => void>());
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    jobs.current.clear();
  }, []);
  return useMemo<FrameBatch>(() => {
    const stopIfIdle = () => {
      if (jobs.current.size || frame.current === null) return;
      cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    return {
      schedule(channel, job) {
        jobs.current.set(channel, job);
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          const pending = [...jobs.current.values()];
          jobs.current.clear();
          for (const run of pending) run();
        });
      },
      flush(channel) {
        const job = jobs.current.get(channel);
        jobs.current.delete(channel);
        stopIfIdle();
        job?.();
      },
      cancel(channel) {
        jobs.current.delete(channel);
        stopIfIdle();
      },
    };
  }, []);
}
