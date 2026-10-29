/** Chaque fenêtre Tauri charge index.html avec ?w=<rôle> ; le rôle choisit l'écran à monter. */
export type Route = { kind: 'hub' };

export function routeOf(search: string): Route {
  const w = new URLSearchParams(search).get('w');
  switch (w) {
    default: return { kind: 'hub' };
  }
}
