import { describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { SceneCanvas } from 'konva/lib/Canvas';
import { Util } from 'konva/lib/Util';
import { Shape } from 'konva/lib/Shape';
import { drawAnnotation, type LocalAnnotation } from './annotationDrawing';
import { hasShadow, inkOn, softShadow } from './annotationStyle';
import { renderComposite, spotlightGroup } from './compositeDrawing';
import { dither, paintBackground } from './backgroundDrawing';
import { roundCorners } from './exportRaster';
import { blur, softBlur, type RasterImage } from './raster';
import { decompose } from './view';
import { createDocument } from './model/ops';
import { parse, serialize } from './model/pshot';
import { validateBackground, validatePresentationShadowStyle } from './model/background';
import { IDENTITY, type Annotation, type EditorDocument, type Matrix } from './model/types';

const colors = { light: '#FFFFFF', dark: '#16161B' };
const base = { transform: IDENTITY, color: '#FF4B3E' as const, thickness: 4, opacity: 1 };
const layer = (w: number, h: number) => createCanvas(w, h) as unknown as HTMLCanvasElement;
const doc = (w: number, h: number, annotations: Annotation[]): EditorDocument =>
  ({ ...createDocument({ w, h, ref: 'SYNTH-premium' }), annotations });
const white = (w: number, h: number) => {
  const c = createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, w, h); return c;
};
const compose = (d: EditorDocument, source = white(d.w, d.h)) => {
  const c = createCanvas(d.w, d.h);
  renderComposite(c.getContext('2d') as unknown as CanvasRenderingContext2D, d, source as unknown as CanvasImageSource, colors, () => undefined, layer);
  return c.getContext('2d').getImageData(0, 0, d.w, d.h).data;
};
const px = (data: Uint8ClampedArray, w: number, x: number, y: number) => Array.from(data.slice((y * w + x) * 4, (y * w + x) * 4 + 4));

describe('default soft shadow (A10)', () => {
  it('is on for shapes, lines, arrows, pencil, counters and text; off for effects; overridable', () => {
    for (const type of ['rect', 'rectFill', 'ellipse', 'line', 'arrow', 'pencil', 'counter', 'text'] as const)
      expect(hasShadow({ ...base, id: type, type } as unknown as Annotation), type).toBe(true);
    for (const type of ['highlighter', 'spotlight', 'blur', 'pixelate'] as const)
      expect(hasShadow({ ...base, id: type, type } as unknown as Annotation), type).toBe(false);
    expect(hasShadow({ ...base, id: 'r', type: 'rect', x: 0, y: 0, w: 1, h: 1, shadow: false })).toBe(false);
  });
  it('grows with the stroke within bounds and halos dark inks in white', () => {
    expect(softShadow(1, '#FF4B3E').blur).toBeGreaterThanOrEqual(4);
    expect(softShadow(500, '#FF4B3E').blur).toBeLessThanOrEqual(18);
    expect(softShadow(500, '#FF4B3E').offsetY).toBeLessThanOrEqual(5);
    expect(softShadow(4, '#000000').color).toMatch(/255,\s*255,\s*255/);
  });
  it('paints a visible shadow below a rectangle that disappears with shadow:false', () => {
    const rect: Annotation = { ...base, id: 'r', type: 'rect', x: 20, y: 20, w: 60, h: 30 };
    const on = compose(doc(100, 80, [rect])), off = compose(doc(100, 80, [{ ...rect, shadow: false }]));
    expect(px(on, 100, 50, 54)[0]).toBeLessThan(250);
    expect(px(off, 100, 50, 54)).toEqual([255, 255, 255, 255]);
  });
});

describe('ink rule shared by text boxes and counters (A2/A6)', () => {
  it('white on saturated or dark, dark on light', () => {
    for (const c of ['#FF4B3E', '#3D7BFF', '#8B6CFF', '#FF5EA8', '#16161B']) expect(inkOn(c, colors), c).toBe(colors.light);
    for (const c of ['#FFD43B', '#C8FF4D', '#FFFFFF', '#CCCCCC']) expect(inkOn(c, colors), c).toBe(colors.dark);
  });
});

