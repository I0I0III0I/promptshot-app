/** All distances are physical pixels, not CSS/DPI-scaled pixels. */
export type HexColor = `#${string}`;
export interface Point { readonly x: number; readonly y: number }
export interface Rect extends Point { readonly w: number; readonly h: number }
/** Canvas affine matrix: x' = a*x+c*y+e, y' = b*x+d*y+f.
 * Geometry AND strokes/fonts/effects live in this local frame. Render the whole
 * object through it: this preserves text reflection, curves and nonuniform resize.
 */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
export const IDENTITY: Matrix = Object.freeze([1, 0, 0, 1, 0, 0]);
/** Only 'curved' is named by the checklist; the other names are provisional. */
export const ARROW_STYLES = ['standard', 'curved', 'double', 'thin'] as const;
export type ArrowStyle = typeof ARROW_STYLES[number];
/** Seven provisional preset identifiers: the design does not specify their names.
 * Filled=background box, outlined=text outline, shadow=drop shadow,
 * banner=label, speech=speech bubble, mono=monospace, plain=unadorned.
 */
export const TEXT_STYLES = ['plain', 'filled', 'outlined', 'shadow', 'banner', 'speech', 'mono'] as const;
export type TextStyle = typeof TEXT_STYLES[number];
export interface AnnotationBase {
  readonly id: string;
  readonly transform: Matrix;
  readonly color: HexColor;
  readonly thickness: number;
  readonly opacity: number;
}
/** Rectangle outline only: optional local-pixel radius, absent = legacy square corners.
 * Affine transforms scale the complete shape; renderers clamp to half its short side. */
export const RECT_RADIUS_MAX = 20;
export type BoxAnnotation = AnnotationBase & Rect & (
  | { readonly type: 'rect'; readonly radius?: number }
  | { readonly type: 'rectFill' | 'ellipse' }
);
export type LineAnnotation = AnnotationBase & { readonly type: 'line'; readonly start: Point; readonly end: Point };
export type ArrowAnnotation = AnnotationBase & { readonly type: 'arrow'; readonly start: Point; readonly end: Point; readonly style: ArrowStyle; readonly control: Point };
export type PencilAnnotation = AnnotationBase & { readonly type: 'pencil'; readonly points: readonly Point[]; readonly smoothing: number };
export type HighlighterAnnotation = AnnotationBase & { readonly type: 'highlighter'; readonly points: readonly Point[]; readonly autoSize: boolean };
export type TextAnnotation = AnnotationBase & Rect & { readonly type: 'text'; readonly text: string; readonly style: TextStyle; readonly fontSize: number; readonly fontFamily: string; readonly align: 'left' | 'center' | 'right' };
export type CounterAnnotation = AnnotationBase & Point & { readonly type: 'counter'; readonly radius: number; readonly number: number };
export type SpotlightAnnotation = AnnotationBase & Rect & { readonly type: 'spotlight'; readonly dimOpacity: number };
export type BlurAnnotation = AnnotationBase & Rect & { readonly type: 'blur'; readonly radius: number; readonly mode: 'secure' | 'soft' };
/** A stored seed makes random pixelation reproducible after reopening. */
export type PixelateAnnotation = AnnotationBase & Rect & { readonly type: 'pixelate'; readonly blockSize: number; readonly seed: number };
export type Annotation = BoxAnnotation | LineAnnotation | ArrowAnnotation | PencilAnnotation | HighlighterAnnotation | TextAnnotation | CounterAnnotation | SpotlightAnnotation | BlurAnnotation | PixelateAnnotation;
export interface ImageReference { readonly w: number; readonly h: number; readonly ref: string }
export interface EditorDocument {
  /** Original image dimensions/reference never change; transform places its pixels. */
  readonly image: ImageReference & { readonly transform: Matrix };
  /** Additional originals, below annotations. Dropped ref = original raster data URL.
   * Absence preserves the legacy single-image document. Never flatten annotations. */
  readonly sources?: readonly (ImageReference & { readonly transform: Matrix })[];
  /** Current full canvas dimensions, before applying the non-destructive crop. */
  readonly w: number;
  readonly h: number;
  /** Clip in current canvas coordinates. Retains hidden source pixels/objects. */
  readonly crop: Rect | null;
  /** Back to front paint order; counters follow this same order. */
  readonly annotations: readonly Annotation[];
}
