import { describe, expect, it, vi } from 'vitest';
import { renderComposite } from './compositeDrawing';
import { IDENTITY, TEXT_STYLES, type Annotation, type EditorDocument, type Matrix, type TextAnnotation } from './model/types';
import { redactPreview } from './privacyPreview';
import { arrowGeometry } from './arrowGeometry';
import { pencilOutline } from './strokeGeometry';
import { highlighterAlpha } from './annotationStyle';
import { layoutText } from './textDrawing';
import { counterFontSize, counterInk } from './counterDrawing';

const colors = { light: '#fefefe', dark: '#010101' };
const base = { id: 'a', transform: IDENTITY, color: '#123456' as const, thickness: 2, opacity: 1 };
const text = (value: string, x = 0): TextAnnotation => ({ ...base, type: 'text', x, y: 0, w: 8, h: 4,
  text: value, style: 'plain', fontSize: 2, fontFamily: 'Geist Variable', align: 'left' });
const documentWith = (annotations: readonly Annotation[]): EditorDocument => ({
  w: 8, h: 4, image: { w: 8, h: 4, ref: 'original', transform: IDENTITY }, crop: null, annotations,
});

type Trace = { name: string; args: unknown[]; matrix: Matrix; alpha: number; ink: string; width: number };
/** Protocol/raster harness, NOT a browser rasterizer or a visual validation.
 * Only drawImage/fillText/putImageData have deterministic byte effects. Real
 * redactPreview is exercised; native Canvas pixels must be checked separately. */
function recordingCanvas() {
  let matrix: Matrix = [2, 0, 0, 2, 9, 8];
  const events: Trace[] = [];
  let bytes = new Uint8ClampedArray(8 * 4 * 4);
  const snapshots: Uint8ClampedArray[] = [];
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
  const ctx: Record<string, any> = {
    globalAlpha: 0.3, globalCompositeOperation: 'xor', filter: 'blur(2px)',
    fillStyle: 'caller', strokeStyle: 'caller', lineWidth: 9, lineCap: 'square', lineJoin: 'bevel',
    shadowBlur: 8, shadowColor: 'caller', shadowOffsetX: 7, shadowOffsetY: 6,
    font: 'caller', textAlign: 'right', textBaseline: 'bottom', direction: 'rtl', lineDashOffset: 4,
  };
  const trace = (name: string, args: unknown[]) => events.push({ name, args, matrix: [...matrix] as Matrix,
    alpha: ctx.globalAlpha, ink: ctx.fillStyle, width: ctx.lineWidth });
  const state = () => Object.fromEntries(Object.entries(ctx).filter(([, value]) => typeof value !== 'function'));
  ctx.save = () => { trace('save', []); stack.push({ matrix, state: state() }); };
  ctx.restore = () => { trace('restore', []); const saved = stack.pop()!; matrix = saved.matrix; Object.assign(ctx, saved.state); };
  ctx.setTransform = (...m: number[]) => { matrix = m as unknown as Matrix; trace('setTransform', m); };
  ctx.getTransform = () => ({ transformPoint: ({x,y}: {x:number;y:number}) => ({x:matrix[0]*x+matrix[2]*y+matrix[4],y:matrix[1]*x+matrix[3]*y+matrix[5]}) });
  for (const name of ['clearRect', 'beginPath', 'rect', 'roundRect', 'quadraticCurveTo', 'arcTo', 'clip', 'moveTo', 'lineTo', 'closePath', 'stroke', 'fill',
    'fillRect', 'strokeRect', 'ellipse', 'arc', 'strokeText', 'setLineDash']) {
    ctx[name] = (...args: unknown[]) => trace(name, args);
  }
  ctx.drawImage = (...args: unknown[]) => { trace('drawImage', args); bytes = (args[0] as { data: Uint8ClampedArray }).data.slice(); };
  ctx.fillText = (value: string, x: number, y: number) => {
    trace('fillText', [value, x, y]);
    const offset = (Math.floor(y) * 8 + Math.floor(x)) * 4;
    if(offset>=0 && offset+4<=bytes.length)bytes.set([value.charCodeAt(0), 19, 27, 255], offset);
  };
  ctx.measureText = (value: string) => ({ width: value.length });
  ctx.getImageData = (...args: unknown[]) => {
    trace('getImageData', args); snapshots.push(bytes.slice());
    return { width: 8, height: 4, data: bytes.slice() };
  };
  ctx.createImageData = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  ctx.putImageData = (image: { data: Uint8ClampedArray }, ...args: unknown[]) => {
    trace('putImageData', [image, ...args]); bytes = image.data.slice();
  };
  return { ctx: ctx as CanvasRenderingContext2D, events, snapshots, state, matrix: () => matrix,
    depth: () => stack.length, bytes: () => bytes };
}
const source = () => ({ data: Uint8ClampedArray.from({ length: 128 }, (_, i) => i % 4 === 3 ? 80 : i) });