describe('spotlight (A1)', () => {
  const spot = (id: string, x: number, y: number): Annotation =>
    ({ ...base, id, type: 'spotlight', x, y, w: 40, h: 30, dimOpacity: 0.6 });
  it('groups consecutive spotlights between privacy effects', () => {
    const blurA: Annotation = { ...base, id: 'b', type: 'blur', x: 0, y: 0, w: 5, h: 5, radius: 12, mode: 'secure' };
    const list = [spot('a', 0, 0), spot('b2', 50, 0), blurA, spot('c', 0, 50)];
    expect(spotlightGroup(list, 0).map(s => s.id)).toEqual(['a', 'b2']);
    expect(spotlightGroup(list, 3).map(s => s.id)).toEqual(['c']);
  });
  it('dims once (no double veil), keeps every hole clear, with rounded feathered edges', () => {
    const one = compose(doc(160, 100, [spot('a', 10, 10)]));
    const two = compose(doc(160, 100, [spot('a', 10, 10), spot('b', 100, 50)]));
    // Same darkness outside both holes as with a single spotlight.
    expect(px(two, 160, 80, 5)).toEqual(px(one, 160, 80, 5));
    expect(px(two, 160, 30, 25)).toEqual([255, 255, 255, 255]);
    expect(px(two, 160, 120, 65)).toEqual([255, 255, 255, 255]);
    // Rounded corner: the exact corner pixel is dimmer than the hole centre.
    expect(px(two, 160, 10, 10)[0]).toBeLessThan(255);
    // Feathered edge: a ramp, not a step, across the hole border.
    const ramp = [6, 8, 10, 12, 14].map(x => px(one, 160, x, 25)[0]);
    expect(new Set(ramp).size).toBeGreaterThan(2);
    for (let i = 1; i < ramp.length; i++) expect(ramp[i]).toBeGreaterThanOrEqual(ramp[i - 1]);
  });
});

describe('soft blur (A14)', () => {
  const checker = (w: number, h: number): RasterImage => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (x + y) % 2 ? 255 : 0; data.set([v, v, v, 255], (y * w + x) * 4); }
    return { width: w, height: h, data };
  };
  it('destroys detail inside, feathers just outside and leaves far pixels untouched', () => {
    const img = checker(80, 80), rect = { x: 30, y: 30, width: 20, height: 20 };
    const out = softBlur(img, rect, 12), hard = blur(img, rect, 12);
    const v = (r: RasterImage, x: number, y: number) => r.data[(y * 80 + x) * 4];
    expect(Math.abs(v(out, 40, 40) - v(out, 41, 40))).toBeLessThan(40);
    expect(v(out, 2, 2)).toBe(v(img, 2, 2));
    // One pixel outside: secure keeps the original, soft blends towards the blur.
    expect(v(hard, 29, 40)).toBe(v(img, 29, 40));
    expect(v(out, 29, 40)).not.toBe(v(img, 29, 40));
  });
});

describe('backgrounds (A15)', () => {
  it('dithers deterministically with zero mean and at most ±1 LSB', () => {
    let sum = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const d = dither(x, y); sum += d; expect(Math.abs(d)).toBeLessThanOrEqual(1); expect(dither(x, y)).toBe(d);
    }
    expect(Math.abs(sum / 4096)).toBeLessThan(0.05);
  });
  it('follows the CSS gradient angle', () => {
    const paint = (angle: number) => {
      const c = createCanvas(100, 40), x = c.getContext('2d');
      paintBackground(x as unknown as CanvasRenderingContext2D, 100, 40, { type: 'preset', id: 'tide' }, undefined, angle);
      return x.getImageData(0, 0, 100, 40).data;
    };
    const h = paint(90), v = paint(180);
    // 90deg: left→right, so a column is uniform (±dither); 180deg: top→bottom.
    expect(Math.abs(px(h, 100, 10, 0)[0] - px(h, 100, 10, 39)[0])).toBeLessThanOrEqual(2);
    expect(Math.abs(px(h, 100, 0, 20)[0] - px(h, 100, 99, 20)[0])).toBeGreaterThan(20);
    expect(Math.abs(px(v, 100, 0, 20)[0] - px(v, 100, 99, 20)[0])).toBeLessThanOrEqual(2);
  });
  it('rounds the capture corners with antialiased alpha, symmetric, leaving edges opaque', () => {
    const w = 40, h = 30, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
    roundCorners(rgba, w, h, 8);
    const a = (x: number, y: number) => rgba[(y * w + x) * 4 + 3];
    expect(a(0, 0)).toBe(0);
    expect([a(w - 1, 0), a(0, h - 1), a(w - 1, h - 1)]).toEqual([0, 0, 0]);
    expect(a(20, 0)).toBe(255); expect(a(0, 15)).toBe(255); expect(a(20, 15)).toBe(255);
    expect(a(2, 2)).toBeGreaterThan(0); expect(a(2, 2)).toBeLessThan(255);
  });
  it('validates radius, angle and presentation shadow tuning; legacy stays valid', () => {
    const b = { version: 1, padding: 8, ratio: 'auto', alignment: 'center', fill: { type: 'solid', color: '#123456' } };
    expect(() => validateBackground(b)).not.toThrow();
    expect(() => validateBackground({ ...b, radius: 16, angle: 90 })).not.toThrow();
    for (const bad of [{ radius: 257 }, { radius: -1 }, { radius: 1.5 }, { angle: 360 }, { angle: '90' }])
      expect(() => validateBackground({ ...b, ...bad }), JSON.stringify(bad)).toThrow();
    expect(() => validatePresentationShadowStyle({ opacity: 0.4, blur: 10, offset: 12 })).not.toThrow();
    for (const bad of [{ opacity: 2, blur: 10, offset: 12 }, { opacity: 0.4, blur: 0, offset: 12 }, { opacity: 0.4, blur: 18, offset: 12 },
      { opacity: 0.4, blur: 10, offset: 31 }, { opacity: 0.4, blur: 10 }])
      expect(() => validatePresentationShadowStyle(bad), JSON.stringify(bad)).toThrow();
  });
});

