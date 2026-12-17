import jsQR from 'jsqr';
import type {ExportRaster} from './exportRaster';
import {validatePixels} from './qrLimits';
export {QR_LIMITS,validateDimensions,validatePixels,type QrResult} from './qrLimits';
import type {QrResult} from './qrLimits';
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
