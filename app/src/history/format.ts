import type { IconName } from '../ds/components';
import type { HistoryRecord } from './api';

/** Types réellement enregistrés par le stockage (pas d'OCR ni de projet ici). */
export const MODES: { value: string; label: string; icon: IconName }[] = [
  { value: 'area', label: 'Zone', icon: 'area' },
  { value: 'window', label: 'Fenêtre', icon: 'window' },
  { value: 'screen', label: 'Plein écran', icon: 'screen' },
  { value: 'timer', label: 'Minuteur', icon: 'timer' },
  { value: 'scroll', label: 'Défilante', icon: 'scroll' },
];
export const modeLabel = (mode: string) => MODES.find(m => m.value === mode)?.label ?? 'Capture';
export const modeIcon = (mode: string): IconName => MODES.find(m => m.value === mode)?.icon ?? 'image';

const DAY = 86_400_000;
/** Même règle que le stockage natif : 30 durées fixes de 24 h (history_policy.rs). */
export const RETENTION_MS = 30 * DAY;

export type Period = '30d' | '7d' | '24h';
export const PERIODS: { value: Period; label: string; ms: number }[] = [
  { value: '30d', label: '30 j', ms: Infinity }, { value: '7d', label: '7 j', ms: 7 * DAY }, { value: '24h', label: '24 h', ms: DAY },
];
/** « 30 j » ne filtre rien : le stockage ne garde de toute façon que 30 jours. */
export function inPeriod(record: HistoryRecord, period: Period, now: number) {
  const ms = PERIODS.find(p => p.value === period)!.ms;
  return ms === Infinity || now - record.captured_at <= ms;
}

function startOfDay(at: number) { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function dayKey(at: number) { return startOfDay(at); }

/** « Aujourd'hui », « Hier », « 28 septembre », « 28 septembre 2025 ». */
export function dayLabel(at: number, now: number) {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days === 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  const d = new Date(at);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}
/** Heure courte, sans secondes : « 14:32 ». */
export function shortTime(at: number) {
  return new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
export function longDate(at: number) {
  return new Date(at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function dimensions(r: HistoryRecord) { return `${r.width} × ${r.height}`; }

/** Badge d'expiration d'un groupe : uniquement dans les 3 derniers jours. */
export function expiryLabel(oldest: number, now: number): string | null {
  const left = oldest + RETENTION_MS - now;
  if (left > 3 * DAY) return null;
  if (left <= DAY) return 'Supprimées sous 24 h';
  return `Supprimées dans ${Math.ceil(left / DAY)} jours`;
}

export interface DayGroup { key: number; label: string; records: HistoryRecord[]; expiry: string | null }
/** Groupes par jour local, du plus récent au plus ancien ; l'ordre des cartes est conservé. */
export function groupByDay(records: HistoryRecord[], now: number): DayGroup[] {
  const groups = new Map<number, HistoryRecord[]>();
  for (const r of records) { const k = dayKey(r.captured_at); groups.set(k, [...(groups.get(k) ?? []), r]); }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([key, list]) => ({
    key, label: dayLabel(list[0].captured_at, now), records: list,
    expiry: expiryLabel(Math.min(...list.map(r => r.captured_at)), now),
  }));
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, ' ').trim();
/** Recherche sur ce qui existe vraiment : type, jour, date, heure, dimensions. */
export function matches(record: HistoryRecord, query: string, now: number) {
  const q = fold(query);
  if (!q) return true;
  const d = new Date(record.captured_at);
  const hay = fold([
    modeLabel(record.mode), dayLabel(record.captured_at, now), shortTime(record.captured_at),
    d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }),
    d.toLocaleDateString('fr-FR'), `${record.width} x ${record.height}`, `${record.width}x${record.height}`,
  ].join(' | '));
  return q.split(' ').every(term => hay.includes(term));
}

/** « 412 Mo », « 1,2 Go », « 820 Ko ». */
export function formatBytes(bytes: number) {
  const units = ['octets', 'Ko', 'Mo', 'Go'];
  let value = bytes, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 0 : 1;
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** Accord en nombre (français : 0 et 1 au singulier). */
export function plural(n: number, one: string, many: string) { return n > 1 ? many : one; }
/** « 1 capture », « 3 captures ». */
export function captureCount(n: number) { return `${n} ${plural(n, 'capture', 'captures')}`; }
/** Effacement reporté (fichier encore utilisé) : il sera retenté automatiquement. */
export function deferredPurgeLabel(n: number) {
  return `${captureCount(n)} ${plural(n, 'expirée sera effacée', 'expirées seront effacées')} un peu plus tard.`;
}
export function refusedPurgeLabel(n: number) {
  return `${captureCount(n)} ${plural(n, 'expirée n’a pas pu être effacée ; elle reste ici.', 'expirées n’ont pas pu être effacées ; elles restent ici.')}`;
}
