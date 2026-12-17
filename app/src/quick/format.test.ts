import { describe, expect, it } from 'vitest';
import { formatAgo, formatBytes, formatMeta, thumbHeight } from './format';

describe('carte d’accès rapide', () => {
  it('tailles de fichier', () => {
    expect(formatBytes(900)).toBe('900 o');
    expect(formatBytes(412 * 1024)).toBe('412 Ko');
    expect(formatBytes(1.2 * 1024 * 1024)).toBe('1,2 Mo');
  });
  it('ancienneté', () => {
    expect(formatAgo(0, 30_000)).toBe('à l’instant');
    expect(formatAgo(0, 4 * 60_000)).toBe('il y a 4 min');
    expect(formatAgo(0, 2 * 3600_000)).toBe('il y a 2 h');
  });
  it('ligne d’infos du design', () => expect(formatMeta(1920, 1080, 412 * 1024)).toBe('1920 × 1080 · PNG · 412 Ko'));
  it('vignette moyenne = design', () => expect(thumbHeight('medium')).toBe(160));
});
