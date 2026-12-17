import {useLayoutEffect,useMemo,useRef} from 'react';
import {exportWorkspaceRaster} from './workspaceExport';
import {createWorkspace} from './workspace';
import {backgroundContentSize} from './backgroundContentSize';
import {createMarginRenderer} from './marginPreview';
import {presentationGeometry} from './presentationShadow';
import type {EditorDocument} from './model/types';
/** A detached output-only view. No Stage/original fallback, even on failure. */
export function BackgroundPreview({doc,source,resolve,colors,zoom,view,interactive=false}:{doc:EditorDocument;source:CanvasImageSource;resolve:(ref:string)=>CanvasImageSource|undefined;colors:{light:string;dark:string};zoom:number|null;view:{w:number;h:number};interactive?:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null);
 const {w:contentW,h:contentH}=backgroundContentSize(doc);
 let valid=true;
 try{const c=doc.crop;presentationGeometry(contentW,contentH,doc.background,doc.presentationShadow);if(doc.background?.fill.type==='image'&&!resolve(doc.background.fill.ref))valid=false;}catch{valid=false;}
 // Warm the immutable confidential tile on opening, not on the first moving input.
 const moving=useMemo(()=>{try{return valid?createMarginRenderer(doc,source,colors,resolve):null;}catch{return null;}},[valid,doc.w,doc.h,doc.image,doc.sources,doc.annotations,doc.crop,doc.presentationShadow,source,resolve,colors.light,colors.dark]);
 const result=useMemo(()=>{try{if(!valid)throw new Error();if(interactive){if(!moving)throw new Error();const tile=moving(doc.background,Math.min(800,Math.max(1,view.w-64),Math.max(1,view.h-128)));const c=doc.crop;const g=presentationGeometry(contentW,contentH,doc.background,doc.presentationShadow);return {tile,w:g.w,h:g.h};}return {raster:exportWorkspaceRaster(createWorkspace(doc),source,colors,resolve)};}catch{return {error:'Aperçu de sortie indisponible : vérifiez le fond, ses dimensions et le recadrage. Aucun original de remplacement.'};}},[doc,source,resolve,colors.light,colors.dark,interactive,moving,valid,view.w,view.h]);
 const raster=result.raster;
 useLayoutEffect(()=>{if(!canvas.current)return;const ctx=canvas.current.getContext('2d');if(!ctx)return;if(result.tile){ctx.drawImage(result.tile,0,0);return;}if(!raster)return;const pixels=ctx.createImageData(raster.w,raster.h);pixels.data.set(raster.rgba);ctx.putImageData(pixels,0,0);},[raster,result.tile]);
 const w=raster?.w??result.w??0,h=raster?.h??result.h??0;
 const fit=w?Math.min(1,Math.max(1,view.w-64)/w,Math.max(1,view.h-128)/h):1,z=zoom??fit;
 return <div className="ed-background-output" style={{display:'flex',alignItems:'center',justifyContent:'center',overflow:'hidden'}}>{raster||result.tile?<canvas ref={canvas} aria-label="Aperçu de sortie confidentiel" width={result.tile?.width??raster!.w} height={result.tile?.height??raster!.h} className={doc.background?undefined:'ed-output-transparent'} style={{width:w*z,height:h*z,flex:'none'}}/>:<p role="alert" className="t-sm">{result.error}</p>}</div>;
}
