import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createMarginRenderer} from './marginPreview';
import {exportRaster} from './exportRaster';
import {createDocument} from './model/ops';
import type {Background} from './model/types';
const create=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it('previews the same negative world crop and original-on-top image order',()=>{
 const source=createCanvas(4,4);source.getContext('2d').fillStyle='#ff0000';source.getContext('2d').fillRect(0,0,4,4);
 const second=createCanvas(4,4);second.getContext('2d').fillStyle='#0000ff';second.getContext('2d').fillRect(0,0,4,4);
 const d={...createDocument({w:4,h:4,ref:'original'}),workspace:{version:1 as const,imageOrder:[1,0]},crop:{x:-1,y:-1,w:6,h:6},sources:[{w:4,h:4,ref:'second',transform:[1,0,0,1,0,0] as const}]};
 const preview=createMarginRenderer(d,source as any,{light:'#fff',dark:'#000'},()=>second as any,create)(undefined,100);
 expect([preview.width,preview.height]).toEqual([6,6]);expect(Array.from(preview.getContext('2d')!.getImageData(2,2,1,1).data)).toEqual([255,0,0,255]);
});
for(const shadow of [false,true])it(`matches exact output for a small confidential crop, shadow=${shadow}`,()=>{
 const source=createCanvas(7,5),ctx=source.getContext('2d');ctx.fillStyle='#ff0000';ctx.fillRect(0,0,7,5);ctx.fillStyle='#ffffff';ctx.fillRect(2,1,3,3);
 const d={...createDocument({w:7,h:5,ref:'SYNTH'}),crop:{x:2,y:1,w:3,h:3},presentationShadow:shadow};
 const colors={light:'#ffffff',dark:'#000000'},resolve=()=>undefined;
 const render=createMarginRenderer(d,source as unknown as CanvasImageSource,colors,resolve,create);
 for(const padding of [0,2,4]){
 const background:Background={version:1,padding,ratio:'auto',alignment:'center',fill:{type:'solid',color:'#123456'}};
 const preview=render(background,1000),expected=exportRaster({...d,background},source as unknown as CanvasImageSource,colors,resolve,create);
 expect([preview.width,preview.height]).toEqual([expected.w,expected.h]);
 expect(Array.from(preview.getContext('2d')!.getImageData(0,0,preview.width,preview.height).data)).toEqual(Array.from(expected.rgba));
 }
});
it('bounds every moving output and avoids source-size allocations/readbacks during subsequent margin updates',()=>{
 const source=createCanvas(1920,1080),d=createDocument({w:1920,h:1080,ref:'SYNTH'});const allocations:number[]=[];
 const render=createMarginRenderer(d,source as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,(w,h)=>{allocations.push(w*h);return create(w,h);});allocations.length=0;
 const samples=[];
 for(const padding of [64,80,96,112,128]){const t=performance.now();const c=render({version:1,padding,ratio:'16:9',alignment:'center',fill:{type:'preset',id:'tide'}},800);samples.push(performance.now()-t);expect(c.width).toBeLessThanOrEqual(800);expect(c.height).toBeLessThanOrEqual(800);}
 expect(Math.max(...allocations)).toBeLessThanOrEqual(800*800);console.log(JSON.stringify({phase:'moving-preview-1080p-gradient',samplesMs:samples,allocatedPixels:allocations}));
});
