import {multiply,transformPoint} from './model/ops';
import type {EditorDocument,Matrix} from './model/types';

/** Stable ordinal identity: original is 0, additional originals follow stored order.
 * No schema migration, copied pixels, or changes to private original references. */
export const imageLayers=(doc:EditorDocument)=>[doc.image,...doc.sources??[]];
export function placeImage(doc:EditorDocument,index:number,transform:Matrix):EditorDocument {
 const layers=imageLayers(doc),source=layers[index];
 if(!source||!Number.isInteger(index)||!transform.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e9)||Math.abs(transform[0]*transform[3]-transform[1]*transform[2])<1e-12)throw new Error('Invalid image transform');
 if(source.transform.every((n,i)=>n===transform[i]))return doc;
 return index===0?{...doc,image:{...source,transform}}:{...doc,sources:doc.sources!.map((s,i)=>i===index-1?{...s,transform}:s)};
}
function bounds(source:ReturnType<typeof imageLayers>[number],matrix=source.transform){
 const p=[{x:0,y:0},{x:source.w,y:0},{x:0,y:source.h},{x:source.w,y:source.h}].map(p=>transformPoint(matrix,p));
 const xs=p.map(p=>p.x),ys=p.map(p=>p.y);return {x:Math.min(...xs),y:Math.min(...ys),r:Math.max(...xs),b:Math.max(...ys)};
}
/** Axis-aligned footprint in document pixels (including rotation/shear). */
export function imageDimensions(doc:EditorDocument,index:number){
 const source=imageLayers(doc)[index];if(!source)throw new Error('Unknown image');
 const b=bounds(source);return {w:b.r-b.x,h:b.b-b.y};
}
/** Resize only placement, never raster/peers; anchor footprint at its top-left. */
export function resizeImage(doc:EditorDocument,index:number,w:number,h:number):EditorDocument {
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||w*h>67108864)throw new Error('Invalid image dimensions');
 const source=imageLayers(doc)[index];if(!source)throw new Error('Unknown image');
 const b=bounds(source),sx=w/(b.r-b.x),sy=h/(b.b-b.y);
 return placeImage(doc,index,multiply([sx,0,0,sy,b.x*(1-sx),b.y*(1-sy)],source.transform));
}
/** Physical document coordinates; caller supplies CSS tolerance / zoom. */
export function snapImage(doc:EditorDocument,index:number,matrix:Matrix,tolerance:number):Matrix {
 const layers=imageLayers(doc),source=layers[index];if(!source)return matrix;
 const current=bounds(source,matrix),others=layers.filter((_,i)=>i!==index).map(s=>bounds(s));
 const nearest=(from:number[],targets:number[])=>{let delta=0,best=tolerance;for(const a of from)for(const b of targets){const d=b-a;if(Math.abs(d)<=best){best=Math.abs(d);delta=d;}}return delta;};
 const dx=nearest([current.x,current.r],[0,doc.w,...others.flatMap(s=>[s.x,s.r])]);
 const dy=nearest([current.y,current.b],[0,doc.h,...others.flatMap(s=>[s.y,s.b])]);
 return multiply([1,0,0,1,dx,dy],matrix);
}
