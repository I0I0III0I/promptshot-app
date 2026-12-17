import {validateBackgroundPng} from './backgroundPng';
import {BACKGROUND_PRESETS} from './backgroundPresets';
import {BACKGROUND_RADIUS_MAX,type Background,type PresentationShadowStyle} from './types';
export const BACKGROUND_ALIGNMENTS = ['top-left','top','top-right','left','center','right','bottom-left','bottom','bottom-right'] as const;
export const BACKGROUND_RATIOS = ['auto','1:1','4:3','16:9','9:16'] as const;
/** Explicit editing action only. Loading a legacy fixed-ratio/zero project is lossless. */
export function backgroundWithMargin(b:Background,padding:number):Background {
 return {...b,padding,ratio:padding===0?'auto':b.ratio};
}
function invalid():never {throw new Error('Fond du projet .pshot invalide');}
function record(v:unknown):Record<string,unknown>{if(v===null||typeof v!=='object'||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype)invalid();return v as Record<string,unknown>;}
function keys(v:Record<string,unknown>,expected:string[]):void{if(Object.keys(v).length!==expected.length||expected.some(k=>!Object.hasOwn(v,k)))invalid();}
export function validateBackground(value:unknown):asserts value is Background {
 const b=record(value);keys(b,['version','padding','ratio','alignment','fill',...['autoBalance','radius','angle'].filter(k=>Object.hasOwn(b,k))]);
 if(Object.hasOwn(b,'autoBalance')&&typeof b.autoBalance!=='boolean')invalid();
 if(Object.hasOwn(b,'radius')&&(!Number.isSafeInteger(b.radius)||(b.radius as number)<0||(b.radius as number)>BACKGROUND_RADIUS_MAX))invalid();
 if(Object.hasOwn(b,'angle')&&(!Number.isSafeInteger(b.angle)||(b.angle as number)<0||(b.angle as number)>359))invalid();
 if(b.version!==1||!Number.isSafeInteger(b.padding)||(b.padding as number)<0||(b.padding as number)>16384||!BACKGROUND_RATIOS.includes(b.ratio as Background['ratio'])||!BACKGROUND_ALIGNMENTS.includes(b.alignment as Background['alignment']))invalid();
 const f=record(b.fill);
 if(f.type==='solid'){keys(f,['type','color']);if(typeof f.color!=='string'||!/^#[\da-f]{6}$/i.test(f.color))invalid();}
 else if(f.type==='preset'){keys(f,['type','id']);if(typeof f.id!=='string'||!Object.hasOwn(BACKGROUND_PRESETS,f.id))invalid();}
 else if(f.type==='image'){keys(f,['type','w','h','ref','fit']);if(f.fit!=='cover'&&f.fit!=='contain')invalid();validateBackgroundPng(f.ref,f.w,f.h);}
 else invalid();
}
export function outputDimensions(w:number,h:number):void {
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||w*h>67108864)throw new Error('Dimensions de sortie invalides (16384 px / 64 Mpx)');
}
/** Smallest exact integer multiple of the reduced ratio; no content scaling.
 * Center floors odd slack: the extra pixel belongs to right/bottom. */
export function backgroundGeometry(w:number,h:number,b?:Background):{w:number;h:number;x:number;y:number}{
 outputDimensions(w,h);if(!b)return {w,h,x:0,y:0};validateBackground(b);
 const minW=w+2*b.padding,minH=h+2*b.padding;
 let ow=minW,oh=minH;
 if(b.ratio!=='auto'){
  const [rw,rh]=b.ratio.split(':').map(Number),k=Math.max(Math.ceil(minW/rw),Math.ceil(minH/rh));ow=k*rw;oh=k*rh;
 }
 outputDimensions(ow,oh);
 const i=BACKGROUND_ALIGNMENTS.indexOf(b.autoBalance?'center':b.alignment);
 return {w:ow,h:oh,x:b.padding+Math.floor((ow-minW)*(i%3)/2),y:b.padding+Math.floor((oh-minH)*Math.floor(i/3)/2)};
}
/** Strict validator of the optional presentation shadow tuning (keeps the footprint). */
export function validatePresentationShadowStyle(value:unknown):asserts value is PresentationShadowStyle {
 const s=record(value);keys(s,['opacity','blur','offset']);
 if(typeof s.opacity!=='number'||!Number.isFinite(s.opacity)||s.opacity<0||s.opacity>1)invalid();
 if(!Number.isSafeInteger(s.blur)||(s.blur as number)<1||(s.blur as number)>17)invalid();
 if(!Number.isSafeInteger(s.offset)||(s.offset as number)<0||(s.offset as number)>30)invalid();
}
