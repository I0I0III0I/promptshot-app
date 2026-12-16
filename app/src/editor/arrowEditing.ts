import type { ArrowAnnotation, LineAnnotation, Point } from './model/types';
import { transformPoint } from './model/ops';
export type ArrowHandle = 'start' | 'end' | 'middle';
/** Handles live in document space so their screen radii do not inherit annotation scale. */
export function arrowHandlePoints(a: ArrowAnnotation | LineAnnotation): Record<ArrowHandle, Point> {
 const middle = a.control && (a.type === 'line' || a.style === 'curved' || a.curved)
  ? {x:(a.start.x+2*a.control.x+a.end.x)/4,y:(a.start.y+2*a.control.y+a.end.y)/4}
  : {x:(a.start.x+a.end.x)/2,y:(a.start.y+a.end.y)/2};
 return {start:transformPoint(a.transform,a.start),end:transformPoint(a.transform,a.end),middle:transformPoint(a.transform,middle)};
}
/** Solve the existing local-frame geometry; never bake or rename the affine matrix. */
export function moveArrowHandle<T extends ArrowAnnotation | LineAnnotation>(a: T, handle: ArrowHandle, documentPoint: Point): T {
 const [xx,yx,xy,yy,tx,ty]=a.transform,det=xx*yy-yx*xy;
 if(!Number.isFinite(det)||det===0||![documentPoint.x,documentPoint.y].every(Number.isFinite))throw new RangeError('Invalid arrow handle coordinates');
 const current=arrowHandlePoints(a)[handle];
 if(documentPoint.x===current.x&&documentPoint.y===current.y)return a;
 const x=documentPoint.x-tx,y=documentPoint.y-ty;
 const local={x:(yy*x-xy*y)/det,y:(xx*y-yx*x)/det};
 const control={x:2*local.x-(a.start.x+a.end.x)/2,y:2*local.y-(a.start.y+a.end.y)/2};
 if(![local.x,local.y,control.x,control.y].every(Number.isFinite))throw new RangeError('Arrow handle overflow');
 if(handle==='middle')return a.type==='line' ? {...a,control} : a.style==='double'||a.style==='thin' ? {...a,curved:true,control} : {...a,style:'curved',control};
 return {...a,[handle]:local};
}
