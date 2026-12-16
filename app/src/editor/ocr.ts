import {invoke as nativeInvoke} from '@tauri-apps/api/core';
import {exportRaster,rgbaBase64} from './exportRaster';
import type {EditorDocument} from './model/types';
export type OcrLanguage='en-US'|'fr-FR';
export type OcrBox=readonly [x:number,y:number,w:number,h:number];
/** `boxes` (une par ligne, pixels de l'image reconnue) et `w`/`h` (taille de cette image)
 * servent au surlignage des zones reconnues sur l'image (E15). */
export interface OcrResult {language:OcrLanguage;text:string;lines:string[];boxes?:readonly OcrBox[];w?:number;h?:number}
export interface OcrCapabilities {available_languages:OcrLanguage[];max_dimension:number;max_pixels:number}
type Invoke=(command:string,args:Record<string,unknown>)=>Promise<OcrResult>;
/** Nonvisual integration seam, pending an approved bilingual DS screen.
 * Freeze the immutable document/source map before calling; never pass original
 * project bytes, capture IDs, previews or UI Stage data. No retry/fallback. */
export async function recognizeFinalDocument(
 doc:EditorDocument,source:CanvasImageSource,colors:{light:string;dark:string},
 resolve:(ref:string)=>CanvasImageSource|undefined,language:OcrLanguage,
 invoke:Invoke=nativeInvoke,create?:Parameters<typeof exportRaster>[4],
):Promise<OcrResult> {
 const raster=exportRaster(doc,source,colors,resolve,create);
 if(raster.w>4096||raster.h>4096||raster.w*raster.h>16_000_000)throw new Error('Dimensions OCR invalides (4096 px par côté et 16 Mpx maximum).');
 // Reject, do not flatten alpha onto a background or reveal transparent RGB.
 for(let i=3;i<raster.rgba.length;i+=4)if(raster.rgba[i]!==255)throw new Error('L’OCR nécessite une image finale entièrement opaque.');
 const result=await invoke('editor_ocr',{request:{w:raster.w,h:raster.h,rgba:rgbaBase64(raster.rgba),language}});
 return result.boxes?{...result,w:raster.w,h:raster.h}:result;
}
export function localOcrCapabilities():Promise<OcrCapabilities> {return nativeInvoke('editor_ocr_capabilities');}
