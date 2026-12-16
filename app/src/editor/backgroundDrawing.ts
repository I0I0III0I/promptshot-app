import type {Background} from './model/types';
import {BACKGROUND_PRESETS} from './model/backgroundPresets';
import {outputDimensions} from './model/background';
const rgb=(s:string):number[]=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
/** CSS legacy sRGB interpolation, sampled at output pixel centers.
 * 135deg uses the CSS magic-corner line, not corner-to-corner Canvas geometry.
 * Ellipse radii 120% width / 90% height; fade reaches transparent at 60%.
 * Transparent stop interpolates premultiplied alpha over the reference base. */
export function paintBackground(ctx:CanvasRenderingContext2D,w:number,h:number,fill:Background['fill'],bitmap?:CanvasImageSource):void {
 outputDimensions(w,h);
 if(fill.type==='image'){
  if(!bitmap)throw new Error('Image de fond indisponible (background)');
  const scale=(fill.fit==='cover'?Math.max:Math.min)(w/fill.w,h/fill.h),dw=fill.w*scale,dh=fill.h*scale;
  ctx.drawImage(bitmap,(w-dw)/2,(h-dh)/2,dw,dh);return;
 }
 const def=fill.type==='solid'?{kind:'solid' as const,color:fill.color}:BACKGROUND_PRESETS[fill.id];
 if(def.kind==='solid'){ctx.fillStyle=def.color;ctx.fillRect(0,0,w,h);return;}
 const image=ctx.createImageData(w,h),data=image.data;
 const stops=def.kind==='linear'?def.stops.map(rgb):[rgb(def.color),rgb('#0C0C0F')];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let t:number;
  if(def.kind==='linear')t=Math.max(0,Math.min(1,.5+((x+.5-w/2)+(y+.5-h/2))/(w+h)))*(stops.length-1);
  else t=Math.min(1,Math.hypot((x+.5-def.x*w)/(1.2*w),(y+.5-def.y*h)/(.9*h))/.6);
  const lo=Math.min(Math.floor(t),stops.length-2),f=t-lo,i=(y*w+x)*4;
  for(let c=0;c<3;c++)data[i+c]=Math.round(stops[lo][c]*(1-f)+stops[lo+1][c]*f);
  data[i+3]=255;
 }
 ctx.putImageData(image,0,0);
}
