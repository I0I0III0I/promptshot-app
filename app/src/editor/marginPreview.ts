import {exportWorkspaceRaster} from './workspaceExport';
import {createWorkspace} from './workspace';
import {backgroundContentSize} from './backgroundContentSize';
import {paintBackground} from './backgroundDrawing';
import {presentationGeometry} from './presentationShadow';
import type {Background,EditorDocument} from './model/types';
type Factory=(w:number,h:number)=>HTMLCanvasElement;
const canvas:Factory=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
/** Display-only moving preview. The cached tile contains only destructively cropped,
 * ordered privacy pixels and (if enabled) the exact finite-support shadow. Never export this. */
export function createMarginRenderer(doc:EditorDocument,source:CanvasImageSource,colors:{light:string;dark:string},resolve:(ref:string)=>CanvasImageSource|undefined,create:Factory=canvas){
 const {w,h}=backgroundContentSize(doc);
 const tileRaster=exportWorkspaceRaster(createWorkspace({...doc,background:undefined}),source,colors,resolve,create);
 const tile=create(tileRaster.w,tileRaster.h),ctx=tile.getContext('2d');if(!ctx)throw new Error('Canevas indisponible');
 const p=ctx.createImageData(tileRaster.w,tileRaster.h);p.data.set(tileRaster.rgba);ctx.putImageData(p,0,0);
 const offset=doc.presentationShadow?{x:51,y:21}:{x:0,y:0};
 return (background:Background|undefined,maxEdge:number)=>{
  if(!Number.isFinite(maxEdge)||maxEdge<1)throw new Error('Dimensions aperçu invalides');
  const g=presentationGeometry(w,h,background,doc.presentationShadow);
  const scale=Math.min(1,maxEdge/g.w,maxEdge/g.h),ow=Math.max(1,Math.floor(g.w*scale)),oh=Math.max(1,Math.floor(g.h*scale));
  const out=create(ow,oh),target=out.getContext('2d');if(!target)throw new Error('Canevas indisponible');
  if(background){
   let bitmap:CanvasImageSource|undefined;
   if(background.fill.type==='image'){
    const f=background.fill;bitmap=resolve(f.ref);const b=bitmap as {naturalWidth?:number;naturalHeight?:number;width?:number;height?:number}|undefined;
    if(!b||(b.naturalWidth??b.width)!==f.w||(b.naturalHeight??b.height)!==f.h)throw new Error('Image de fond indisponible');
   }
   paintBackground(target,ow,oh,background.fill,bitmap);
  }
  const sx=ow/g.w,sy=oh/g.h;
  target.drawImage(tile,(g.x-offset.x)*sx,(g.y-offset.y)*sy,tile.width*sx,tile.height*sy);
  return out;
 };
}
