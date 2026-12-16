import {validateBackgroundPng} from './model/backgroundPng';
import type {Background} from './model/types';
export interface BackgroundAsset {fill:Extract<Background['fill'],{type:'image'}>;canvas:HTMLCanvasElement}
/** Parse bounded JPEG framing/SOF before any browser RGBA allocation. */
function jpegDimensions(raw:string):[number,number]{
 const fail=():never=>{throw new Error('JPEG invalide ou incomplet');};
 if(raw.charCodeAt(0)!==255||raw.charCodeAt(1)!==216)fail();
 let p=2;
 while(p<raw.length){
  if(raw.charCodeAt(p++)!==255)fail();while(raw.charCodeAt(p)===255)p++;
  const marker=raw.charCodeAt(p++);if(marker===217||marker===218)break;
  const length=raw.charCodeAt(p)*256+raw.charCodeAt(p+1);
  if(length<2||!Number.isFinite(length)||p+length>raw.length)fail();
  if([192,193,194].includes(marker)){
   if(length<8)fail();return [raw.charCodeAt(p+5)*256+raw.charCodeAt(p+6),raw.charCodeAt(p+3)*256+raw.charCodeAt(p+4)];
  }
  p+=length;
 }
 return fail();
}
/** PNG originals remain exact; JPEG is canonicalized locally for the existing
 * PNG-only project/Rust boundary. Source, output and retained history are bounded. */
export async function readBackgroundAsset(file:File,residentPixels=0,residentEncodedBytes=0,residentCount=0):Promise<BackgroundAsset>{
 const jpeg=file.type==='image/jpeg';
 if((!jpeg&&file.type!=='image/png')||!file.size||file.size>16*1024*1024)throw new Error('PNG ou JPG local uniquement (16 Mo maximum)');
 const budget=(length:number)=>{if(!Number.isSafeInteger(residentEncodedBytes)||residentEncodedBytes<0||!Number.isSafeInteger(residentCount)||residentCount<0||residentCount>=256||residentEncodedBytes+length>64*1024*1024)throw new Error('Trop d’images importées dans ce document (256 images ou 64 Mo au maximum). Retirez-en avant d’en ajouter.');};
 budget(Math.ceil(file.size/3)*4+23);
 let ref=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(new Error('Lecture image impossible'));r.onabort=()=>reject(new Error('Lecture image annulée'));r.readAsDataURL(file);});
 let w:number,h:number;
 if(jpeg){[w,h]=jpegDimensions(atob(ref.slice(ref.indexOf(',')+1)));}
 else{
  const header=atob(ref.slice('data:image/png;base64,'.length).slice(0,32));if(header.length<24)throw new Error('PNG incomplet');
  const bytes=Uint8Array.from(header,c=>c.charCodeAt(0)),v=new DataView(bytes.buffer);w=v.getUint32(16);h=v.getUint32(20);validateBackgroundPng(ref,w,h);
 }
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||w*h>16777216)throw new Error('Image trop grande : 16 mégapixels au maximum.');
 if(!Number.isSafeInteger(residentPixels)||residentPixels<0||residentPixels+w*h>134217728)throw new Error('Trop d’images importées dans ce document (128 mégapixels au total au maximum). Retirez-en avant d’en ajouter.');
 const im=new Image();im.src=ref;await im.decode();
 if(im.naturalWidth!==w||im.naturalHeight!==h){
  if(!jpeg||im.naturalWidth!==h||im.naturalHeight!==w)throw new Error('Dimensions image décodées incohérentes');
  [w,h]=[h,w];
 }
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canevas image indisponible');ctx.drawImage(im,0,0);
 if(jpeg){ref=canvas.toDataURL('image/png');validateBackgroundPng(ref,w,h);budget(ref.length);}
 return {fill:{type:'image',w,h,ref,fit:'cover'},canvas};
}