describe('renderComposite additional originals',()=>{
 it('paints resolved sources before editable annotations and refuses a missing original',()=>{
  const r=recordingCanvas(), extra=source() as unknown as CanvasImageSource;
  const doc={...documentWith([text('A')]),sources:[{ref:'extra',w:2,h:3,transform:[0,1,-1,0,6,0] as Matrix}]};
  renderComposite(r.ctx,doc,source() as unknown as CanvasImageSource,colors,ref=>ref==='extra'?extra:undefined);
  const draws=r.events.filter(e=>e.name==='drawImage');expect(draws).toHaveLength(2);
  expect(draws[1]).toMatchObject({matrix:[0,1,-1,0,6,0],args:[extra,0,0,2,3]});
  expect(r.events.findIndex(e=>e.name==='fillText')).toBeGreaterThan(r.events.findIndex(e=>e===draws[1]));
  expect(()=>renderComposite(r.ctx,doc,extra,colors)).toThrow(/^Source image absente$/);
 });
});

describe('renderComposite vector tools', () => {
  it('renders counter number and circle under the same affine matrix and opacity', () => {
    const r = recordingCanvas();
    const matrix: Matrix = [2, 0.3, 0.8, -1, 3, 2];
    const annotation: Annotation = { ...base, type: 'counter', x: 3, y: 2, radius: 2, number: 17, transform: matrix, opacity: 0.5 };
    const draw = vi.spyOn(r.ctx, 'fillText');
    draw.mockImplementation(() => {
      expect(r.ctx.textAlign).toBe('center');
      expect(r.ctx.textBaseline).toBe('middle');
      expect(r.ctx.font).toBe(`600 ${counterFontSize(2, 17)}px "Geist Variable"`);
      expect(r.ctx.fillStyle).toBe(counterInk(base.color,0.5,[...source().data]));
      expect(r.ctx.globalAlpha).toBe(1);
      expect(r.matrix()).toEqual(matrix);
    });
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    expect(r.events.find(e => e.name === 'arc')?.args).toEqual([3, 2, 2, 0, Math.PI * 2]);
    expect(r.events.find(e => e.name === 'fill')).toMatchObject({ matrix, alpha: 0.5, ink: base.color });
    expect(draw).toHaveBeenCalledWith('17', 3, 2 + counterFontSize(2, 17) * 0.04);
  });

  it('dims the full document outside the transformed spotlight without erasing source pixels', () => {
    const r = recordingCanvas();
    const matrix: Matrix = [0, 2, -1, 0.4, 6, 1];
    const annotation: Annotation = { ...base, type: 'spotlight', x: 1, y: 1, w: 3, h: 2, transform: matrix,
      opacity: 0.5, dimOpacity: 0.6 };
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    // No offscreen layer in this harness: hard-edged fallback of the same single veil,
    // with the rounded hole (A1) in the spotlight's own matrix.
    const rects = r.events.filter(e => e.name === 'rect');
    expect(rects).toHaveLength(1);
    expect(rects[0]).toMatchObject({ args: [0, 0, 8, 4], matrix: IDENTITY });
    expect(r.events.filter(e => e.name === 'roundRect')).toEqual([expect.objectContaining({ args: [1, 1, 3, 2, 1], matrix })]);
    expect(r.events.find(e => e.name === 'fill')).toMatchObject({ args: ['evenodd'], alpha: 0.3, ink: colors.dark });
    expect(r.events.filter(e => e.name === 'clearRect')).toHaveLength(1);
  });

  it.each(['standard', 'curved', 'double', 'thin'] as const)('draws %s arrow from shared local geometry: one path, one paint', style => {
    const r = recordingCanvas();
    const annotation = { ...base, type: 'arrow' as const, style, transform: [-1, 0.2, 0.3, 2, 4, 1] as Matrix,
      opacity: 0.6, start: { x: 1, y: 2 }, end: { x: 7, y: 3 }, control: { x: 3, y: 0 } };
    const geometry = arrowGeometry(annotation);
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    const expected = geometry.outline.length ? geometry.outline.slice(1) : geometry.strokes.flatMap(s => s.slice(1));
    expect(r.events.filter(e => e.name === 'lineTo').map(e => e.args)).toEqual(expected.map(p => [p.x, p.y]));
    // Filled styles: ONE fill (one shadow) plus a shadowless corner-softening stroke; thin: ONE stroke.
    expect(r.events.filter(e => e.name === 'fill')).toHaveLength(geometry.outline.length ? 1 : 0);
    expect(r.events.filter(e => e.name === 'stroke')).toHaveLength(1);
    for (const e of r.events.filter(e => ['stroke', 'fill'].includes(e.name))) {
      expect(e).toMatchObject({ matrix: annotation.transform, alpha: 0.6, ink: base.color });
    }
    if (style === 'thin') expect(r.events.find(e => e.name === 'stroke')).toMatchObject({ width: geometry.strokeWidth });
  });

  it('draws pencil as ONE filled, smoothed, variable-width outline', () => {
    const r = recordingCanvas();
    const points = [{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 6, y: 0 }];
    const annotation: Annotation = { ...base, type: 'pencil', points, smoothing: 1, thickness: 7, opacity: 0.35 };
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    const outline = pencilOutline(points, 7, 1);
    expect(r.events.filter(e => e.name === 'lineTo').map(e => e.args)).toEqual(outline.slice(1).map(p => [p.x, p.y]));
    expect(r.events.filter(e => e.name === 'fill')).toEqual([expect.objectContaining({ alpha: 0.35, ink: base.color })]);
    expect(r.events.filter(e => e.name === 'stroke')).toHaveLength(0);
    expect(r.events.filter(e => e.name === 'getImageData')).toHaveLength(0);
  });

  it('draws highlighter as one multiplied stroke with flat ends (A13)', () => {
    const r = recordingCanvas();
    const points = [{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 6, y: 0 }];
    const annotation: Annotation = { ...base, type: 'highlighter', points, autoSize: true, thickness: 7, opacity: 0.35 };
    const stroke = vi.spyOn(r.ctx, 'stroke');
    stroke.mockImplementation(() => {
      expect(r.ctx.lineCap).toBe('butt');
      expect(r.ctx.lineJoin).toBe('round');
      expect(r.ctx.lineWidth).toBe(7);
      expect(r.ctx.globalAlpha).toBeCloseTo(highlighterAlpha(0.35), 12);
      expect(r.ctx.globalCompositeOperation).toBe('multiply');
    });
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    expect(r.events.filter(e => e.name === 'lineTo').map(e => e.args)).toEqual(points.slice(1).map(p => [p.x, p.y]));
    expect(stroke).toHaveBeenCalledOnce();
  });

  it('renders a one-point highlighter as a flat dot and skips empty strokes', () => {
    const r = recordingCanvas();
    renderComposite(r.ctx, documentWith([
      { ...base, type: 'pencil', points: [], smoothing: 1 },
      { ...base, type: 'highlighter', points: [{ x: 3, y: 2 }], autoSize: false, thickness: 6 },
    ]), source() as unknown as CanvasImageSource, colors);
    expect(r.events.filter(e => e.name === 'stroke')).toHaveLength(0);
    expect(r.events.find(e => e.name === 'rect')?.args).toEqual([1.5, -1, 3, 6]);
    expect(r.events.filter(e => e.name === 'fill')).toHaveLength(1);
  });

  it.each(['rect', 'rectFill', 'ellipse', 'line'] as const)('renders %s in its affine local frame with opacity and thickness', type => {
    const r = recordingCanvas();
    const matrix: Matrix = [-1, 0.4, 0.6, 2, 5, 3];
    const annotation: Annotation = type === 'line'
      ? { ...base, type, transform: matrix, opacity: 0.25, start: { x: 2, y: 3 }, end: { x: 6, y: 7 } }
      : { ...base, type, transform: matrix, opacity: 0.25, x: 2, y: 3, w: 4, h: 6 };
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    const paint = r.events.filter(e => ['stroke', 'fill'].includes(e.name));
    expect(paint).toHaveLength(1);
    expect(paint[0]).toMatchObject({ name: type === 'rectFill' ? 'fill' : 'stroke', matrix, alpha: 0.25, width: 2, ink: base.color });
    if (type === 'line') {
      expect(r.events.find(e => e.name === 'moveTo')?.args).toEqual([2, 3]);
      expect(r.events.find(e => e.name === 'lineTo')?.args).toEqual([6, 7]);
    } else if (type === 'ellipse') {
      expect(r.events.find(e => e.name === 'ellipse')?.args).toEqual([4, 6, 2, 3, 0, 0, Math.PI * 2]);
    } else expect(r.events.find(e => e.name === 'rect')?.args).toEqual([2, 3, 4, 6]);
    expect(r.depth()).toBe(0);
  });
});

