import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createDocument,rotate,flip} from './model/ops';
import {parse,serialize,type PshotFile} from './model/pshot';
import {IDENTITY,type Annotation,type Background,type EditorDocument} from './model/types';
import {backgroundGeometry} from './model/background';
import {exportRaster} from './exportRaster';
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
const b:Background={version:1,padding:3,ratio:'16:9',alignment:'bottom-right',fill:{type:'solid',color:'#123456'}};
const render=(d:EditorDocument,s:unknown)=>exportRaster(d,s as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
it.each(['blur','pixelate'] as const)('applies %s and ordered overlays before inward crop and background, across rotations and flips',type=>{
 const s=createCanvas(32,16),ctx=s.getContext('2d');ctx.fillStyle='#ff0000';ctx.fillRect(0,0,32,16);
 for(let y=0;y<16;y++)for(let x=8;x<24;x++){ctx.fillStyle=(x+y)%2?'#fff':'#000';ctx.fillRect(x,y,1,1);}
 const base={id:'privacy',transform:IDENTITY,color:'#000000' as const,thickness:1,opacity:0,x:8,y:0,w:16,h:16};
 const mask:Annotation=type==='blur'?{...base,type,radius:8,mode:'soft'}:{...base,type,blockSize:8,seed:42};
 const top:Annotation={id:'top',type:'rectFill',transform:IDENTITY,color:'#00FF00',thickness:1,opacity:1,x:12,y:4,w:4,h:4};
 const initial={...createDocument({w:32,h:16,ref:'SYNTH'}),annotations:[mask,top],crop:{x:8.2,y:.2,w:15.6,h:15.6}};
 for(let turns=0;turns<4;turns++)for(const axis of ['horizontal','vertical'] as const){
  let d:EditorDocument=initial;for(let t=0;t<turns;t++)d=rotate(d);d=flip(d,axis);
  const plain=render(d,s),decorated={...d,background:b};
  const f:PshotFile={format:'pshot',version:1,image:{w:32,h:16,png:s.toDataURL('image/png').split(',')[1]},document:decorated};
  const out=render(parse(serialize(f)).document,s),g=backgroundGeometry(plain.w,plain.h,b);
  expect([out.w,out.h]).toEqual([g.w,g.h]);expect([plain.w,plain.h]).toEqual([14,14]);
  for(let y=0;y<out.h;y++)for(let x=0;x<out.w;x++){
   const actual=Array.from(out.rgba.slice((y*out.w+x)*4,(y*out.w+x)*4+4));
   if(x>=g.x&&x<g.x+plain.w&&y>=g.y&&y<g.y+plain.h){
    const i=((y-g.y)*plain.w+x-g.x)*4;expect(actual).toEqual(Array.from(plain.rgba.slice(i,i+4)));expect(actual).not.toEqual([255,0,0,255]);
   }else expect(actual).toEqual([18,52,86,255]);
  }
 }
});
it.each(['auto','1:1','4:3','16:9','9:16'] as const)('sizes a 4K source without shrinking for %s',ratio=>{
 const g=backgroundGeometry(3840,2160,{...b,padding:64,ratio});expect(g.w).toBeGreaterThanOrEqual(3968);expect(g.h).toBeGreaterThanOrEqual(2288);
 if(ratio==='auto')expect([g.w,g.h]).toEqual([3968,2288]);else{const [rw,rh]=ratio.split(':').map(Number);expect(g.w*rh).toBe(g.h*rw);expect(g.w-rw<3968||g.h-rh<2288).toBe(true);}
});
it('rejects output pixel and ratio expansion budgets before canvas allocation',()=>{
 for(const [w,h,padding,ratio] of [[8192,8192,1,'auto'],[16384,1,0,'16:9'],[100,100,9000,'auto']] as const){
  const d={...createDocument({w,h,ref:'SYNTH'}),background:{...b,padding,ratio}};let count=0;
  expect(()=>exportRaster(d,{} as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,(w,h)=>{count++;return factory(w,h);})).toThrow();expect(count).toBe(0);
 }
});
it('rejects an empty inward crop even when padding would make the output nonempty',()=>{
 const d={...createDocument({w:4,h:4,ref:'SYNTH'}),crop:{x:.2,y:.2,w:.5,h:.5},background:b};expect(()=>render(d,{})).toThrow(/vide/);
});
