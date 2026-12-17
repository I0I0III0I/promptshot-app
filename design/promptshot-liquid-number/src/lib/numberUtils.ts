/** Utilitaires purs du champ numérique : arrondi au pas, format localisé, saisie libre. */

export interface NumberSpec { min: number; max: number; step: number; decimals: number; }

/** Arrondit au pas le plus proche (ancré sur min) et borne entre min et max. */
export function snap(x: number, { min, max, step, decimals }: NumberSpec): number {
  if (!Number.isFinite(x)) return min;
  const s = step > 0 ? step : 1;
  const n = Math.round((x - min) / s) * s + min;
  return Number(Math.max(min, Math.min(max, n)).toFixed(decimals));
}

export function format(x: number, decimals: number, locale = 'fr-FR'): string {
  return Number(x).toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/**
 * Lit une saisie libre : « 1 280 », « 2,5 s », « 64px », « -3 », « 1 280,5 ».
 * Espaces (y compris insécables) ignorés, virgule ou point décimal, unité finale tolérée.
 * Renvoie null si la saisie n'est pas un nombre.
 */
export function parse(txt: string, unit = ''): number | null {
  let clean = String(txt).trim().replace(/[\s  ]/g, '');
  const units = [unit, 'px', '%', 'ms', 's'].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const u of units) { if (clean.toLowerCase().endsWith(u.toLowerCase())) { clean = clean.slice(0, -u.length); break; } }
  clean = clean.replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export type CommitResult =
  | { ok: true; value: number; note?: { kind: 'info'; text: string } }
  | { ok: false; note: { kind: 'error'; text: string } };

/** Valide une saisie : nombre invalide → erreur ; hors bornes → ramené avec une note. */
export function commitText(txt: string, spec: NumberSpec, unit = '', locale = 'fr-FR', example?: number): CommitResult {
  const n = parse(txt, unit);
  const u = unit ? ' ' + unit : '';
  if (n === null) return { ok: false, note: { kind: 'error', text: `Saisissez un nombre, ex. ${format(example ?? spec.min, spec.decimals, locale)}${u}.` } };
  if (n > spec.max) return { ok: true, value: spec.max, note: { kind: 'info', text: `Ramené au maximum : ${format(spec.max, spec.decimals, locale)}${u}.` } };
  if (n < spec.min) return { ok: true, value: spec.min, note: { kind: 'info', text: `Ramené au minimum : ${format(spec.min, spec.decimals, locale)}${u}.` } };
  return { ok: true, value: snap(n, spec) };
}