describe('renderComposite context contract', () => {
  it('neutralizes caller effects for the source and restores all state without resizing/cropping', () => {
    const r = recordingCanvas();
    const initial = r.state();
    const originalMatrix = r.matrix();
    const doc = { ...documentWith([]), image: { ...documentWith([]).image, transform: [-1, 0.2, 0.4, 2, 7, 1] as Matrix },
      crop: { x: 2, y: 1, w: 3, h: 2 } };
    const draw = vi.spyOn(r.ctx, 'drawImage').mockImplementation(() => {
      expect(r.ctx.filter).toBe('none');
      expect(r.ctx.shadowBlur).toBe(0);
      expect(r.ctx.shadowOffsetX).toBe(0);
      expect(r.ctx.shadowOffsetY).toBe(0);
      expect(r.ctx.globalAlpha).toBe(1);
      expect(r.ctx.globalCompositeOperation).toBe('source-over');
      expect(r.matrix()).toEqual(doc.image.transform);
    });
    renderComposite(r.ctx, doc, source() as unknown as CanvasImageSource, colors);
    expect(draw).toHaveBeenCalledWith(expect.anything(), 0, 0, 8, 4);
    expect(r.state()).toEqual(initial);
    expect(r.matrix()).toEqual(originalMatrix);
    expect(r.depth()).toBe(0);
    expect(r.events.filter(e => e.name === 'clip')).toHaveLength(0);
    expect(r.events.find(e => e.name === 'clearRect')?.args).toEqual([0, 0, 8, 4]);
  });

  it.each(TEXT_STYLES)('uses real drawText for %s with local position, opacity and full affine matrix once', style => {
    const r = recordingCanvas();
    const matrix: Matrix = [-2, 0.3, 0.7, 4, 15, 8];
    const annotation = { ...text('Hi', 2), style, transform: matrix, opacity: 0.4 };
    renderComposite(r.ctx, documentWith([annotation]), source() as unknown as CanvasImageSource, colors);
    const event = r.events.find(e => e.name === 'fillText')!;
    expect(event.matrix).toEqual(matrix);
    expect(event.alpha).toBe(0.4);
    const line = layoutText(annotation, value=>value.length).lines[0];
    expect(event.args).toEqual([line.text, line.x, line.y]);
    expect(r.events.filter(e => e.name === 'setTransform' && e.args.join() === matrix.join())).toHaveLength(1);
    expect(r.depth()).toBe(0);
  });

  it.each(['drawImage', 'fillText', 'getImageData', 'putImageData'] as const)('restores nested state if %s throws', method => {
    const r = recordingCanvas();
    const initial = r.state();
    const initialMatrix = r.matrix();
    const failure = new Error('canvas failure');
    vi.spyOn(r.ctx, method).mockImplementation(() => { throw failure; });
    const mask: Annotation = { ...base, type: 'blur', x: 0, y: 0, w: 4, h: 4, radius: 12, mode: 'secure' };
    expect(() => renderComposite(r.ctx, documentWith([text('Hi'), mask]), source() as unknown as CanvasImageSource, colors)).toThrow(failure);
    expect(r.depth()).toBe(0);
    expect(r.state()).toEqual(initial);
    expect(r.matrix()).toEqual(initialMatrix);
  });
});

