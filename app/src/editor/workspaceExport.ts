import {imageLayers} from './imageLayers';
import {exportRaster,type ExportRaster} from './exportRaster';
import {multiply} from './model/ops';
import type {EditorDocument,Matrix} from './model/types';
import {privacyRect} from './privacyPreview';
import {workspaceBounds,type Workspace} from './workspace';

/** Detached render-only rebasing: never normalize/mutate the saved world document.
 * Automatic bounds include every original and annotation (not the viewport).
 * Explicit crop keeps only whole pixels inside it, matching the legacy privacy
 * rule. Surfaces follow useful output plus required privacy sampling regions,
 * never the camera or absolute world-coordinate magnitudes. */
export function exportWorkspaceRaster(workspace:Workspace,source:CanvasImageSource,
 colors:{light:string;dark:string},resolve:(ref:string)=>CanvasImageSource|undefined,
 create?:(w:number,h:number)=>HTMLCanvasElement):ExportRaster {
 const doc=workspace.document,layers=imageLayers(doc),order=workspace.imageOrder;
 if(order.length!==layers.length||new Set(order).size!==layers.length||order.some(i=>!Number.isInteger(i)||i<0||i>=layers.length))throw new Error('Invalid image order');
 const r=workspace.crop??workspaceBounds(workspace);
 if(![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.w<=0||r.h<=0)throw new Error('Invalid workspace export bounds');
 const x=workspace.crop?Math.ceil(r.x):Math.floor(r.x),y=workspace.crop?Math.ceil(r.y):Math.floor(r.y);
 const w=(workspace.crop?Math.floor(r.x+r.w):Math.ceil(r.x+r.w))-x;
 const h=(workspace.crop?Math.floor(r.y+r.h):Math.ceil(r.y+r.h))-y;
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||w*h>67108864)throw new Error('Workspace export exceeds 16384 px / 64 Mpx; choose an explicit crop');
 // Privacy needs the full mask sampling region BEFORE the crop. Otherwise a
 // one-pixel crop of a large pixelation mask reveals that original pixel.
 // Include all masks (also preserves dependencies between overlapping masks).
 let left=x,top=y,right=x+w,bottom=y+h;
 if(workspace.crop)for(const a of doc.annotations){const mask=privacyRect(a);if(mask){left=Math.min(left,mask.x);top=Math.min(top,mask.y);right=Math.max(right,mask.x+mask.width);bottom=Math.max(bottom,mask.y+mask.height);}}
 const rw=right-left,rh=bottom-top;
 if(![rw,rh].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||rw*rh>67108864)throw new Error('Workspace privacy sampling exceeds 16384 px / 64 Mpx; tiled export is not supported');
 const shift:Matrix=[1,0,0,1,-left,-top];
 const images=order.map(i=>({...layers[i],ref:`workspace-render:${i}`,transform:multiply(shift,layers[i].transform)}));
 const rebased:EditorDocument={...doc,w:rw,h:rh,crop:{x:x-left,y:y-top,w,h},image:images[0],sources:images.slice(1),annotations:doc.annotations.map(a=>({...a,transform:multiply(shift,a.transform)}))};
 const originals=new Map(images.map((image,i)=>[image.ref,order[i]===0?source:resolve(layers[order[i]].ref)]));
 const first=originals.get(images[0].ref);if(!first)throw new Error('Source image absente');
 return exportRaster(rebased,first,colors,ref=>originals.has(ref)?originals.get(ref):resolve(ref),create);
}
