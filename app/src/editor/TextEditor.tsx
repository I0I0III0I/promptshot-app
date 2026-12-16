import { useLayoutEffect, useMemo, useRef } from 'react';
import { annotationNodeMatrix } from './annotationTransform';
import { multiply } from './model/ops';
import type { TextAnnotation } from './model/types';
import { layoutText } from './textDrawing';

let measureCtx: CanvasRenderingContext2D | null | undefined;
export function measurer(font: string): (text: string) => number {
  measureCtx ??= typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (!measureCtx) return text => text.length * (parseFloat(font) || 16) * 0.55;
  const ctx = measureCtx;
  return text => { ctx.font = font; return ctx.measureText(text).width; };
}

/** Cadre qui épouse le texte (création par simple clic) ou s'allonge en hauteur (cadre tracé). */
export function fitTextBox(a: TextAnnotation, auto: boolean): TextAnnotation {
  const family = a.style === 'mono' ? 'Geist Mono Variable' : a.fontFamily;
  const measure = measurer(`${a.fontSize}px ${JSON.stringify(family)}`);
  const framed = a.style === 'banner' || a.style === 'speech';
  const padX = framed ? a.fontSize * (a.style === 'banner' ? 1.4 : 0.6) : a.fontSize * 0.1;
  const padY = framed ? a.fontSize * (a.style === 'speech' ? 1.1 : 0.5) : 0;
  const lines = (a.text || ' ').split(/\r\n|[\r\n]/u);
  if (auto) {
    const w = Math.max(a.fontSize, ...lines.map(l => measure(l))) + padX;
    return { ...a, w: Math.ceil(w), h: Math.ceil(lines.length * a.fontSize * 1.2 + padY) };
  }
  const plain = layoutText({ ...a, style: 'plain', w: Math.max(1, a.w - padX) }, measure);
  return { ...a, h: Math.max(a.h, Math.ceil(plain.lines.length * plain.lineHeight + padY)) };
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
    const family = annotation.style === 'mono' ? 'Geist Mono Variable' : annotation.fontFamily;
    return layoutText(annotation, measurer(`${annotation.fontSize}px ${JSON.stringify(family)}`));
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
