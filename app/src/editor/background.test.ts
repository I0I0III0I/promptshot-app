import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {exportRaster} from './exportRaster';
import {createDocument} from './model/ops';
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it('expands only the background around physical source pixels',()=>{
 const source=createCanvas(3,2);source.getContext('2d').fillStyle='#ff0000';source.getContext('2d').fillRect(0,0,3,2);
 const doc={...createDocument({w:3,h:2,ref:'SYNTH'}),background:{version:1,padding:2,ratio:'auto',alignment:'center',fill:{type:'solid',color:'#123456'}}} as Parameters<typeof exportRaster>[0];
 const out=exportRaster(doc,source as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
 expect([out.w,out.h]).toEqual([7,6]);
 const pixel=(x:number,y:number)=>Array.from(out.rgba.slice((y*out.w+x)*4,(y*out.w+x)*4+4));
 expect(pixel(0,0)).toEqual([18,52,86,255]);expect(pixel(2,2)).toEqual([255,0,0,255]);expect(pixel(4,3)).toEqual([255,0,0,255]);expect(pixel(5,3)).toEqual([18,52,86,255]);
});

it.each(['top-left','top','top-right','left','center','right','bottom-left','bottom','bottom-right'] as const)('uses minimal exact integer ratio and %s alignment, center floors odd slack',alignment=>{
 const s=createCanvas(5,2);s.getContext('2d').fillStyle='#ff0000';s.getContext('2d').fillRect(0,0,5,2);
 const doc={...createDocument({w:5,h:2,ref:'SYNTH'}),background:{version:1 as const,padding:1,ratio:'4:3' as const,alignment,fill:{type:'solid' as const,color:'#123456' as const}}};
 const out=exportRaster(doc,s as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
 expect([out.w,out.h]).toEqual([8,6]);
 const index=['top-left','top','top-right','left','center','right','bottom-left','bottom','bottom-right'].indexOf(alignment);
 const x=1+Math.floor((index%3)*1/2),y=1+Math.floor(Math.floor(index/3)*2/2);
 let red=0;for(let py=0;py<out.h;py++)for(let px=0;px<out.w;px++){
 const p=Array.from(out.rgba.slice((py*out.w+px)*4,(py*out.w+px)*4+4));
 if(px>=x&&px<x+5&&py>=y&&py<y+2){expect(p).toEqual([255,0,0,255]);red++;}else expect(p).toEqual([18,52,86,255]);
 }expect(red).toBe(10);
});
it.each([{padding:-1},{padding:0.5},{padding:16384},{ratio:'bad'},{version:2},{alignment:'bad'},{fill:{type:'solid',color:'red'}}])('rejects invalid background before any allocation: %j',patch=>{
 const doc={...createDocument({w:5,h:2,ref:'SYNTH'}),background:{version:1,padding:1,ratio:'auto',alignment:'center',fill:{type:'solid',color:'#123456'},...patch}} as Parameters<typeof exportRaster>[0];
 let allocations=0;expect(()=>exportRaster(doc,{} as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,(w,h)=>{allocations++;return factory(w,h);})).toThrow();expect(allocations).toBe(0);
});
