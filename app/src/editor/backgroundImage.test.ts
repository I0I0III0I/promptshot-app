import {expect,it} from 'vitest';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {createDocument} from './model/ops';
import {parse,serialize,type PshotFile} from './model/pshot';
import {exportRaster} from './exportRaster';
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it.each(['cover','contain'] as const)('roundtrips bounded local PNG bytes and renders centered %s without shrinking capture',async fit=>{
 const source=createCanvas(2,2);source.getContext('2d').fillStyle='#00ff00';source.getContext('2d').fillRect(0,0,2,2);
 const bg=createCanvas(2,1),c=bg.getContext('2d');c.fillStyle='#ff0000';c.fillRect(0,0,1,1);c.fillStyle='#0000ff';c.fillRect(1,0,1,1);
 const ref=bg.toDataURL('image/png');
 const f={format:'pshot',version:1,image:{w:2,h:2,png:source.toDataURL('image/png').split(',')[1]},document:{...createDocument({w:2,h:2,ref:'SYNTH'}),background:{version:1,padding:2,ratio:'auto',alignment:'center',fill:{type:'image',w:2,h:1,ref,fit}}}} as unknown as PshotFile;
 const reopened=parse(serialize(f));expect(reopened).toEqual(f);
 const decoded=await loadImage(ref),out=exportRaster(reopened.document,source as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},r=>r===ref?decoded as unknown as CanvasImageSource:undefined,factory);
 expect([out.w,out.h]).toEqual([6,6]);
 const p=(x:number,y:number)=>Array.from(out.rgba.slice((y*out.w+x)*4,(y*out.w+x)*4+4));
 expect(p(2,2)).toEqual([0,255,0,255]);expect(p(3,3)).toEqual([0,255,0,255]);
 if(fit==='contain')expect(p(0,0)).toEqual([0,0,0,0]);else expect(p(0,0)[3]).toBe(255);
 expect(()=>exportRaster(reopened.document,source as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory)).toThrow(/background|fond/i);
});
