/**
 * X3 / C9 : sorties animées avec les jetons de mouvement du design system.
 * Mouvement réduit : la sortie est immédiate (aucune attente d'un `animationend` qui ne viendrait pas).
 */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Ajoute `className` (animation de sortie) puis résout à la fin, ou après `budgetMs` au plus. */
export function animateOut(el: Element | null | undefined, className: string, budgetMs = 200): Promise<void> {
  if (!el || reducedMotion() || typeof (el as HTMLElement).getAnimations !== 'function') return Promise.resolve();
  return new Promise(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; el.removeEventListener('animationend', finish); resolve(); };
    el.addEventListener('animationend', finish);
    el.classList.add(className);
    window.setTimeout(finish, budgetMs + 60);
  });
}
