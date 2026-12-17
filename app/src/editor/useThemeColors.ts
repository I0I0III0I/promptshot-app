import { useLayoutEffect, useState, type RefObject } from 'react';

/** Variables du design system dont Konva a besoin en valeur (il dessine sur un canevas). */
const VARIABLES = {
  white: '--ps-white', black: '--ps-black', red: '--ps-red', pink: '--ps-pink', accent: '--ps-accent',
  sel: '--sel', selSoft: '--sel-soft', scrim: '--scrim', s1: '--s1',
} as const;

export type ThemeColors = Readonly<Record<keyof typeof VARIABLES, string> & {
  /** Thème clair (.ps-light sur un ancêtre). */
  lightTheme: boolean;
  /** Couleurs des peintres partagés avec l'export (drawAnnotation, renderComposite). */
  ink: Readonly<{ light: string; dark: string }>;
}>;

function readColors(el: Element | null): ThemeColors {
  // Une seule lecture du style calculé pour toutes les variables (au lieu d'une par appel).
  const style = el ? getComputedStyle(el) : null;
  const values = Object.fromEntries(Object.entries(VARIABLES).map(([key, name]) => [key, style ? style.getPropertyValue(name).trim() : ''])) as Record<keyof typeof VARIABLES, string>;
  return { ...values, lightTheme: !!el?.closest('.ps-light'), ink: { light: values.white, dark: values.black } };
}

const same = (a: ThemeColors, b: ThemeColors) =>
  a.lightTheme === b.lightTheme && (Object.keys(VARIABLES) as (keyof typeof VARIABLES)[]).every(k => a[k] === b[k]);

/**
 * Couleurs du thème mises en cache : lues une fois au montage, puis relues seulement quand le
 * thème peut avoir changé (classe, style ou data-theme d'un ancêtre, préférence système).
 * Jamais de getComputedStyle pendant le rendu ni dans une fonction de dessin Konva.
 * L'objet garde son identité tant que les valeurs sont les mêmes.
 */
export function useThemeColors(root: RefObject<Element>): ThemeColors {
  // Avant le montage, la racine n'existe pas encore : valeurs vides, comme une lecture sans élément.
  const [colors, setColors] = useState<ThemeColors>(() => readColors(null));
  useLayoutEffect(() => {
    const el = root.current;
    const refresh = () => setColors(current => { const next = readColors(root.current); return same(current, next) ? current : next; });
    refresh();
    if (!el) return;
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(refresh) : null;
    for (let node: Element | null = el; node; node = node.parentElement)
      observer?.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : null;
    media?.addEventListener?.('change', refresh);
    return () => { observer?.disconnect(); media?.removeEventListener?.('change', refresh); };
  }, [root]);
  return colors;
}
