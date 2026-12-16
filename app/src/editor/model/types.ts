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
  /** Optional user-facing name, bounded to 128 UTF-16 units; identity is unchanged. */
  readonly name?: string;
  /** Optional layer flags (absent = visible / unlocked). Hidden layers are left out of the
   * canvas and of every output; locked layers cannot be selected on the canvas. */
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly transform: Matrix;
  readonly color: HexColor;
  readonly thickness: number;
  readonly opacity: number;
  /** Soft drop shadow. Absent = premium default: on for shapes, lines, arrows, pencil,
   * counters and text; highlighter, spotlight and privacy never cast one. */
  readonly shadow?: boolean;
}
/** Rectangles: optional local-pixel radius, absent = legacy square corners.
 * Affine transforms scale the complete shape; renderers clamp to half its short side. */
export const RECT_RADIUS_MAX = 20;
export type BoxAnnotation = AnnotationBase & Rect & (
  | { readonly type: 'rect' | 'rectFill'; readonly radius?: number }
  | { readonly type: 'ellipse' }
);
/** Optional quadratic control; absent = unchanged legacy straight line. */
export type LineAnnotation = AnnotationBase & { readonly type: 'line'; readonly start: Point; readonly end: Point; readonly control?: Point };
export type ArrowAnnotation = AnnotationBase & { readonly type: 'arrow'; readonly start: Point; readonly end: Point; readonly style: ArrowStyle; readonly control: Point; /** Absent preserves legacy straight double/thin arrows. */ readonly curved?: boolean };
export type PencilAnnotation = AnnotationBase & { readonly type: 'pencil'; readonly points: readonly Point[]; readonly smoothing: number };
export type HighlighterAnnotation = AnnotationBase & { readonly type: 'highlighter'; readonly points: readonly Point[]; readonly autoSize: boolean };
export type TextAnnotation = AnnotationBase & Rect & { readonly type: 'text'; readonly text: string; readonly style: TextStyle; readonly fontSize: number; readonly fontFamily: string; readonly align: 'left' | 'center' | 'right' };
export type CounterAnnotation = AnnotationBase & Point & { readonly type: 'counter'; readonly radius: number; readonly number: number };
export type SpotlightAnnotation = AnnotationBase & Rect & { readonly type: 'spotlight'; readonly dimOpacity: number };
export type BlurAnnotation = AnnotationBase & Rect & { readonly type: 'blur'; readonly radius: number; readonly mode: 'secure' | 'soft' };
/** A stored seed makes random pixelation reproducible after reopening. */
export type PixelateAnnotation = AnnotationBase & Rect & { readonly type: 'pixelate'; readonly blockSize: number; readonly seed: number };
export type Annotation = BoxAnnotation | LineAnnotation | ArrowAnnotation | PencilAnnotation | HighlighterAnnotation | TextAnnotation | CounterAnnotation | SpotlightAnnotation | BlurAnnotation | PixelateAnnotation;
export interface ImageReference { readonly w: number; readonly h: number; readonly ref: string; readonly name?: string }
/** Background corner radius of the capture (output px) and gradient angle bounds. */
export const BACKGROUND_RADIUS_MAX = 256;
export interface Background {
  /** Capture corner radius in output pixels, 0..256; absent = legacy square corners. */
  readonly radius?: number;
  /** Linear preset gradient angle, CSS degrees 0..359; absent = 135 (legacy). */
  readonly angle?: number;
  /** Absent/false preserves legacy manual placement. */
  readonly autoBalance?: boolean;
  readonly version: 1;
  /** Minimum padding on every side, in integer output pixels. */
  readonly padding: number;
  readonly ratio: 'auto' | '1:1' | '4:3' | '16:9' | '9:16';
  readonly alignment: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
  readonly fill: { readonly type: 'solid'; readonly color: HexColor } | {readonly type:'preset';readonly id:import('./backgroundPresets').BackgroundPresetId} | {readonly type:'image';readonly w:number;readonly h:number;readonly ref:string;readonly fit:'cover'|'contain'};
}
export interface PresentationShadowStyle {
  /** 0..1 */ readonly opacity: number;
  /** Box-blur radius in output px, integer 1..17. */ readonly blur: number;
  /** Downward offset in output px, integer 0..30. */ readonly offset: number;
}
export interface EditorDocument {
  /** Explicit optional .pshot v1 extension. Older strict readers reject it.
   * Crop is in unbounded world coordinates when present; source ordinals stay stable. */
  readonly workspace?: {readonly version:1;readonly imageOrder:readonly number[]};
  /** Synthetic presentation effect, independent of background and originals. */
  readonly presentationShadow?: boolean;
  /** Presentation shadow tuning; absent = legacy look (opacity 0.65, blur 17, offset 30).
   * Bounded so the reserved footprint (51 px sides, 21 top, 81 bottom) never changes. */
  readonly presentationShadowStyle?: PresentationShadowStyle;
  /** Absent = exact legacy raster; dressing is applied after privacy and crop. */
  readonly background?: Background;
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
