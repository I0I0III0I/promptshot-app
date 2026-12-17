// Jamais d'import de './qr.worker' ici : il embarque jsQR, qui doit rester hors du paquet principal.
import {QR_LIMITS,validateDimensions,validatePixels,type QrResult} from './qrLimits';
export {QR_LIMITS} from './qrLimits';
export type {QrResult} from './qrLimits';
import {exportRaster,type ExportRaster} from './exportRaster';
import type {EditorDocument} from './model/types';

export type QrExecutor=(raster:ExportRaster)=>Promise<QrResult>;
let active=false;
/** One owned module worker, finite lifetime, no fallback onto UI. Takes ownership of RGBA. */
export async function decodeQrInWorker(raster:ExportRaster):Promise<QrResult> {
 validatePixels(raster);
 if(active)throw new Error('Lecteur QR occupé.');
 if(typeof Worker==='undefined')throw new Error('Worker QR indisponible.');
 active=true;
 return new Promise((resolve,reject)=>{
  let worker:Worker|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let finished=false;
  const finish=(result?:QrResult,error?:Error)=>{
   if(finished)return;finished=true;
   if(timer!==undefined)clearTimeout(timer);
   worker?.terminate();active=false;
   if(error)reject(error);else resolve(result!);
  };
  try {
   worker=new Worker(new URL('./qr.worker.ts',import.meta.url),{type:'module'});
   timer=setTimeout(()=>finish(undefined,new Error('Délai QR dépassé.')),QR_LIMITS.timeoutMs);
   worker.onmessage=event=>event.data?.ok?finish(event.data.result):finish(undefined,new Error('Décodage QR impossible.'));
   worker.onerror=()=>finish(undefined,new Error('Worker QR indisponible.'));
   worker.onmessageerror=()=>finish(undefined,new Error('Réponse QR invalide.'));
   worker.postMessage({w:raster.w,h:raster.h,rgba:raster.rgba},[raster.rgba.buffer]);
  } catch {finish(undefined,new Error('Worker QR indisponible.'));}
 });
}
/** Nonvisual seam: caller freezes document/source map. Only exportRaster output is decoded.
 * No original/path is sent to worker. URLs/code remain inert text: UI must render as text.
 * execute is an internal harness seam; the production default always uses a module worker.
 * Compositing remains synchronous, bounded BEFORE its allocations; decode is off UI.
 */
export async function readQrFinalDocument(doc:EditorDocument,source:CanvasImageSource,colors:{light:string;dark:string},resolve:(ref:string)=>CanvasImageSource|undefined,options:{create?:Parameters<typeof exportRaster>[4];execute?:QrExecutor}={}):Promise<QrResult> {
 if(active)throw new Error('Lecteur QR occupé.');
 validateDimensions(doc.w,doc.h);
 const raster=exportRaster(doc,source,colors,resolve,options.create);
 validatePixels(raster);
 return (options.execute??decodeQrInWorker)(raster);
}
