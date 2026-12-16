import { describe, expect, it } from 'vitest';
import { dayLabel, expiryLabel, formatBytes, groupByDay, inPeriod, matches, RETENTION_MS, shortTime, captureCount, deferredPurgeLabel, refusedPurgeLabel } from './format';
import type { HistoryRecord } from './api';

const rec = (id: string, at: number, mode = 'area', width = 1920, height = 1080): HistoryRecord => ({ version: 1, store_id: 's', entry_id: id, captured_at: at, mode, width, height, thumbnail_width: 1, thumbnail_height: 1, original_bytes: 1, thumbnail_bytes: 1 });
const now = new Date(2026, 11, 16, 15, 0).getTime();
const H = 3_600_000;

it('labels days relatively, without seconds, and adds the year only when it differs', () => {
  expect(dayLabel(now - H, now)).toBe('Aujourd’hui');
  expect(dayLabel(now - 20 * H, now)).toBe('Hier');
  expect(dayLabel(new Date(2026, 8, 28, 10).getTime(), now)).toBe('28 septembre');
  expect(dayLabel(new Date(2025, 8, 28, 10).getTime(), now)).toBe('28 septembre 2025');
  expect(shortTime(new Date(2026, 11, 16, 14, 32, 59).getTime())).toBe('14:32');
});
it('groups by local day, newest first, keeping card order and counts', () => {
  const groups = groupByDay([rec('a', now - H), rec('b', now - 2 * H), rec('c', now - 26 * H)], now);
  expect(groups.map(g => [g.label, g.records.map(r => r.entry_id)])).toEqual([['Aujourd’hui', ['a', 'b']], ['Hier', ['c']]]);
});
it('warns about expiry only during the last three days of the 30-day retention', () => {
  expect(expiryLabel(now - 20 * 24 * H, now)).toBeNull();
  expect(expiryLabel(now - RETENTION_MS + 2.5 * 24 * H, now)).toBe('Supprimées dans 3 jours');
  expect(expiryLabel(now - RETENTION_MS + 2 * H, now)).toBe('Supprimées sous 24 h');
});
it('searches what really exists: type, day, time and dimensions, accent-insensitive', () => {
  const r = rec('a', new Date(2026, 11, 15, 9, 5).getTime(), 'window', 2560, 1440);
  for (const q of ['fenetre', 'Fenêtre', 'hier', '09:05', '2560', '2560x1440', '2560 × 1440', 'mardi', 'décembre', 'fenêtre hier']) expect(matches(r, q, now), q).toBe(true);
  for (const q of ['zone', 'capture.png', 'ocr', '1920']) expect(matches(r, q, now), q).toBe(false);
});
it('filters periods; 30 days never hides what the store kept', () => {
  expect(inPeriod(rec('a', now - 40 * 24 * H), '30d', now)).toBe(true);
  expect(inPeriod(rec('a', now - 8 * 24 * H), '7d', now)).toBe(false);
  expect(inPeriod(rec('a', now - 23 * H), '24h', now)).toBe(true);
  expect(inPeriod(rec('a', now - 25 * H), '24h', now)).toBe(false);
});
it('formats occupied size in French units', () => {
  expect(formatBytes(120)).toBe('120 octets');
  expect(formatBytes(432013312)).toBe('412 Mo');
  expect(formatBytes(1.5 * 1024 ** 3)).toBe('1,5 Go');
});

describe('accords en nombre (X1)', () => {
  it('écrit un vrai pluriel, sans « (s) »', () => {
    expect(captureCount(0)).toBe('0 capture'); expect(captureCount(1)).toBe('1 capture'); expect(captureCount(4)).toBe('4 captures');
    expect(deferredPurgeLabel(1)).toBe('1 capture expirée sera effacée un peu plus tard.');
    expect(deferredPurgeLabel(3)).toBe('3 captures expirées seront effacées un peu plus tard.');
    expect(refusedPurgeLabel(1)).toBe('1 capture expirée n’a pas pu être effacée ; elle reste ici.');
    expect(refusedPurgeLabel(2)).toBe('2 captures expirées n’ont pas pu être effacées ; elles restent ici.');
  });
});
