import {it,expect} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {exportRaster} from './exportRaster';
import {createMarginRenderer} from './marginPreview';
import {createDocument} from './model/ops';
import type {Background} from './model/types';
it('measures actual raster, readback, allocation and display-copy for synthetic 1080p/4K margin sweeps (not native latency)',()=>{
 for(const [w,h] of [[1920,1080],[3840,2160]])for(const kind of ['solid','preset'] as const){
  const source=createCanvas(w,h);source.getContext('2d').fillStyle='#abcdef';source.getContext('2d').fillRect(0,0,w,h);
  const doc=createDocument({w,h,ref:'SYNTH'}),colors={light:'#ffffff',dark:'#000000'};
  let allocated=0,readMs=0,putMs=0,readBytes=0;
  const reset=()=>{allocated=0;readMs=0;putMs=0;readBytes=0;};
  const create=(cw:number,ch:number)=>{
   allocated+=cw*ch*4;const c=createCanvas(cw,ch),ctx=c.getContext('2d');
   const get=ctx.getImageData.bind(ctx),put=ctx.putImageData.bind(ctx);
   ctx.getImageData=((...a:any[])=>{const t=performance.now(),r=(get as any)(...a);readMs+=performance.now()-t;readBytes+=r.data.byteLength;return r;}) as any;
   ctx.putImageData=((...a:any[])=>{const t=performance.now();(put as any)(...a);putMs+=performance.now()-t;}) as any;
   return c as unknown as HTMLCanvasElement;
  };
  const background=(padding:number):Background=>({version:1,padding,ratio:'16:9',alignment:'center',fill:kind==='solid'?{type:'solid',color:'#123456'}:{type:'preset',id:'tide'}});
  const before=[];
  for(const padding of [64,80,96,112,128]){
   reset();const t=performance.now(),r=exportRaster({...doc,background:background(padding)},source as unknown as CanvasImageSource,colors,()=>undefined,create);
   before.push({padding,totalMs:performance.now()-t,readMs,putMs,allocatedCanvasBytes:allocated,readBytes,output:[r.w,r.h]});
  }
  reset();const start=performance.now(),render=createMarginRenderer(doc,source as unknown as CanvasImageSource,colors,()=>undefined,create);
  const preparation={ms:performance.now()-start,allocatedCanvasBytes:allocated,readBytes};
  const after=[];
  for(const padding of [64,80,96,112,128]){
   reset();const t=performance.now(),tile=render(background(padding),472),renderMs=performance.now()-t;
   const display=createCanvas(tile.width,tile.height),copy=performance.now();display.getContext('2d').drawImage(tile as any,0,0);const displayCopyMs=performance.now()-copy;
   after.push({padding,renderMs,displayCopyMs,totalMs:renderMs+displayCopyMs,readMs,putMs,allocatedCanvasBytes:allocated,readBytes,output:[tile.width,tile.height]});
   expect(readBytes).toBe(0);expect(allocated).toBeLessThanOrEqual(472*472*4);
  }
  console.log(JSON.stringify({phase:'paired-raster-comparison',w,h,kind,before,preparation,after}));
 }
},30000);
