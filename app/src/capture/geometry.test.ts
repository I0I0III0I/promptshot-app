import { describe, expect, it } from 'vitest';
import { clamp, move, nudge, rectFrom, resize, toPhys } from './geometry';

describe('toPhys', () => {
  it('100 % : identité', () => expect(toPhys(10, 20, 1, 1920, 1080)).toEqual([10, 20]));
  it('150 % : position CSS fractionnaire -> bon pixel', () => {
    // pixel physique 1541 à 150 % = 1027.3333 px CSS (cas réel relevé à l'étape 0)
    expect(toPhys(1541 / 1.5, 782 / 1.5, 1.5, 3840, 2160)).toEqual([1541, 782]);
  });
  it('tous les pixels physiques sont atteignables à 125 %', () => {
    for (let p = 0; p < 2000; p++) expect(toPhys(Math.fround(p / 1.25), 0, 1.25, 2400, 10)[0]).toBe(p);
  });
  it('borné à l’écran', () => expect(toPhys(-5, 99999, 1.5, 3840, 2160)).toEqual([0, 2159]));
});

describe('rectFrom', () => {
  it('inclusif', () => expect(rectFrom([10, 10], [10, 10])).toEqual({ x: 10, y: 10, w: 1, h: 1 }));
  it('sens inverse', () => expect(rectFrom([20, 30], [10, 10])).toEqual({ x: 10, y: 10, w: 11, h: 21 }));
  it('carré (Maj)', () => expect(rectFrom([0, 0], [9, 3], true)).toEqual({ x: 0, y: 0, w: 10, h: 10 }));
  it('carré vers le haut-gauche', () => expect(rectFrom([20, 20], [17, 11], true)).toEqual({ x: 11, y: 11, w: 10, h: 10 }));
  it('plein écran 4K', () => expect(rectFrom([0, 0], [3839, 2159])).toEqual({ x: 0, y: 0, w: 3840, h: 2160 }));
});

describe('déplacement et poignées', () => {
  const r = { x: 100, y: 100, w: 50, h: 40 };
  it('move borné', () => expect(move(r, -500, 10, 1920, 1080)).toEqual({ x: 0, y: 110, w: 50, h: 40 }));
  it('clamp ne change pas la taille', () => expect(clamp({ x: 1900, y: 0, w: 50, h: 40 }, 1920, 1080).x).toBe(1870));
  it('poignée sud-est', () => expect(resize(r, 'se', [199, 199])).toEqual({ x: 100, y: 100, w: 100, h: 100 }));
  it('poignée ouest au-delà du bord est : la zone se retourne', () =>
    expect(resize(r, 'w', [160, 0])).toEqual({ x: 149, y: 100, w: 12, h: 40 }));
  it('flèches', () => {
    expect(nudge(r, 'ArrowLeft', false, false, 1920, 1080)).toEqual({ ...r, x: 99 });
    expect(nudge(r, 'ArrowDown', true, false, 1920, 1080)).toEqual({ ...r, y: 110 });
    expect(nudge(r, 'ArrowRight', false, true, 1920, 1080)).toEqual({ ...r, w: 51 });
    expect(nudge(r, 'a', false, false, 1920, 1080)).toBeNull();
  });
});
