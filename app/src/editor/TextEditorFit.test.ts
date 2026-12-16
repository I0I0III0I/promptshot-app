import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { IDENTITY, type TextAnnotation } from './model/types';
import { layoutText, textFont } from './textDrawing';

/** Moteur de mesure factice sensible à la graisse : un glyphe 600 est plus large qu'un 400,
 * comme dans Geist. Le rendu (drawText) mesure toujours en 600. */
const fakeContext = {
  font: '',
  measureText(text: string) {
    const bold = /^600 /u.test(this.font);
    const size = Number(/(\d+(?:\.\d+)?)px/u.exec(this.font)?.[1] ?? 16);
    return { width: Array.from(text).length * size * (bold ? 0.62 : 0.5) };
  },
};
const renderMeasure = (a: TextAnnotation) => (text: string) => { fakeContext.font = textFont(a); return fakeContext.measureText(text).width; };

const annotation = (patch: Partial<TextAnnotation> = {}): TextAnnotation => ({
  id: 't', type: 'text', transform: IDENTITY, color: '#FF4B3E', thickness: 2, opacity: 1,
  x: 0, y: 0, w: 32, h: 38, text: 'Nouveau filtre', style: 'plain', fontSize: 32,
  fontFamily: 'Geist Variable', align: 'left', ...patch,
});

let fit: typeof import('./TextEditor').fitTextBox;
beforeAll(async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => fakeContext }) });
  ({ fitTextBox: fit } = await import('./TextEditor'));
});
afterAll(() => { vi.unstubAllGlobals(); });

describe('cadre de texte mesuré avec la police du rendu (graisse 600)', () => {
  it('un texte créé par clic tient sur une seule ligne, sans troncature', () => {
    for (const style of ['plain', 'shadow', 'outlined', 'filled', 'banner', 'speech'] as const) {
      const a = fit(annotation({ style }), true);
      const layout = layoutText(a, renderMeasure(a));
      expect(layout.lines.map(l => l.text), style).toEqual(['Nouveau filtre']);
      expect(layout.fontSize, style).toBe(32);
      if (!layout.box) expect(layout.lines.length * layout.lineHeight).toBeLessThanOrEqual(a.h);
    }
  });

  it('un cadre tracé trop bas grandit en hauteur pour contenir toutes les lignes', () => {
    for (const style of ['plain', 'filled', 'speech'] as const) {
      const a = fit(annotation({ style, w: 260, h: 40, text: 'Bloc tracé long texte qui passe à la ligne' }), false);
      const layout = layoutText(a, renderMeasure(a));
      expect(layout.lines.length, style).toBeGreaterThan(1);
      expect(layout.fontSize, style).toBe(32);
      if (!layout.box) expect(layout.lines.length * layout.lineHeight).toBeLessThanOrEqual(a.h);
    }
  });

  it('la police mesurée, la zone de saisie et le rendu sont la même chaîne CSS', () => {
    const a = annotation();
    expect(textFont(a)).toBe('600 32px "Geist Variable"');
    expect(layoutText(a, renderMeasure(a)).font).toBe(textFont(a));
  });
});
