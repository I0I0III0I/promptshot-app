import { describe, expect, it } from 'vitest';
import { drawText, layoutText } from './textDrawing';
import { IDENTITY, TEXT_STYLES, type TextAnnotation } from './model/types';

const annotation = (patch: Partial<TextAnnotation> = {}): TextAnnotation => ({
  id: 'text', type: 'text', transform: IDENTITY, color: '#123456', thickness: 2,
  opacity: 0.6, x: 10, y: 20, w: 50, h: 100, text: 'hello world', style: 'plain',
  fontSize: 10, fontFamily: 'Geist Variable', align: 'left', ...patch,
});
const measure = (text: string) => Array.from(text).length * 10;

// Recording Canvas boundary: actual rasterization/fonts are deliberately not mocked as pixels.
function canvas() {
  type State = Record<string, unknown>;
  const state: State = {
    globalAlpha: 0.5, font: 'original', fillStyle: 'original fill', strokeStyle: 'original stroke',
    textAlign: 'right', textBaseline: 'alphabetic', direction: 'rtl', lineWidth: 9,
    shadowColor: 'old shadow', shadowBlur: 8, shadowOffsetX: 3, shadowOffsetY: 4,
  };
  const original = { ...state };
  const stack: State[] = [];
  const calls: { method: string; args: unknown[]; state: State }[] = [];
  const methods: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ['save', 'restore', 'beginPath', 'rect', 'clip', 'fillRect', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke', 'fillText', 'strokeText', 'measureText']) {
    methods[method] = (...args) => {
      calls.push({ method, args, state: { ...state } });
      if (method === 'save') stack.push({ ...state });
      if (method === 'restore') Object.assign(state, stack.pop());
      if (method === 'measureText') return { width: measure(args[0] as string) };
    };
  }
  const ctx = new Proxy(state, {
    get: (target, key: string) => target[key] ?? methods[key],
    set: (target, key: string, value) => { target[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, state, original };
}
const inks = { light: '#fafafa', dark: '#101010' };

describe('drawText', () => {
  it.each(TEXT_STYLES)('dispatches %s without leaking state or changing local geometry', style => {
    const { ctx, calls, state, original } = canvas();
    const input = Object.freeze(annotation({ style, text: 'hello\nworld', transform: [2, 0, 0, 2, 90, 100] }));
    drawText(ctx, input, inks);
    expect(state).toEqual(original);
    expect(calls[0].method).toBe('save');
    expect(calls.at(-1)?.method).toBe('restore');
    const glyphs = calls.filter(c => c.method === 'fillText');
    const expectedLayout = layoutText(input, measure);
    expect(glyphs.map(c => c.args)).toEqual(expectedLayout.lines.map(l => [l.text,l.x,l.y]));
    expect(glyphs.every(c => c.state.globalAlpha === 0.3 && c.state.textBaseline === 'top')).toBe(true);
    expect(glyphs.every(c => c.state.textAlign === 'left' && c.state.direction === 'ltr')).toBe(true);
    expect(calls.filter(c => c.method === 'strokeText')).toHaveLength(style === 'outlined' ? expectedLayout.lines.length : 0);
    expect(calls.filter(c => c.method === 'fillRect')).toHaveLength(style === 'filled' ? 1 : 0);
    expect(calls.filter(c => c.method === 'fill')).toHaveLength(['banner', 'speech'].includes(style) ? 1 : 0);
    expect(glyphs[0].state.font).toBe(style === 'mono' ? '10px "Geist Mono Variable"' : '10px "Geist Variable"');
    if (style === 'shadow') {
      expect(glyphs[0].state.shadowColor).toBe(inks.dark);
      expect(glyphs[0].state.shadowBlur).toBeGreaterThan(0);
    } else expect(glyphs[0].state.shadowBlur).toBe(0);
    for (const call of calls.filter(c => ['fillText', 'strokeText', 'fillRect', 'fill'].includes(c.method))) {
      expect([input.color, inks.light, inks.dark]).toContain(call.state.fillStyle);
    }
    expect(calls.findIndex(c => c.method === 'clip')).toBeLessThan(calls.findIndex(c => c.method === 'fillText'));
    expect(calls.find(c => c.method === 'rect')?.args).toEqual([10, 20, 50, 100]);
    expect(calls.find(c => c.method === 'measureText')?.state.font).toBe(glyphs[0].state.font);
  });

  it.each(['filled', 'banner', 'speech'] as const)('keeps %s readable on a light annotation color using caller dark ink', style => {
    const { ctx, calls } = canvas();
    drawText(ctx, annotation({ style, color: '#ffffff', text: 'a' }), inks);
    expect(calls.find(c => c.method === 'fillText')?.state.fillStyle).toBe(inks.dark);
    const background = calls.find(c => c.method === 'fillRect' || c.method === 'fill');
    expect(background?.state.fillStyle).toBe('#ffffff');
  });

  it('clips overflow without compressing text or truncating the model', () => {
    const { ctx, calls } = canvas();
    const input = annotation({ h: 4, text: 'a\nb\nc', align: 'right' });
    drawText(ctx, input, inks);
    expect(calls.filter(c => c.method === 'fillText').map(c => c.args)).toEqual([
      ['a', 60, 20], ['b', 60, 32], ['c', 60, 44],
    ]);
    expect(calls.find(c => c.method === 'rect')?.args).toEqual([10, 20, 50, 4]);
    expect(input.text).toBe('a\nb\nc');
  });

  it('restores state even if measuring throws', () => {
    const { ctx, state, original, calls } = canvas();
    ctx.measureText = () => { throw new Error('measurement failed'); };
    const before = { ...state };
    expect(() => drawText(ctx, annotation(), inks)).toThrow('measurement failed');
    expect(state).toEqual(before);
    expect(state.font).toBe(original.font);
    expect(calls.at(-1)?.method).toBe('restore');
  });
});

describe('layoutText', () => {
  it('wraps at word boundaries without dropping supplied spaces or text', () => {
    const input = annotation({ w: 60 });
    const result = layoutText(input, measure);
    expect(result.lines.map(line => line.text)).toEqual(['hello ', 'world']);
    expect(result.lines.map(line => line.text).join('')).toBe(input.text);
    expect(result.lines.map(line => [line.x, line.y])).toEqual([[10, 20], [10, 32]]);
    expect(result.font).toBe('10px "Geist Variable"');
    expect(result.lineHeight).toBe(12);
    expect(input.text).toBe('hello world');
  });

  it('retains explicit blank lines, trailing newline and CRLF without mutating source', () => {
    const input = annotation({ text: ' a\n\nb\r\n', w: 100 });
    expect(layoutText(input, measure).lines.map(line => line.text)).toEqual([' a', '', 'b', '']);
    expect(input.text).toBe(' a\n\nb\r\n');
  });

  it('wraps long words and keeps Unicode grapheme clusters intact', () => {
    expect(layoutText(annotation({ text: 'abcdef', w: 20 }), measure).lines.map(l => l.text))
      .toEqual(['ab', 'cd', 'ef']);
    const text = '👩‍💻é🇫🇷';
    expect(layoutText(annotation({ text, w: 1 }), measure).lines.map(l => l.text))
      .toEqual(['👩‍💻', 'é', '🇫🇷']);
  });

  it.each([['left', 10], ['center', 35], ['right', 60]] as const)(
    'positions %s alignment at the corresponding box anchor', (align, x) => {
      const result = layoutText(annotation({ text: 'a\nb', align }), measure);
      expect(result.lines.map(l => l.x)).toEqual([x, x]);
    },
  );

  it('keeps overflowing lines in layout and provides a clip rectangle instead of ellipsis', () => {
    const result = layoutText(annotation({ text: 'a\nb\nc', h: 5 }), measure);
    expect(result.lines.map(l => l.text)).toEqual(['a', 'b', 'c']);
    expect(result.clip).toEqual({ x: 10, y: 20, w: 50, h: 5 });
  });

  it('uses the supplied family except for the monospace preset', () => {
    expect(layoutText(annotation({ fontFamily: 'Custom Local' }), measure).font).toBe('10px "Custom Local"');
    expect(layoutText(annotation({ style: 'mono' }), measure).font).toBe('10px "Geist Mono Variable"');
  });

  it('terminates for zero-size boxes and keeps empty text as an empty line', () => {
    expect(layoutText(annotation({ text: '', w: 0, h: 0 }), measure).lines.map(l => l.text)).toEqual(['']);
    expect(layoutText(annotation({ text: 'ab', w: 0 }), measure).lines.map(l => l.text)).toEqual(['a', 'b']);
  });
});
