/** Chaque fenêtre Tauri charge index.html avec ?w=<rôle> ; le rôle choisit l'écran à monter. */
export type Route = { kind: 'hub' } | { kind: 'overlay'; index: number } | { kind: 'quick' } | { kind: 'editor' } | { kind: 'settings' } | { kind: 'history' } | { kind: 'pinned' } | { kind: 'welcome' };

export function routeOf(search: string): Route {
  const q = new URLSearchParams(search);
  switch (q.get('w')) {
    case 'overlay': {
      const raw = q.get('i');
      const index = raw === null || raw === '' ? NaN : Number(raw);
      return Number.isInteger(index) && index >= 0 ? { kind: 'overlay', index } : { kind: 'hub' };
    }
    case 'quick': return { kind: 'quick' };
    case 'pinned': return { kind: 'pinned' };
    case 'editor': return { kind: 'editor' };
    case 'history': return { kind: 'history' };
    case 'settings': return { kind: 'settings' };
    case 'welcome': return { kind: 'welcome' };
    default: return { kind: 'hub' };
  }
}
