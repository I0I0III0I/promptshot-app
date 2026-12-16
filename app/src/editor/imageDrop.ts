import type { ImageReference } from './model/types';
export interface DroppedImage { image: ImageReference; canvas: HTMLCanvasElement }
/** Only local raster files. Keep their encoded originals, never a composite snapshot. */
export async function readDroppedImages(files: readonly File[]): Promise<DroppedImage[]> {
 if(!files.length||files.length>16)throw new Error('Déposez de 1 à 16 images PNG, JPEG ou WebP');
 if(files.reduce((n,f)=>n+f.size,0)>32*1024*1024)throw new Error('Dépôt limité à 32 Mo');
 if(files.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)))throw new Error('Formats acceptés : PNG, JPEG, WebP');
 const result:DroppedImage[]=[];
 for(const file of files){
  const ref=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result as string);r.onerror=()=>reject(new Error('Lecture image impossible'));r.readAsDataURL(file);});
  const im=new Image();im.src=ref;await im.decode();
  const w=im.naturalWidth,h=im.naturalHeight;
  if(!w||!h||w>16384||h>16384||w*h>67108864)throw new Error('Image trop grande : 16 384 px de côté et 64 mégapixels au maximum.');
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canevas indisponible');ctx.drawImage(im,0,0);
  result.push({image:{ref,w,h},canvas});
 }
 return result;
}
