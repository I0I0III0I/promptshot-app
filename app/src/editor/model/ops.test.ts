import { describe, expect, it } from 'vitest';
import { createDocument, addAnnotation, updateAnnotation, removeAnnotation, reorderAnnotation, crop, rotate, flip, resize, transformPoint } from './ops';
import { IDENTITY, type Annotation, type EditorDocument } from './types';

export const annotations: readonly Annotation[] = [
  ...(['rect', 'rectFill', 'ellipse', 'spotlight', 'blur', 'pixelate'] as const).map(type => ({ id: type, type, transform: IDENTITY, color: '#FF0000', thickness: 2, opacity: 1, x: 10, y: 20, w: 30, h: 40,
    ...(type === 'blur' ? { radius: 8, mode: 'secure' as const } : {}),
    ...(type === 'pixelate' ? { blockSize: 8, seed: 42 } : {}),
    ...(type === 'spotlight' ? { dimOpacity: 0.6 } : {}),
  })) as Annotation[],
  { id: 'line', type: 'line', transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, start: { x: 5, y: 8 }, end: { x: 80, y: 90 } },
  ...(['standard', 'curved', 'double', 'thin'] as const).map<Annotation>(style => ({ id: style, type: 'arrow' as const, transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, start: { x: 5, y: 8 }, end: { x: 80, y: 90 }, style, control: { x: 25, y: 2 } })),
  { id: 'pencil', type: 'pencil', transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], smoothing: 0.5 },
  { id: 'highlighter', type: 'highlighter', transform: IDENTITY, color: '#123456', thickness: 12, opacity: 0.4, points: [{ x: 1, y: 2 }], autoSize: true },
  ...(['plain', 'filled', 'outlined', 'shadow', 'banner', 'speech', 'mono'] as const).map<Annotation>(style => ({ id: style, type: 'text' as const, transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, x: 10, y: 20, w: 100, h: 30, text: 'Éditable 👋', style, fontSize: 18, fontFamily: 'Geist', align: 'left' as const })),
  { id: 'counter', type: 'counter', transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, x: 10, y: 20, radius: 12, number: 1 },
];
export function sample(): EditorDocument {
  return annotations.reduce(addAnnotation, createDocument({ w: 200, h: 100, ref: 'original' }));
}
describe('document operations', () => {
  it('stores every V1 type in paint order without mutating inputs', () => {
    const d = sample();
    expect(d.annotations).toEqual(annotations);
    const changed = updateAnnotation(d, 'rect', { ...annotations[0], color: '#FFFFFF' });
    expect(changed.annotations[0].color).toBe('#FFFFFF');
    expect(d.annotations[0].color).toBe('#FF0000');
    expect(reorderAnnotation(d, 'rect', 2).annotations[2].id).toBe('rect');
    expect(() => addAnnotation(d, annotations[0])).toThrow();
    expect(() => updateAnnotation(d, 'missing', annotations[0])).toThrow();
    expect(() => updateAnnotation(d, 'rect', { ...annotations[0], id: 'new' })).toThrow();
    expect(() => removeAnnotation(d, 'missing')).toThrow();
    expect(() => reorderAnnotation(d, 'rect', -1)).toThrow();
  });
  it('renumbers counters after insertion, removal and reordering', () => {
    const d = addAnnotation(sample(), { ...annotations[annotations.length - 1], id: 'second', number: 99 } as Annotation);
    const numbers = (doc: EditorDocument) => doc.annotations.filter(a => a.type === 'counter').map(a => a.number);
    expect(numbers(d)).toEqual([1, 2]);
    expect(numbers(removeAnnotation(d, 'counter'))).toEqual([1]);
    const reordered = reorderAnnotation(d, 'second', 0);
    expect(reordered.annotations[0]).toMatchObject({ id: 'second', number: 1 });
    expect(numbers(reordered)).toEqual([1, 2]);
  });
  it('keeps crop non-destructive and transforms its bounds', () => {
    const d = crop(sample(), { x: 10, y: 20, w: 60, h: 30 });
    expect(d.annotations).toEqual(sample().annotations);
    expect(rotate(d).crop).toEqual({ x: 50, y: 10, w: 30, h: 60 });
    expect(flip(d, 'horizontal').crop).toEqual({ x: 130, y: 20, w: 60, h: 30 });
    expect(resize(d, 400, 300).crop).toEqual({ x: 20, y: 60, w: 120, h: 90 });
    expect(crop(d, null).crop).toBeNull();
    expect(() => crop(d, { x: -1, y: 0, w: 2, h: 2 })).toThrow();
  });
  it('rotates every geometry and the original image clockwise; four turns are identity', () => {
    const d = crop(sample(), { x: 10, y: 20, w: 60, h: 30 });
    const turned = rotate(d);
    expect([turned.w, turned.h]).toEqual([100, 200]);
    for (const a of turned.annotations) expect(transformPoint(a.transform, { x: 10, y: 20 })).toEqual({ x: 80, y: 10 });
    expect(transformPoint(turned.image.transform, { x: 0, y: 0 })).toEqual({ x: 100, y: 0 });
    expect(rotate(rotate(rotate(turned)))).toEqual(d);
  });
  it.each(['horizontal', 'vertical'] as const)('flips %s twice to identity including text and curve orientation', axis => {
    const d = sample();
    const f = flip(d, axis);
    expect(transformPoint(f.annotations[0].transform, { x: 10, y: 20 })).toEqual(axis === 'horizontal' ? { x: 190, y: 20 } : { x: 10, y: 80 });
    expect(flip(f, axis)).toEqual(d);
  });
  it('rescales geometry and visual widths via local affine frames, without losing source dimensions', () => {
    const d = resize(sample(), 400, 300);
    expect(transformPoint(d.annotations[0].transform, { x: 10, y: 20 })).toEqual({ x: 20, y: 60 });
    expect(d.image).toMatchObject({ w: 200, h: 100 });
    expect(resize(d, 200, 100)).toEqual(sample());
    expect(() => resize(d, 0, 100)).toThrow();
    expect(() => resize(d, 2.5, 100)).toThrow();
    expect(() => createDocument({ w: NaN, h: 2, ref: 'x' })).toThrow();
  });
});
