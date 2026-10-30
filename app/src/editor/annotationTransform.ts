import { multiply } from './model/ops';
import type { Annotation, Matrix } from './model/types';
const origin = (a: Annotation) => 'x' in a ? a : { x: 0, y: 0 };
/** A node draws geometry relative to its local origin, not the canvas origin. */
export function annotationNodeMatrix(a: Annotation): Matrix {
 const p=origin(a); return multiply(a.transform,[1,0,0,1,p.x,p.y]);
}
/** Store the complete affine frame, including reflection/stroke/font scaling. */
export function annotationFromNode(a: Annotation, matrix: Matrix): Annotation {
 const p=origin(a); return {...a,transform:multiply(matrix,[1,0,0,1,-p.x,-p.y])};
}
