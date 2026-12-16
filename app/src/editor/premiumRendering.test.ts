import { describe, expect, it } from 'vitest';
import { blendHighlighterPixel } from './highlighterDrawing';
import { arrowGeometry } from './arrowGeometry';
import { legibilityRing } from './textDrawing';
import type { ArrowAnnotation } from './model/types';

const yellow = [255, 214, 10] as const;

describe('surligneur adaptatif (A13)', () => {
  it('multiplie sur fond clair : le texte sombre reste sombre, le blanc prend la couleur', () => {
    expect(blendHighlighterPixel([255, 255, 255], yellow, 1)).toEqual([255, 214, 10]);
    const ink = blendHighlighterPixel([40, 40, 40], yellow, 1, 0.9);
    expect(Math.max(...ink)).toBeLessThanOrEqual(40);
  });
  it('éclaire sur fond sombre au lieu de produire une bande brune', () => {
    const [r, g, b] = blendHighlighterPixel([28, 28, 32], yellow, 0.7);
    expect(r).toBeGreaterThan(150);
    expect(g).toBeGreaterThan(130);
    expect(b).toBeLessThan(g);
    // Le texte clair d'une interface sombre reste plus clair que la bande.
    const text = blendHighlighterPixel([220, 220, 220], yellow, 0.7, 0.12);
    expect(text[1]).toBeGreaterThan(g);
  });
  it('sans couverture, le pixel est intact', () => {
    expect(blendHighlighterPixel([12, 34, 56], yellow, 0)).toEqual([12, 34, 56]);
  });
});

describe('flèche très courte (A9)', () => {
  const arrow = (len: number): ArrowAnnotation => ({
    id: 'a', type: 'arrow', style: 'standard', thickness: 6, color: '#ff3b30', opacity: 1, shadow: false,
    start: { x: 100, y: 50 }, end: { x: 100 + len, y: 50 }, transform: [1, 0, 0, 1, 0, 0],
  } as unknown as ArrowAnnotation);
  for (const len of [6, 12]) it(`garde une tige et une pointe dirigée à ${len} px`, () => {
    const g = arrowGeometry(arrow(len));
    const xs = g.outline.map(p => p.x), ys = g.outline.map(p => p.y);
    const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...ys) - Math.min(...ys);
    expect(Math.max(...xs)).toBeCloseTo(100 + len, 5); // la pointe reste au point posé
    expect(width).toBeGreaterThanOrEqual(16);
    expect(width).toBeGreaterThan(height * 1.4); // plus long que large : pas un losange
    expect(g.points).toEqual([{ x: 100, y: 50 }, { x: 100 + len, y: 50 }]); // poignées inchangées
  });
});

describe('halo de lisibilité du style simple (A7)', () => {
  it('contour sombre sous une encre claire, clair sous une encre sombre, aucun pour une encre moyenne', () => {
    expect(legibilityRing('#ffffff', 18)?.color).toMatch(/^rgba\(0,0,0,/);
    expect(legibilityRing('#111111', 18)?.color).toMatch(/^rgba\(255,255,255,/);
    expect(legibilityRing('#e5484d', 18)).toBeNull();
  });
});
