import { describe, expect, it } from 'vitest';
import { clamp, contains, move, nudge, rectFrom, resize, toEdge, toPhys } from './geometry';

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

// C14 : l'ancien comportement (bornes INCLUSES, glisser de 240 px → 241 px) est remplacé par des bords semi-ouverts.
describe('rectFrom (bords semi-ouverts, C14)', () => {
  it('un clic sans glisser donne au moins 1 px', () => expect(rectFrom([10, 10], [10, 10])).toEqual({ x: 10, y: 10, w: 1, h: 1 }));
  it('glisser de 240 px donne 240 px', () => expect(rectFrom([100, 100], [340, 220])).toEqual({ x: 100, y: 100, w: 240, h: 120 }));
  it('sens inverse', () => expect(rectFrom([20, 30], [10, 10])).toEqual({ x: 10, y: 10, w: 10, h: 20 }));
  it('carré (Maj)', () => expect(rectFrom([0, 0], [9, 3], true)).toEqual({ x: 0, y: 0, w: 9, h: 9 }));
  it('carré vers le haut-gauche', () => expect(rectFrom([20, 20], [17, 11], true)).toEqual({ x: 11, y: 11, w: 9, h: 9 }));
  it('plein écran 4K jusqu’au bord', () => expect(rectFrom(toEdge(0, 0, 1, 3840, 2160), toEdge(3839, 2159, 1, 3840, 2160))).toEqual({ x: 0, y: 0, w: 3840, h: 2160 }));
});

describe('toEdge / contains', () => {
  it('le dernier pixel colle au bord, les autres restent des bords ordinaires', () => {
    expect(toEdge(1919, 1079, 1, 1920, 1080)).toEqual([1920, 1080]);
    expect(toEdge(1918, 5, 1, 1920, 1080)).toEqual([1918, 5]);
    expect(toEdge(2559.9 / 1.5, 0, 1.5, 2560, 1440)).toEqual([2560, 0]);
  });
  it('contient [x, x + w)', () => {
    const r = { x: 10, y: 10, w: 5, h: 5 };
    expect(contains(r, [10, 10])).toBe(true); expect(contains(r, [14, 14])).toBe(true);
    expect(contains(r, [15, 10])).toBe(false); expect(contains(r, [9, 12])).toBe(false);
  });
});

describe('déplacement et poignées', () => {
  const r = { x: 100, y: 100, w: 50, h: 40 };
  it('move borné', () => expect(move(r, -500, 10, 1920, 1080)).toEqual({ x: 0, y: 110, w: 50, h: 40 }));
  it('clamp ne change pas la taille', () => expect(clamp({ x: 1900, y: 0, w: 50, h: 40 }, 1920, 1080).x).toBe(1870));
  it('poignée sud-est', () => expect(resize(r, 'se', [200, 200])).toEqual({ x: 100, y: 100, w: 100, h: 100 }));
  it('poignée ouest au-delà du bord est : la zone se retourne', () =>
    expect(resize(r, 'w', [160, 0])).toEqual({ x: 150, y: 100, w: 10, h: 40 }));
  it('flèches', () => {
    expect(nudge(r, 'ArrowLeft', false, false, 1920, 1080)).toEqual({ ...r, x: 99 });
    expect(nudge(r, 'ArrowDown', true, false, 1920, 1080)).toEqual({ ...r, y: 110 });
    expect(nudge(r, 'ArrowRight', false, true, 1920, 1080)).toEqual({ ...r, w: 51 });
    expect(nudge(r, 'a', false, false, 1920, 1080)).toBeNull();
  });
});
