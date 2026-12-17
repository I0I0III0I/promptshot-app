/** ONE selection-handle style for the whole editor (A16), from the design system
 * `.ann-handle`: 8 px rounded square (radius 2), white fill, 1.5 px ink border,
 * plus a soft shadow so it reads on any capture. Sizes are SCREEN pixels: divide by
 * the zoom for nodes living in the zoomed group. Used by the Transformer anchors,
 * the arrow/line handles and the crop corners. */
export const HANDLE_SIZE = 8;
export const HANDLE_RADIUS = 2;
export const HANDLE_STROKE = 1.5;
/** Invisible hit margin around a handle, screen pixels (target ≈ 8 + 2 × 5 px). */
export const HANDLE_HIT = 10;
export const HANDLE_SHADOW = { color: 'rgba(0,0,0,0.35)', blur: 3, offsetY: 1 } as const;
/** Rotation anchor distance above the box and snap angles. */
export const ROTATE_OFFSET = 24;
export const ROTATION_SNAPS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Konva attributes for a handle node (KRect) whose POSITION is its centre (x, y),
 * at zoom z (Konva scales node shadows by the absolute scale: divide by z too). */
export function handleAttrs(x: number, y: number, z: number, fill: string, stroke: string) {
  const size = HANDLE_SIZE / z;
  return {
    x, y, width: size, height: size, offsetX: size / 2, offsetY: size / 2, cornerRadius: HANDLE_RADIUS / z,
    fill, stroke, strokeWidth: HANDLE_STROKE / z, hitStrokeWidth: HANDLE_HIT / z,
    shadowColor: HANDLE_SHADOW.color, shadowBlur: HANDLE_SHADOW.blur / z, shadowOffsetY: HANDLE_SHADOW.offsetY / z,
    shadowForStrokeEnabled: false,
  };
}
