import type {ExportRaster} from './exportRaster';
/** Limites et validations du lecteur QR, sans jsQR : le fil principal (overlay, éditeur) les importe
 * sans charger le décodeur (~127 Ko), qui ne vit que dans le worker (qr.worker.ts). */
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
