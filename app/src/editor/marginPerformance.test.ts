import {it,expect} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {exportRaster} from './exportRaster';
import {createDocument} from './model/ops';
import type {Background} from './model/types';
it('measures the real raster path for a synthetic 1080p/4K margin sweep (not native input latency)',()=>{
 for(const [w,h] of [[1920,1080],[3840,2160]])for(const kind of ['solid','preset'] as const){
 const source=createCanvas(w,h);source.getContext('2d').fillStyle='#abcdef';source.getContext('2d').fillRect(0,0,w,h);
 const samples:any[]=[];
 for(const padding of [64,80,96,112,128]){
 let allocated=0,readMs=0,putMs=0,readBytes=0;
 const create=(cw:number,ch:number)=>{allocated+=cw*ch*4;const c=createCanvas(cw,ch);const ctx=c.getContext('2d');const proxy=new Proxy(ctx,{get(target,key){const f=Reflect.get(target,key,target);if(key==='getImageData'||key==='putImageData')return (...a:any[])=>{const t=performance.now();const r=f.apply(target,a);if(key==='getImageData'){readMs+=performance.now()-t;readBytes+=r.data.byteLength;}else putMs+=performance.now()-t;return r;};return typeof f==='function'?f.bind(target):f;}});return {getContext:()=>proxy} as unknown as HTMLCanvasElement;};
 // Actual canvas objects are required by drawImage: time readback separately using native method wrappers.
 const nativeCreate=(cw:number,ch:number)=>{allocated+=cw*ch*4;const c=createCanvas(cw,ch),ctx=c.getContext('2d');const get=ctx.getImageData.bind(ctx),put=ctx.putImageData.bind(ctx);ctx.getImageData=((...a:any[])=>{const t=performance.now(),r=(get as any)(...a);readMs+=performance.now()-t;readBytes+=r.data.byteLength;return r;}) as any;ctx.putImageData=((...a:any[])=>{const t=performance.now();(put as any)(...a);putMs+=performance.now()-t;}) as any;return c as unknown as HTMLCanvasElement;};
 void create;
 const background:Background={version:1,padding,ratio:'16:9',alignment:'center',fill:kind==='solid'?{type:'solid',color:'#123456'}:{type:'preset',id:'tide'}};
 const t=performance.now();const r=exportRaster({...createDocument({w,h,ref:'SYNTH'}),background},source as unknown as CanvasImageSource,{light:'#ffffff',dark:'#000000'},()=>undefined,nativeCreate);
 samples.push({padding,totalMs:performance.now()-t,readMs,putMs,allocatedCanvasBytes:allocated,readBytes,output:[r.w,r.h]});expect(r.rgba.length).toBe(r.w*r.h*4);
 }
 console.log(JSON.stringify({phase:'baseline-export-per-input',w,h,kind,samples}));
 }
},30000);
