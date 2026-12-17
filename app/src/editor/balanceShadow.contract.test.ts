import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {presentationGeometry,shadowPixels} from './presentationShadow';
import {BACKGROUND_ALIGNMENTS,BACKGROUND_RATIOS} from './model/background';
import {exportRaster} from './exportRaster';
import {createDocument,rotate,crop} from './model/ops';
import type {Background} from './model/types';
const bg:Background={version:1,padding:3,ratio:'16:9',alignment:'bottom-right',fill:{type:'solid',color:'#ffffff'}};
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it('rejects malformed alpha and clipped or fractional shadow bounds',()=>{
 for(const [w,h,ow,oh,x,y] of [[1,1,103,103,51.5,21],[1,1,103,103,0,0],[2,2,104,104,51,21],[1,1,103,103,NaN,21]])expect(()=>shadowPixels(new Uint8ClampedArray(4),w,h,ow,oh,x,y)).toThrow();
});
it.each(BACKGROUND_RATIOS)('preserves ratio %s, centering and all manual alignments with finite shadow bounds',ratio=>{
 for(const alignment of BACKGROUND_ALIGNMENTS){
  const g=presentationGeometry(7,4,{...bg,ratio,alignment,autoBalance:true},true);
  expect(g.x).toBe(Math.floor((g.w-7)/2));expect(g.y).toBe(Math.floor((g.h-4)/2));
  expect(g.x).toBeGreaterThanOrEqual(54);expect(g.y).toBeGreaterThanOrEqual(84);
  if(ratio!=='auto'){const [w,h]=ratio.split(':').map(Number);expect(g.w*h).toBe(g.h*w);}
  const m=presentationGeometry(7,4,{...bg,ratio,alignment},true);
  expect(m.x-51).toBeGreaterThanOrEqual(3);expect(m.y-81).toBeGreaterThanOrEqual(3);
  expect(m.w-m.x-7).toBeGreaterThanOrEqual(54);expect(m.h-m.y-4).toBeGreaterThanOrEqual(84);
 }
});
it('matches an independent finite convolution oracle, alpha only and zero outside',()=>{
 const w=20,h=15,ow=122,oh=117,rgba=new Uint8ClampedArray(w*h*4);for(let i=0;i<w*h;i++){rgba[i*4]=255;rgba[i*4+3]=(i%7===0?128:255);}
 let a=Array(ow*oh).fill(0);for(let y=0;y<h;y++)for(let x=0;x<w;x++)a[(y+51)*ow+x+51]=rgba[(y*w+x)*4+3];
 for(let pass=0;pass<3;pass++)for(const axis of [0,1]){
  const b=Array(a.length).fill(0);
  for(let y=0;y<oh;y++)for(let x=0;x<ow;x++){let sum=0;for(let k=-17;k<=17;k++){const sx=x+(axis===0?k:0),sy=y+(axis===1?k:0);if(sx>=0&&sx<ow&&sy>=0&&sy<oh)sum+=a[sy*ow+sx];}b[y*ow+x]=sum/35;}a=b;
 }
 const out=shadowPixels(rgba,w,h,ow,oh,51,21);
 for(let i=0;i<a.length;i++){expect(out[i*4+3]).toBe(Math.round(a[i]*.65));expect(Array.from(out.slice(i*4,i*4+3))).toEqual([0,0,0]);}
});
it('preflights expanded dimensions before any Canvas allocation',()=>{
 let allocations=0;expect(()=>exportRaster({...createDocument({w:16300,h:1,ref:'SYNTH'}),presentationShadow:true},{} as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,()=>{allocations++;throw Error('allocation');})).toThrow(/Dimensions/);expect(allocations).toBe(0);
});
it('shadows only the inward privacy crop after rotations and masks, independent of UI theme',()=>{
 const s=createCanvas(30,20),ctx=s.getContext('2d');ctx.fillStyle='#f00';ctx.fillRect(0,0,30,20);
 let d=crop(rotate(createDocument({w:30,h:20,ref:'SYNTH'})),{x:1.2,y:2.2,w:12.5,h:14.5});
 d={...d,annotations:[{id:'mask',type:'rectFill',x:0,y:0,w:30,h:30,transform:[1,0,0,1,0,0],thickness:1,opacity:1,color:'#00ff00'}]};
 const render=(shadow:boolean,colors={light:'#fff',dark:'#000'})=>exportRaster({...d,presentationShadow:shadow},s as unknown as CanvasImageSource,colors,()=>undefined,factory);
 const off=render(false),on=render(true);expect(render(true,{light:'#111',dark:'#eee'})).toEqual(on);
 for(let y=0;y<off.h;y++)for(let x=0;x<off.w;x++)expect(Array.from(on.rgba.slice(((y+21)*on.w+x+51)*4,((y+21)*on.w+x+51)*4+4))).toEqual(Array.from(off.rgba.slice((y*off.w+x)*4,(y*off.w+x)*4+4)));
 for(let i=0;i<on.rgba.length;i+=4){expect(on.rgba[i]).toBe(0);expect(on.rgba[i+2]).toBe(0);if(on.rgba[i+3]===0)expect(on.rgba[i+1]).toBe(0);}
});
