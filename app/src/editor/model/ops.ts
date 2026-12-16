import { IDENTITY, type Annotation, type EditorDocument, type ImageReference, type Matrix, type Point, type Rect } from './types';

function dimension(n: number): void {
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Dimensions must be positive integer physical pixels');
}
export function createDocument(image: ImageReference): EditorDocument {
  dimension(image.w); dimension(image.h);
  if (!image.ref) throw new Error('Image reference required');
  return { image: { ...image, transform: IDENTITY }, w: image.w, h: image.h, crop: null, annotations: [] };
}
function withAnnotations(d: EditorDocument, annotations: readonly Annotation[]): EditorDocument {
  let number = 0;
  return { ...d, annotations: annotations.map(a => a.type === 'counter' ? { ...a, number: ++number } : a) };
}
function indexOf(d: EditorDocument, id: string): number {
  const i = d.annotations.findIndex(a => a.id === id);
  if (i < 0) throw new Error(`Unknown annotation: ${id}`);
  return i;
}
export function addAnnotation(d: EditorDocument, a: Annotation): EditorDocument {
  if (!a.id || d.annotations.some(old => old.id === a.id)) throw new Error(`Duplicate or empty annotation id: ${a.id}`);
  return withAnnotations(d, [...d.annotations, a]);
}
/** Replace an entire object (not a partial union patch); identity/type cannot change. */
export function updateAnnotation(d: EditorDocument, id: string, annotation: Annotation): EditorDocument {
  const i = indexOf(d, id);
  if (annotation.id !== id || annotation.type !== d.annotations[i].type) throw new Error('Annotation identity/type cannot change');
  return withAnnotations(d, d.annotations.map((a, j) => j === i ? annotation : a));
}
export function removeAnnotation(d: EditorDocument, id: string): EditorDocument {
  const i = indexOf(d, id);
  return withAnnotations(d, d.annotations.filter((_, j) => j !== i));
}
/** index is the final zero-based position in the paint stack. */
export function reorderAnnotation(d: EditorDocument, id: string, index: number): EditorDocument {
  const old = indexOf(d, id);
  if (!Number.isInteger(index) || index < 0 || index >= d.annotations.length) throw new Error('Invalid paint index');
  const annotations = [...d.annotations];
  annotations.splice(index, 0, ...annotations.splice(old, 1));
  return withAnnotations(d, annotations);
}
export function crop(d: EditorDocument, rect: Rect | null): EditorDocument {
  if (rect && (![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) || rect.x < 0 || rect.y < 0 || rect.w <= 0 || rect.h <= 0 || rect.x + rect.w > d.w || rect.y + rect.h > d.h)) throw new Error('Crop must be inside the canvas');
  return { ...d, crop: rect ? { ...rect } : null };
}
export function transformPoint(m: Matrix, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}
/** Composition left*right; canonicalizes signed zero for exact quarter-turn cycles. */
export function multiply(left: Matrix, right: Matrix): Matrix {
  const [a, b, c, d, e, f] = left, [g, h, i, j, k, l] = right;
  return [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f].map(n => n === 0 ? 0 : n) as unknown as Matrix;
}
function transformRect(m: Matrix, r: Rect): Rect {
  const points = [r, { x: r.x + r.w, y: r.y }, { x: r.x, y: r.y + r.h }, { x: r.x + r.w, y: r.y + r.h }].map(p => transformPoint(m, p));
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function transformed(d: EditorDocument, m: Matrix, w: number, h: number): EditorDocument {
  return { ...d, w, h, image: { ...d.image, transform: multiply(m, d.image.transform) }, ...(d.sources ? {sources:d.sources.map(s=>({...s,transform:multiply(m,s.transform)}))}:{}), crop: d.crop ? transformRect(m, d.crop) : null, annotations: d.annotations.map(a => ({ ...a, transform: multiply(m, a.transform) })) };
}
/** One clockwise quarter turn about canvas edges (continuous pixel coordinates). */
export function rotate(d: EditorDocument): EditorDocument {
  return transformed(d, [0, 1, -1, 0, d.h, 0], d.h, d.w);
}
export function flip(d: EditorDocument, axis: 'horizontal' | 'vertical'): EditorDocument {
  if (axis !== 'horizontal' && axis !== 'vertical') throw new Error('Invalid flip axis');
  return transformed(d, axis === 'horizontal' ? [-1, 0, 0, 1, d.w, 0] : [1, 0, 0, -1, 0, d.h], d.w, d.h);
}
export function resize(d: EditorDocument, w: number, h: number): EditorDocument {
  dimension(w); dimension(h);
  return transformed(d, [w / d.w, 0, 0, h / d.h, 0, 0], w, h);
}

/** Append right, top aligned, no resampling; clear crop so additions are visible.
 * Undo restores crop. Prior frames, objects and annotation paint order stay intact. */
export function appendImages(d: EditorDocument, images: readonly ImageReference[]): EditorDocument {
  if(!images.length)return d;
  if((d.sources?.length??0)+images.length>256)throw new Error('Maximum 256 sources additionnelles');
  let w=d.w,h=d.h;
  const added=images.map(image=>{
    dimension(image.w);dimension(image.h);if(!image.ref)throw new Error('Image reference required');
    const source={...image,transform:[1,0,0,1,w,0] as Matrix};
    w+=image.w;h=Math.max(h,image.h);return source;
  });
  if(w>16384||h>16384||w*h>67108864)throw new Error('Image combinée trop grande : 16 384 px de côté et 64 mégapixels au maximum.');
  return {...d,w,h,crop:null,sources:[...(d.sources??[]),...added]};
}
