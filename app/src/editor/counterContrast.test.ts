import { describe, expect, it } from 'vitest';
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { counterInk, drawCounter } from './counterDrawing';
import { renderComposite } from './compositeDrawing';
import { createHistory, push, redo, undo } from './model/history';
import { addAnnotation, createDocument, updateAnnotation } from './model/ops';
import { parse, serialize } from './model/pshot';
import { IDENTITY, type CounterAnnotation, type EditorDocument } from './model/types';

const badge: CounterAnnotation = {
  id: 'counter', name: 'Compteur personnalisé', type: 'counter', transform: IDENTITY,
  color: '#FFD43B', thickness: 2, opacity: 1, x: 60, y: 60, radius: 40, number: 1,
};
const inks = { light: '#FAFAFA', dark: '#050506' };
// Independent acceptance table from promptshot-ui/src/styles/promptshot.css:10–22.
// Test data only: production continues to read the existing DS tokens in Palette.
const palette = [
  ['red', '#FF4B3E'], ['orange', '#FF8A3D'], ['yellow', '#FFD43B'], ['lime', '#C8FF4D'],
  ['cyan', '#3DDCFF'], ['blue', '#3D7BFF'], ['violet', '#8B6CFF'], ['pink', '#FF5EA8'],
  ['white', '#FAFAFA'], ['black', '#050506'],
];
const colorToken = (token: string) => {
  const entry = palette.find(([name]) => name === token);
  expect(entry, `official token ${token}`).toBeDefined();
  return entry![1];
};
const raster = (doc: EditorDocument, source: Canvas) => {
  const canvas = createCanvas(doc.w, doc.h);
  renderComposite(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, doc,
    source as unknown as CanvasImageSource, inks);
  return canvas.toBuffer('image/png');
};

describe('automatic counter contrast on the official palette', () => {
  it.each(palette)('%s keeps the official color and chooses the strongest ink', (token, color) => {
    // A2/A6: one ink rule shared with text boxes — white on saturated and dark colors,
    // black on light ones (yellow, lime, cyan, white).
    expect(counterInk(color, 1)).toBe(['yellow', 'lime', 'cyan', 'white'].includes(token) ? '#000000' : '#FFFFFF');
    const canvas = createCanvas(120, 120), ctx = canvas.getContext('2d');
    const a = { ...badge, color: color as CounterAnnotation['color'] };
    drawCounter(ctx as unknown as CanvasRenderingContext2D, a);
    // Interior badge pixel is away from the numeral and the antialiased edge.
    const pixel = [...ctx.getImageData(85, 60, 1, 1).data];
    expect(pixel).toEqual([1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).concat(255));
  });

  it.each([
    ['#757575', '#FFFFFF'], ['#767676', '#000000'],
    ['#00FF00', '#000000'], ['#0000FF', '#FFFFFF'],
    ['#ABC', '#000000'], ['#123', '#FFFFFF'],
  ])('custom %s uses relative luminance, not the RGB average', (color, ink) => {
    expect(counterInk(color, 1)).toBe(ink);
  });

  it('composes background alpha over the neutral matte, not hidden RGB or editor theme', () => {
    expect(counterInk('#00000000', 1, [0, 0, 0, 0])).toBe('#000000');
    expect(counterInk('#0000', 1, [255, 0, 0, 0])).toBe('#000000');
    expect(counterInk('#000000', 0, [0, 0, 0, 255])).toBe('#FFFFFF');
    expect(counterInk('#000000', 0, [255, 255, 255, 255])).toBe('#000000');
    expect(counterInk('#000000', 0, [0, 0, 0, 128])).toBe('#000000');
  });

  it.each(['#0008', '#00000088'])('%s multiplies color alpha and badge opacity', color => {
    expect(counterInk(color, 1, [255, 255, 255, 255])).toBe('#000000');
    expect(counterInk(color, 1, [0, 0, 0, 255])).toBe('#FFFFFF');
    expect(counterInk('#FFFFFF', 1, [0, 0, 0, 255])).toBe('#000000');
    expect(counterInk('#FFFFFF', 0.1, [0, 0, 0, 255])).toBe('#FFFFFF');
    expect(counterInk(color, 0.5, [128, 128, 128, 255])).toBe('#FFFFFF');
  });

  it('samples the actual transformed center and leaves numeral opaque and context unchanged', () => {
    const canvas = createCanvas(260, 140), ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, 260, 140);
    ctx.fillStyle = '#000000'; ctx.fillRect(130, 0, 130, 140);
    ctx.translate(130, 0); ctx.globalAlpha = 0.4;
    drawCounter(ctx as unknown as CanvasRenderingContext2D, { ...badge, color: '#FFFFFF', opacity: 0.1 });
    expect(ctx.globalAlpha).toBeCloseTo(0.4);
    // The caller's alpha applies to the whole badge (hidden Konva groups stay hidden);
    // at alpha 1 the numeral itself stays opaque whatever the badge opacity.
    expect(ctx.getTransform().e).toBe(130);
    const fresh = createCanvas(260, 140), fctx = fresh.getContext('2d');
    fctx.fillStyle = '#FFFFFF'; fctx.fillRect(0, 0, 260, 140);
    fctx.fillStyle = '#000000'; fctx.fillRect(130, 0, 130, 140);
    fctx.translate(130, 0);
    drawCounter(fctx as unknown as CanvasRenderingContext2D, { ...badge, color: '#FFFFFF', opacity: 0.1 });
    const pixels = fctx.getImageData(175, 40, 30, 40).data;
    expect(Array.from({ length: pixels.length / 4 }, (_, i) => pixels[i * 4]).some(v => v === 255)).toBe(true);
    expect(ctx.globalAlpha).toBeCloseTo(0.4);
    expect(ctx.getTransform().e).toBe(130);
  });
});

describe('counter history and legacy project contract', () => {
  it('recomputes ink through color edits, undo/redo and v1 roundtrip without persisting a style', () => {
    const source = createCanvas(120, 120);
    source.getContext('2d').fillRect(0, 0, 120, 120);
    const before = addAnnotation(createDocument({ w: 120, h: 120, ref: 'SYNTH' }), badge);
    const after = updateAnnotation(before, badge.id, { ...badge, color: '#123456' });
    const history = push(createHistory(before), after);
    expect(history.past).toHaveLength(1);
    expect(undo(history).present).toBe(before);
    expect(redo(undo(history)).present).toBe(after);
    expect(raster(before, source).equals(raster(after, source))).toBe(false);
    expect(raster(before, source).equals(raster(undo(history).present, source))).toBe(true);
    expect(raster(after, source).equals(raster(redo(undo(history)).present, source))).toBe(true);
    for (const color of [colorToken('yellow'), '#123456', '#abc', '#0008', '#00000080']) {
      const doc = updateAnnotation(before, badge.id, { ...badge, color: color as CounterAnnotation['color'], opacity: 0.5 });
      const json = serialize({ format: 'pshot', version: 1,
        image: { w: 120, h: 120, png: source.toBuffer('image/png').toString('base64') }, document: doc });
      const reopened = parse(json);
      expect(reopened.version).toBe(1);
      expect(reopened.document.annotations[0]).toEqual(doc.annotations[0]);
      expect(Object.keys(reopened.document.annotations[0])).toEqual(Object.keys(badge));
      expect(serialize(reopened)).toBe(json);
      expect(raster(reopened.document, source).equals(raster(doc, source))).toBe(true);
    }
    expect(before.annotations[0]).toEqual(badge);
  });
});
