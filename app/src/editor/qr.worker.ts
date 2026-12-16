import jsQR from 'jsqr';
import type {ExportRaster} from './exportRaster';
export type QrResult = {kind:'absent'} | {kind:'text';text:string;bytes:Uint8Array} | {kind:'binary';bytes:Uint8Array};
export const QR_LIMITS=Object.freeze({maxDimension:4096,maxPixels:4_000_000,timeoutMs:10_000});
export function validateDimensions(w:number,h:number):void {
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=QR_LIMITS.maxDimension)||w*h>QR_LIMITS.maxPixels)throw new Error('Dimensions QR invalides (4096 px/côté, 4 Mpx maximum).');
}
export function validatePixels(raster:ExportRaster):void {
 validateDimensions(raster.w,raster.h);
 if(!(raster.rgba instanceof Uint8ClampedArray)||raster.rgba.length!==raster.w*raster.h*4)throw new Error('Pixels QR invalides.');
 for(let i=3;i<raster.rgba.length;i+=4)if(raster.rgba[i]!==255)throw new Error('Le QR nécessite une image finale entièrement opaque.');
}
/** Internal pixels-only worker/test entry. Never accepts originals, encodings or paths. */
export function decodeQrPixels(raster:ExportRaster):QrResult {
 validatePixels(raster);
 const code=jsQR(raster.rgba,raster.w,raster.h,{inversionAttempts:'attemptBoth'});
 if(!code)return {kind:'absent'};
 const bytes=Uint8Array.from(code.binaryData);
 try {
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  // Conservative policy: non-UTF8, unsupported encodings and control payloads stay bytes.
  if(text!==code.data || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(text))return {kind:'binary',bytes};
  return {kind:'text',text,bytes};
 } catch {return {kind:'binary',bytes};}
}
// Guard avoids installing an event handler when imported by the main module/tests.
if(typeof self!=='undefined' && typeof document==='undefined' && 'importScripts' in self){
 self.onmessage=(event:MessageEvent<ExportRaster>)=>{
  try {self.postMessage({ok:true,result:decodeQrPixels(event.data)});}
  catch {self.postMessage({ok:false});} // Never serialize private input/errors.
 };
}
