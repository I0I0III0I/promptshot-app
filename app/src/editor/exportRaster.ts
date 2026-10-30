import type {EditorDocument} from './model/types';
import {renderComposite} from './compositeDrawing';
export interface ExportRaster {w:number;h:number;rgba:Uint8ClampedArray}
/** Detached full-resolution render, then destructive integer crop. Never a Stage,
 * preview, source encoder or original fallback. Caller freezes the document at action time. */
export function exportRaster(doc:EditorDocument,source:CanvasImageSource,colors:{light:string;dark:string},
 resolve:(ref:string)=>CanvasImageSource|undefined,
 create:(w:number,h:number)=>HTMLCanvasElement=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;}):ExportRaster {
 if(![doc.w,doc.h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||doc.w*doc.h>67108864)throw new Error('Dimensions de sortie invalides');
 const r=doc.crop??{x:0,y:0,w:doc.w,h:doc.h};
 if(![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>doc.w||r.y+r.h>doc.h)throw new Error('Recadrage de sortie invalide');
 // Retain only whole pixels inside fractional crops (e.g. after resize).
 // Never include a border pixel lying outside the confidential crop.
 const x=Math.ceil(r.x),y=Math.ceil(r.y);
 const w=Math.floor(r.x+r.w)-x,h=Math.floor(r.y+r.h)-y;
 if(w<=0||h<=0)throw new Error('Recadrage de sortie vide');
 const full=create(doc.w,doc.h),ctx=full.getContext('2d');
 if(!ctx)throw new Error('Canevas de sortie indisponible');
 renderComposite(ctx,doc,source,colors,resolve);
 const out=create(w,h),target=out.getContext('2d');if(!target)throw new Error('Canevas de sortie indisponible');
 const pixels=ctx.getImageData(x,y,w,h);
 for(let i=0;i<pixels.data.length;i+=4)if(pixels.data[i+3]===0)pixels.data.fill(0,i,i+3);
 target.putImageData(pixels,0,0);
 return {w,h,rgba:target.getImageData(0,0,w,h).data};
}
export function rgbaBase64(bytes:Uint8ClampedArray):string {
 let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return btoa(binary);
}
