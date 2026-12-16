import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cx } from './cx';
import { TipLayer } from './Display';

export type ThemePref = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

interface ThemeCtx { pref: ThemePref; theme: ResolvedTheme; setPref: (p: ThemePref) => void; }
const Ctx = createContext<ThemeCtx | null>(null);

function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/**
 * Racine du design system : applique .ps (+ .ps-light), et monte une seule fois
 * les filtres SVG partagés (gooey, grain). À placer une fois en haut de l'app.
 */
export function PsRoot({ initial = 'dark', className, children }: { initial?: ThemePref; className?: string; children: ReactNode }) {
  const [pref, setPref] = useState<ThemePref>(initial);
  const [sys, setSys] = useState<ResolvedTheme>(systemTheme);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const on = () => setSys(mq.matches ? 'light' : 'dark');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const theme: ResolvedTheme = pref === 'system' ? sys : pref;
  const value = useMemo(() => ({ pref, theme, setPref }), [pref, theme]);

  return (
    <Ctx.Provider value={value}>
      <div className={cx('ps', 'ps-root', theme === 'light' && 'ps-light', className)} data-theme={theme}>
        <PsDefs />
        {children}
        <TipLayer />
      </div>
    </Ctx.Provider>
  );
}

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme doit être utilisé sous <PsRoot>.');
  return v;
}

/** Filtres SVG référencés par le CSS : url(#ps-goo) et url(#ps-noise). Monté par PsRoot. */
export function PsDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <filter id="ps-goo">
        <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b" />
        <feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8" result="g" />
        <feComposite in="SourceGraphic" in2="g" operator="atop" />
      </filter>
      <filter id="ps-noise">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={3} stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
    </svg>
  );
}