describe('renderComposite ordered privacy', () => {
  it('keeps every tool in array order instead of partitioning vector and privacy passes', () => {
    const r = recordingCanvas();
    const box = { ...base, x: 1, y: 1, w: 3, h: 2 };
    const points = [{ x: 1, y: 1 }, { x: 2, y: 2 }];
    const annotations: Annotation[] = [
      { ...box, type: 'rect' },
      { ...box, type: 'rectFill' },
      { ...base, type: 'line', start: points[0], end: points[1] },
      { ...box, type: 'ellipse' },
      { ...base, type: 'arrow', start: points[0], end: points[1], control: points[0], style: 'double' },
      { ...base, type: 'pencil', points, smoothing: 0.5 },
      { ...box, type: 'blur', radius: 12, mode: 'secure' },
      { ...base, type: 'highlighter', points, autoSize: false },
      { ...base, type: 'counter', x: 2, y: 2, radius: 1, number: 3 },
      { ...box, type: 'spotlight', dimOpacity: 0.5 },
      { ...box, type: 'pixelate', blockSize: 2, seed: 19 },
      text('TOP'),
    ];
    renderComposite(r.ctx, documentWith(annotations), source() as unknown as CanvasImageSource, colors);
    expect(r.events.filter(e => ['drawImage', 'stroke', 'fill', 'fillText', 'getImageData', 'putImageData'].includes(e.name)).map(e => e.name)).toEqual([
      // arrow: one outline fill + corner stroke; pencil: one outline fill; opaque counter:
      // no backdrop read, badge fill + ring stroke + numeral; spotlight: one veil fill.
      'drawImage', 'stroke', 'fill', 'stroke', 'stroke', 'fill', 'stroke', 'fill',
      'getImageData', 'putImageData', 'stroke', 'fill', 'stroke', 'fillText', 'fill', 'getImageData', 'putImageData', 'fillText',
    ]);
  });

  it('feeds each successive transformed mask the previous composite, preserving input objects', () => {
    const r = recordingCanvas();
    const masks: Annotation[] = [
      { ...base, type: 'pixelate', x: 0, y: 0, w: 3, h: 3, blockSize: 3, seed: 123,
        transform: [-1, 0.2, 0.3, 1, 4, 0] },
      { ...base, type: 'blur', x: 0, y: 0, w: 8, h: 4, radius: 18, mode: 'soft' },
    ];
    const doc = documentWith([text('FIRST'), masks[0], text('MID', 4), masks[1], text('LAST', 6)]);
    const before = JSON.stringify(doc);
    const original = source();
    const inputBytes = original.data.slice();
    renderComposite(r.ctx, doc, original as unknown as CanvasImageSource, colors);
    const puts = r.events.filter(e => e.name === 'putImageData');
    expect(puts).toHaveLength(2);
    for (let i = 0; i < masks.length; i++) {
      expect((puts[i].args[0] as ImageData).data).toEqual(redactPreview({ width: 8, height: 4, data: r.snapshots[i] }, [masks[i]]).data);
    }
    const previous = (puts[0].args[0] as ImageData).data.slice();
    previous.set(['M'.charCodeAt(0), 19, 27, 255], 4 * 4);
    expect(r.snapshots[1]).toEqual(previous);
    expect(r.bytes()[6 * 4]).toBe('L'.charCodeAt(0));
    expect(original.data).toEqual(inputBytes);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('restores context when the real privacy algorithm rejects invalid parameters', () => {
    const r = recordingCanvas();
    const initial = r.state();
    const matrix = r.matrix();
    const invalid: Annotation = { ...base, type: 'pixelate', x: 0, y: 0, w: 4, h: 4, blockSize: 0, seed: 42 };
    expect(() => renderComposite(r.ctx, documentWith([invalid]), source() as unknown as CanvasImageSource, colors)).toThrow(RangeError);
    expect(r.depth()).toBe(0);
    expect(r.state()).toEqual(initial);
    expect(r.matrix()).toEqual(matrix);
    expect(r.events.filter(e => e.name === 'putImageData')).toHaveLength(0);
  });

  it.each(['blur', 'pixelate'] as const)('%s reads previous text, replaces RGBA, then draws subsequent text', type => {
    const mask: Annotation = type === 'blur'
      ? { ...base, type, x: 0, y: 0, w: 4, h: 4, radius: 12, mode: 'secure', opacity: 0.1 }
      : { ...base, type, x: 0, y: 0, w: 4, h: 4, blockSize: 4, seed: 42, opacity: 0.1 };
    const r = recordingCanvas();
    const original = source();
    renderComposite(r.ctx, documentWith([text('SECRET'), mask, text('AFTER', 5)]), original as unknown as CanvasImageSource, colors);
    const significant = r.events.filter(e => ['drawImage', 'fillText', 'getImageData', 'putImageData'].includes(e.name));
    expect(significant.map(e => e.name)).toEqual(['drawImage', 'fillText', 'getImageData', 'putImageData', 'fillText']);
    expect(r.snapshots[0][0]).toBe('S'.charCodeAt(0));
    const expected = redactPreview({ width: 8, height: 4, data: r.snapshots[0] }, [mask]);
    const replacement = significant[3].args[0] as ImageData;
    expect(replacement.data).toEqual(expected.data);
    expect(replacement.data).not.toEqual(redactPreview({ width: 8, height: 4, data: original.data }, [mask]).data);
    expect(significant[3].matrix).toEqual(IDENTITY);
    expect(significant[3].args.slice(1)).toEqual([0, 0]);
    // putImageData replaces alpha as well as color; no translucent overlay above secret pixels.
    expect(r.bytes().slice(0, 4)).toEqual(expected.data.slice(0, 4));
    expect(r.bytes()[5 * 4]).toBe('A'.charCodeAt(0));
    expect(r.depth()).toBe(0);
  });
});
