import { createDocument, addAnnotation } from './ops';
import { IDENTITY, type Annotation, type EditorDocument } from './types';
export const annotations: readonly Annotation[] = [
  ...(['rect', 'rectFill', 'ellipse', 'spotlight', 'blur', 'pixelate'] as const).map(type => ({ id: type, type, transform: IDENTITY, color: '#FF0000', thickness: 2, opacity: 1, x: 10, y: 20, w: 30, h: 40,
    ...(type === 'blur' ? { radius: 8, mode: 'secure' as const } : {}),
    ...(type === 'pixelate' ? { blockSize: 8, seed: 42 } : {}),
    ...(type === 'spotlight' ? { dimOpacity: 0.6 } : {}),
  })) as Annotation[],
  { id: 'line', type: 'line', transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, start: { x: 5, y: 8 }, end: { x: 80, y: 90 } },
  ...(['standard', 'curved', 'double', 'thin'] as const).map<Annotation>(style => ({ id: style, type: 'arrow' as const, transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, start: { x: 5, y: 8 }, end: { x: 80, y: 90 }, style, control: { x: 25, y: 2 } })),
  { id: 'pencil', type: 'pencil', transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], smoothing: 0.5 },
  { id: 'highlighter', type: 'highlighter', transform: IDENTITY, color: '#123456', thickness: 12, opacity: 0.4, points: [{ x: 1, y: 2 }], autoSize: true },
  ...(['plain', 'filled', 'outlined', 'shadow', 'banner', 'speech', 'mono'] as const).map<Annotation>(style => ({ id: style, type: 'text' as const, transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, x: 10, y: 20, w: 100, h: 30, text: 'Éditable 👋', style, fontSize: 18, fontFamily: 'Geist', align: 'left' as const })),
  { id: 'counter', type: 'counter', transform: IDENTITY, color: '#123456', thickness: 2, opacity: 1, x: 10, y: 20, radius: 12, number: 1 },
];
export function sample(): EditorDocument {
  return annotations.reduce(addAnnotation, createDocument({ w: 200, h: 100, ref: 'original' }));
}
