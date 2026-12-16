import { describe, expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { renderComposite } from './compositeDrawing';
import { exportRaster } from './exportRaster';
import { IDENTITY, type ArrowAnnotation, type EditorDocument } from './model/types';

const colors = { light: '#ffffff', dark: '#000000' };
const factory = (w: number, h: number) => createCanvas(w, h) as unknown as HTMLCanvasElement;
const arrow = (style: ArrowAnnotation['style']): ArrowAnnotation => ({
  id: 'a', type: 'arrow', transform: IDENTITY, color: '#ff0000', opacity: 1,
  thickness: 32, style, start: { x: 160, y: 160 }, end: { x: 480, y: 160 }, control: { x: 320, y: 160 }, shadow: false,
});
describe('thick arrow feedback — real offline Canvas raster', () => {
  it.each(['standard', 'curved', 'double'] as const)('%s has a triangular tip, not an exposed rectangular shaft', style => {
    const a = arrow(style);
    const doc: EditorDocument = { w: 640, h: 320, image: { w: 640, h: 320, ref: 'blank', transform: IDENTITY }, crop: null, annotations: [a] };
    const source = factory(640, 320), canvas = factory(640, 320);
    renderComposite(canvas.getContext('2d')!, doc, source, colors);
    const raster = canvas.getContext('2d')!.getImageData(0, 0, 640, 320).data;
    const alpha = (x: number, y: number) => raster[(y * 640 + x) * 4 + 3];
    // Independent triangle oracle: at 2 px behind the tip its half width is 1 px.
    expect(alpha(478, 165), 'shaft must not leak outside the tapered head').toBe(0);
    expect(alpha(470, 160), 'head remains filled').toBe(255);
    expect(alpha(320, 160), 'shaft keeps its real thickness').toBe(255);
    if (style === 'double') expect(alpha(161, 165), 'start head must taper too').toBe(0);
    const exported = exportRaster(doc, source, colors, () => undefined, factory);
    expect(exported.rgba).toEqual(raster);
  });
  it('thin draws an open chevron whose arms reach back from the tip', () => {
    const a = arrow('thin');
    const doc: EditorDocument = { w: 640, h: 320, image: { w: 640, h: 320, ref: 'blank', transform: IDENTITY }, crop: null, annotations: [a] };
    const source = factory(640, 320), canvas = factory(640, 320);
    renderComposite(canvas.getContext('2d')!, doc, source, colors);
    const raster = canvas.getContext('2d')!.getImageData(0, 0, 640, 320).data;
    const alpha = (x: number, y: number) => raster[(y * 640 + x) * 4 + 3];
    expect(alpha(470, 160), 'shaft reaches the tip').toBe(255);
    expect(alpha(440, 160 - 20), 'upper arm').toBeGreaterThan(200);
    expect(alpha(440, 160 + 20), 'lower arm').toBeGreaterThan(200);
    expect(alpha(470, 175), 'open between the arms').toBe(0);
  });
});
