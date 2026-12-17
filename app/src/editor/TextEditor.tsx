import { useLayoutEffect, useMemo, useRef } from 'react';
import { annotationNodeMatrix } from './annotationTransform';
import { multiply } from './model/ops';
import type { TextAnnotation } from './model/types';
import { fitTextBox as fitNaturalBox, isBoxStyle, layoutText, textFont } from './textDrawing';

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Mesure de largeur dans la police CSS donnée (utiliser textFont : même graisse que le rendu). */
export function measurer(font: string): (text: string) => number {
  measureCtx ??= typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (!measureCtx) {
    const size = Number(/(\d+(?:\.\d+)?)px/u.exec(font)?.[1] ?? 16);
    return text => text.length * size * 0.55;
  }
  const ctx = measureCtx;
  return text => { ctx.font = font; return ctx.measureText(text).width; };
}

/** Cadre qui épouse le texte (création par simple clic) ou s'allonge en hauteur (cadre tracé).
 * Mesure avec la police du rendu (textFont, graisse 600) et les marges du rendu
 * (textBoxMetrics) : le cadre ne tronque jamais le texte ; il ne fait que grandir en hauteur. */
export function fitTextBox(a: TextAnnotation, auto: boolean): TextAnnotation {
  const measure = measurer(textFont(a));
  if (auto) {
    // +1 px : marge d'arrondi entre moteurs de mesure (aperçu, export).
    const natural = fitNaturalBox(a, measure);
    return { ...a, w: natural.w + 1, h: natural.h };
  }
  if (isBoxStyle(a.style)) return { ...a, h: Math.max(a.h, fitNaturalBox(a, measure, a.w).h) };
  const plain = layoutText(a, measure);
  return { ...a, h: Math.max(a.h, Math.ceil(plain.lines.length * plain.lineHeight)) };
}

/**
 * Saisie directe sur l'image (E2). Le canevas continue d'afficher le texte stylé en direct ;
 * cette zone de saisie transparente, posée exactement sur la mise en page du texte
 * (layoutText), apporte curseur, sélection, IME, copier-coller et correcteur natifs.
 */
export function TextEditor({ annotation, zoom, origin, caret, onChange, onDone }: {
  annotation: TextAnnotation; zoom: number; origin: { x: number; y: number }; caret: string;
  onChange: (text: string) => void; onDone: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const layout = useMemo(() => {
    return layoutText(annotation, measurer(textFont(annotation)));
  }, [annotation]);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    if (annotation.text === 'Texte') el.select();
  }, []);
  const m = multiply([zoom, 0, 0, zoom, origin.x, origin.y], annotationNodeMatrix(annotation));
  const clip = layout.clip;
  return (
    <div className="ed-text-editor" style={{ transform: `matrix(${m.join(',')})` }}>
      <div className="ed-text-editor__frame" style={{ width: annotation.w, height: annotation.h, borderWidth: 1.5 / zoom }} />
      <textarea
        ref={ref}
        aria-label="Texte de l’annotation"
        spellCheck
        value={annotation.text}
        onChange={e => onChange(e.target.value)}
        onBlur={onDone}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); onDone(); }
        }}
        style={{
          left: clip.x - annotation.x, top: clip.y - annotation.y, width: Math.max(clip.w, 1),
          height: Math.max(clip.h, layout.lines.length * layout.lineHeight),
          font: layout.font, lineHeight: `${layout.lineHeight}px`, textAlign: annotation.align, caretColor: caret,
        }}
      />
    </div>
  );
}
