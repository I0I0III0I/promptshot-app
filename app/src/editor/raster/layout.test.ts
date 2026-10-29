import { describe, expect, it } from 'vitest';
import { combine, resize, type RasterImage } from './index';

const rgba = (width: number, height: number, data: number[]): RasterImage => ({ width, height, data: new Uint8ClampedArray(data) });
const red = rgba(1, 1, [255, 0, 0, 255]);
const blue = rgba(1, 2, [0, 0, 255, 255, 0, 255, 0, 128]);

describe('resize by area coverage', () => {
  it('averages all RGBA pixels on reduction', () => {
    expect(resize(rgba(2, 2, [0, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255, 252, 0, 0, 255]), 1, 1))
      .toEqual(rgba(1, 1, [138, 0, 0, 255]));
  });
  it('weights fractional source coverage exactly', () => {
    expect(resize(rgba(3, 1, [0, 0, 0, 255, 90, 0, 0, 255, 240, 0, 0, 255]), 2, 1))
      .toEqual(rgba(2, 1, [30, 0, 0, 255, 190, 0, 0, 255]));
  });
  it('enlarges exact integer blocks and detaches identity', () => {
    expect(resize(red, 2, 2)).toEqual(rgba(2, 2, Array(4).fill([255, 0, 0, 255]).flat()));
    const out = resize(blue, 1, 2);
    expect(out).toEqual(blue); expect(out.data).not.toBe(blue.data);
  });
  it('uses premultiplied alpha, discarding hidden RGB rather than bleeding it', () => {
    expect(resize(rgba(2, 1, [255, 0, 0, 255, 0, 0, 255, 0]), 1, 1)).toEqual(rgba(1, 1, [255, 0, 0, 128]));
    expect(resize(rgba(2, 1, [42, 53, 64, 0, 10, 20, 30, 0]), 1, 1)).toEqual(rgba(1, 1, [0, 0, 0, 0]));
  });
  it('rejects invalid dimensions', () => {
    for (const v of [0, -1, 0.5, Infinity, NaN]) expect(() => resize(red, v, 1)).toThrow(RangeError);
  });
});

describe('combine with transparent background', () => {
  it('places horizontal images and gap pixel by pixel', () => {
    expect(combine([red, blue], 'horizontal', 1, 'start')).toEqual(rgba(3, 2, [255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 128]));
    expect(combine([red, blue], 'horizontal', 0, 'end')).toEqual(rgba(2, 2, [0, 0, 0, 0, 0, 0, 255, 255, 255, 0, 0, 255, 0, 255, 0, 128]));
  });
  it('places vertical images with center rounding toward start', () => {
    const wide = rgba(4, 1, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    expect(combine([wide, red], 'vertical', 1, 'center')).toEqual(rgba(4, 3, [...wide.data, ...Array(16).fill(0), 0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0]));
    expect(combine([wide, red], 'vertical', 0, 'end')).toEqual(rgba(4, 2, [...wide.data, ...Array(12).fill(0), ...red.data]));
  });
  it('detaches single images and rejects empty lists, bad gaps and options', () => {
    expect(combine([blue], 'vertical', 5, 'start')).toEqual(blue);
    expect(combine([blue], 'vertical', 5, 'start').data).not.toBe(blue.data);
    expect(() => combine([], 'vertical', 0, 'start')).toThrow(RangeError);
    for (const gap of [-1, 0.5, NaN]) expect(() => combine([red], 'vertical', gap, 'start')).toThrow(RangeError);
    expect(() => combine([red], 'diagonal' as 'vertical', 0, 'start')).toThrow(RangeError);
    expect(() => combine([red], 'vertical', 0, 'left' as 'start')).toThrow(RangeError);
  });
});
