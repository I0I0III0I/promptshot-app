import { describe, expect, it } from 'vitest';
import { annotationBounds } from './annotationBounds';
import { intersects } from './editorGestures';
import { IDENTITY, type Annotation } from './model/types';

const base = { transform: IDENTITY, color: '#FF4B3E', opacity: 1, thickness: 8 } as const;
const arrow = { ...base, id: 'a', type: 'arrow', style: 'standard', start: { x: 100, y: 100 }, end: { x: 300, y: 100 }, control: { x: 200, y: 100 } } as unknown as Annotation;
const line = { ...base, id: 'l', type: 'line', start: { x: 0, y: 50 }, end: { x: 100, y: 50 } } as unknown as Annotation;
const pencil = { ...base, id: 'p', type: 'pencil', smoothing: 0.5, points: [{ x: 10, y: 10 }, { x: 60, y: 30 }, { x: 110, y: 10 }] } as unknown as Annotation;
const highlighter = { ...base, id: 'h', type: 'highlighter', thickness: 20, autoSize: false, points: [{ x: 10, y: 200 }, { x: 210, y: 200 }] } as unknown as Annotation;

describe('annotationBounds (lasso et magnétisme)', () => {
  it('a une épaisseur réelle pour une flèche ou une ligne horizontales', () => {
    const a = annotationBounds(arrow)!, l = annotationBounds(line)!;
    expect(a.x).toBeLessThanOrEqual(100); expect(a.x + a.w).toBeGreaterThanOrEqual(300);
    expect(a.h).toBeGreaterThan(8);
    expect(l).toEqual({ x: -4, y: 46, w: 108, h: 8 });
  });
  it('couvre le tracé du crayon et du surligneur, épaisseur comprise', () => {
    const p = annotationBounds(pencil)!, h = annotationBounds(highlighter)!;
    expect(p.x).toBeLessThanOrEqual(10); expect(p.x + p.w).toBeGreaterThanOrEqual(110); expect(p.h).toBeGreaterThan(20);
    expect(h).toEqual({ x: 0, y: 190, w: 220, h: 20 });
  });
  it('suit la transformation de l’annotation (déplacement)', () => {
    const moved = annotationBounds({ ...line, transform: [1, 0, 0, 1, 40, 10] } as Annotation)!;
    expect(moved).toEqual({ x: 36, y: 56, w: 108, h: 8 });
  });
  it('un lasso qui traverse une flèche fine la sélectionne', () => {
    const lasso = { x: 150, y: 80, w: 40, h: 40 };
    expect(intersects(lasso, annotationBounds(arrow)!)).toBe(true);
    expect(intersects({ x: 150, y: 150, w: 40, h: 40 }, annotationBounds(arrow)!)).toBe(false);
  });
});
