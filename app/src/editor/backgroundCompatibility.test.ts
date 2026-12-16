import { expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { parse, serialize, type PshotFile } from './model/pshot';
import { createDocument, flip, rotate } from './model/ops';
import { IDENTITY, type Annotation } from './model/types';
import { exportRaster } from './exportRaster';

// V2 compatibility guard, not an invented background schema or geometry policy.
const colors = { light: '#FFFFFF', dark: '#000000' };
const factory = (w: number, h: number) => createCanvas(w, h) as unknown as HTMLCanvasElement;
const output = (file: PshotFile, source: unknown) => exportRaster(
  file.document, source as CanvasImageSource, colors, () => undefined, factory,
);
function fixture(): PshotFile {
  const original = createCanvas(4, 2), ctx = original.getContext('2d');
  ctx.fillStyle = '#FF0000'; ctx.fillRect(0, 0, 2, 2);
  ctx.fillStyle = '#00FF00'; ctx.fillRect(2, 0, 2, 2);
  return {
    format: 'pshot', version: 1,
    image: { w: 4, h: 2, png: original.toBuffer('image/png').toString('base64') },
    document: createDocument({ w: 4, h: 2, ref: 'capture:SYNTH-private-original' }),
  };
}

it('reopens a V1 project without materializing background or changing its exact JSON and RGBA', async () => {
  const legacy = fixture(), json = JSON.stringify(legacy), reopened = parse(json);
  expect(serialize(reopened)).toBe(json);
  expect(Object.hasOwn(reopened.document, 'background')).toBe(false);
  expect(Object.hasOwn(reopened.document, 'sources')).toBe(false);
  const source = await loadImage(`data:image/png;base64,${reopened.image.png}`);
  const raster = output(reopened, source);
  expect([raster.w, raster.h]).toEqual([4, 2]);
  expect(Array.from(raster.rgba)).toEqual([
    255,0,0,255, 255,0,0,255, 0,255,0,255, 0,255,0,255,
    255,0,0,255, 255,0,0,255, 0,255,0,255, 0,255,0,255,
  ]);
  expect(raster).toEqual(output(legacy, source));
  expect(Object.keys(raster)).toEqual(['w', 'h', 'rgba']);
});

it('keeps V1 physical placement and confidential crop through rotation, reflection and codec', async () => {
  const legacy = fixture();
  const document = { ...flip(rotate(legacy.document), 'vertical'), crop: { x: 0, y: 0, w: 2, h: 2 } };
  const file = { ...legacy, document }, reopened = parse(serialize(file));
  const source = await loadImage(`data:image/png;base64,${reopened.image.png}`);
  const raster = output(reopened, source);
  expect([raster.w, raster.h]).toEqual([2, 2]);
  expect(Array.from(raster.rgba)).toEqual([
    0,255,0,255, 0,255,0,255,
    0,255,0,255, 0,255,0,255,
  ]);
  expect(raster).toEqual(output(file, source));
  expect(reopened.image.png).toBe(legacy.image.png);
});

it.each(['blur', 'pixelate'] as const)('retains destructive %s on reopened V1 fractional-crop output only', async kind => {
  const source = createCanvas(32, 16), ctx = source.getContext('2d');
  // Outside crop is solid red; inside is a synthetic high-frequency secret.
  ctx.fillStyle = '#FF0000'; ctx.fillRect(0, 0, 32, 16);
  for (let y = 0; y < 16; y++) for (let x = 8; x < 24; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#FFFFFF' : '#000000'; ctx.fillRect(x, y, 1, 1);
  }
  const maskBase = { id: 'SYNTH-mask', transform: IDENTITY, color: '#000000' as const,
    thickness: 1, opacity: 0, x: 8, y: 0, w: 16, h: 16 };
  const mask: Annotation = kind === 'blur'
    ? { ...maskBase, type: 'blur', mode: 'soft', radius: 8 }
    : { ...maskBase, type: 'pixelate', blockSize: 8, seed: 42 };
  const file: PshotFile = {
    format: 'pshot', version: 1,
    image: { w: 32, h: 16, png: source.toBuffer('image/png').toString('base64') },
    document: { ...createDocument({ w: 32, h: 16, ref: 'capture:SYNTH-private' }),
      annotations: [mask], crop: { x: 8.2, y: 0.2, w: 15.6, h: 15.6 } },
  };
  const reopened = parse(serialize(file));
  const decoded = await loadImage(`data:image/png;base64,${reopened.image.png}`);
  const raster = output(reopened, decoded);
  expect([raster.w, raster.h]).toEqual([14, 14]);
  expect(raster).toEqual(output(file, source));
  expect(raster.rgba).not.toEqual(output({ ...file, document: { ...file.document, annotations: [] } }, source).rgba);
  for (let i = 0; i < raster.rgba.length; i += 4) {
    // Soft blur is now a real Gaussian with a feathered edge (A14): it may borrow the
    // red surround, so only green = blue holds; the secret checkerboard must be gone.
    if (kind === 'pixelate') expect(raster.rgba[i]).toBe(raster.rgba[i + 1]);
    expect(raster.rgba[i + 1]).toBe(raster.rgba[i + 2]);
    expect(raster.rgba[i + 3]).toBe(255);
  }
  for (let y = 0; y < raster.h; y++) for (let x = 1; x < raster.w; x++) {
    const i = (y * raster.w + x) * 4;
    expect(Math.abs(raster.rgba[i + 1] - raster.rgba[i - 3])).toBeLessThan(64);
  }
  expect(Object.keys(raster)).toEqual(['w', 'h', 'rgba']);
  expect(reopened.document.annotations).toEqual([mask]);
  expect(reopened.image.png).toBe(file.image.png);
});
