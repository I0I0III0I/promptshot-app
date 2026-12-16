import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {backgroundGeometry} from './model/background';
import {DEFAULT_BACKGROUND} from './BackgroundPanel';
import {createDocument} from './model/ops';
import {exportRaster} from './exportRaster';
import {parse,serialize} from './model/pshot';
import type {Background} from './model/types';
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it.each([
 {ratio:'auto',padding:0,g:{w:160,h:100,x:0,y:0}},
 {ratio:'auto',padding:12,g:{w:184,h:124,x:12,y:12}},
 {ratio:'1:1',padding:0,g:{w:160,h:160,x:0,y:30}},
 {ratio:'16:9',padding:0,g:{w:192,h:108,x:16,y:4}},
] as const)('literal margin/ratio contract $ratio / $padding survives persistence and real raster',({ratio,padding,g})=>{
 const background:Background={...DEFAULT_BACKGROUND,ratio,padding,alignment:'center',fill:{type:'solid',color:'#ff0000'}};
 expect(backgroundGeometry(160,100,background)).toEqual(g);
 const source=createCanvas(160,100),ctx=source.getContext('2d');ctx.fillStyle='#00ff00';ctx.fillRect(0,0,160,100);
 const f=parse(serialize({format:'pshot',version:1,image:{w:160,h:100,png:source.toDataURL('image/png').split(',')[1]},document:{...createDocument({w:160,h:100,ref:'SYNTH'}),background}}));
 const out=exportRaster(f.document,source as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
 expect([out.w,out.h]).toEqual([g.w,g.h]);
 for(let y=0;y<g.h;y++)for(let x=0;x<g.w;x++)expect(Array.from(out.rgba.slice((y*g.w+x)*4,(y*g.w+x)*4+4))).toEqual(x>=g.x&&x<g.x+160&&y>=g.y&&y<g.y+100?[0,255,0,255]:[255,0,0,255]);
 expect(f.document.background?.ratio).toBe(ratio);
});