describe('.pshot compatibility of the new fields', () => {
  const file = (document: EditorDocument) => ({ format: 'pshot' as const, version: 1 as const,
    image: { w: 4, h: 4, png: createCanvas(4, 4).toBuffer('image/png').toString('base64') }, document });
  it('round-trips annotation shadow and presentation shadow style; old files unchanged', () => {
    const legacy = file(doc(4, 4, [{ ...base, id: 'r', type: 'rect', x: 0, y: 0, w: 2, h: 2 }]));
    expect(serialize(parse(serialize(legacy)))).toBe(serialize(legacy));
    const premium = file({ ...doc(4, 4, [{ ...base, id: 'r', type: 'rect', x: 0, y: 0, w: 2, h: 2, shadow: false }]),
      presentationShadowStyle: { opacity: 0.4, blur: 10, offset: 12 } });
    expect(parse(serialize(premium)).document).toEqual(premium.document);
    const badShadow = serialize(premium).replace('"shadow":false', '"shadow":"no"');
    expect(() => parse(badShadow)).toThrow();
    const badStyle = serialize(premium).replace('"offset":12', '"offset":99');
    expect(() => parse(badStyle)).toThrow();
  });
});

describe('Konva preview = PNG export (shared painter)', () => {
  const cases: LocalAnnotation[] = [
    { ...base, id: 'arrow', type: 'arrow', style: 'standard', start: { x: 10, y: 60 }, end: { x: 110, y: 20 }, control: { x: 60, y: 40 }, thickness: 6 },
    { ...base, id: 'curved', type: 'arrow', style: 'curved', start: { x: 10, y: 60 }, end: { x: 110, y: 20 }, control: { x: 30, y: 0 } },
    { ...base, id: 'rect', type: 'rect', x: 15, y: 15, w: 70, h: 40, radius: 8 },
    { ...base, id: 'pencil', type: 'pencil', points: [{ x: 10, y: 10 }, { x: 40, y: 50 }, { x: 80, y: 20 }, { x: 110, y: 60 }], smoothing: 0.6, opacity: 0.8 },
    { ...base, id: 'text', type: 'text', x: 10, y: 10, w: 100, h: 40, text: 'Note', style: 'filled', fontSize: 18, fontFamily: 'Geist', align: 'left' },
    { ...base, id: 'counter', type: 'counter', x: 60, y: 40, radius: 16, number: 3 },
  ];
  const transform: Matrix = [0.9, 0.2, -0.15, 1.1, 8, 4];
  it.each(cases)('$id: Konva Shape sceneFunc pixels equal the export compositor', a => {
    const make = vi.spyOn(Util, 'createCanvasElement').mockImplementation(() => Object.assign(createCanvas(140, 90), { style: {} }) as unknown as HTMLCanvasElement);
    try {
      const annotation = { ...a, transform } as LocalAnnotation;
      const scene = new SceneCanvas({ width: 140, height: 90, pixelRatio: 1 });
      const context = scene.getContext();
      context._context.fillStyle = '#FFFFFF'; context._context.fillRect(0, 0, 140, 90);
      // Exactly how Editor.renderAnn builds the node: decomposed transform + sceneFunc.
      const node = new Shape({ ...decompose(transform), sceneFunc: ctx => drawAnnotation(ctx._context, annotation, colors) });
      node.drawScene(scene);
      const preview = context._context.getImageData(0, 0, 140, 90).data;
      const exported = compose(doc(140, 90, [annotation]));
      let worst = 0;
      for (let i = 0; i < preview.length; i++) worst = Math.max(worst, Math.abs(preview[i] - exported[i]));
      // Decomposed vs raw matrix may differ by float rounding only.
      expect(worst).toBeLessThanOrEqual(2);
      node.destroy();
    } finally { make.mockRestore(); }
  });
});
