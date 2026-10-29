import { describe, expect, it } from 'vitest';
import { Transform } from 'konva/lib/Util';
import { compose, decompose, fitZoom, nextZoom, rectFrom, translate } from './view';
import type { Matrix } from './model/types';

const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));

describe('vue de l’éditeur', () => {
  it('ajustement : 4K dans 1600×900, jamais au-delà de 100 %', () => {
    expect(fitZoom(3840, 2160, 1600, 900)).toBeCloseTo((900 - 96) / 2160, 9);
    expect(fitZoom(200, 100, 1600, 900)).toBe(1);
  });
  it('paliers de zoom', () => {
    expect(nextZoom(1, 1)).toBe(1.5);
    expect(nextZoom(0.37, -1)).toBe(0.33);
    expect(nextZoom(4, 1)).toBe(4);
  });
  const cases: Matrix[] = [
    [1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 12, -7], [0, 1, -1, 0, 1080, 0], [-1, 0, 0, 1, 1920, 0],
    [1, 0, 0, -1, 0, 1080], [0.5, 0, 0, 2, 3, 4], [0, -1, -1, 0, 50, 60],
  ];
  it.each(cases)('décomposition puis recomposition = matrice %#', (...m) => close(compose(decompose(m as unknown as Matrix)), m));
  it.each(cases)('identique à Konva.Transform.decompose %#', (...m) => {
    const k = new Transform([...m]).decompose();
    const ours = decompose(m as unknown as Matrix);
    close([ours.x, ours.y, ours.rotation, ours.scaleX, ours.scaleY, ours.skewX, ours.skewY],
      [k.x, k.y, k.rotation, k.scaleX, k.scaleY, k.skewX, k.skewY]);
  });
  it('déplacement', () => expect(translate([1, 0, 0, 1, 5, 5], 10, -2)).toEqual([1, 0, 0, 1, 15, 3]));
  it('rectangle tracé à rebours', () => expect(rectFrom(50, 40, 10, 20)).toEqual({ x: 10, y: 20, w: 40, h: 20 }));
});
