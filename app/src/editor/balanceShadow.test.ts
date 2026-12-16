import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {backgroundGeometry} from './model/background';
import {createDocument} from './model/ops';
import {exportRaster} from './exportRaster';
import {parse,serialize,type PshotFile} from './model/pshot';
import type {Background,EditorDocument} from './model/types';
const bg:Background={version:1,padding:3,ratio:'16:9',alignment:'bottom-right',fill:{type:'solid',color:'#ffffff'}};
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it('Auto Balance centers the entire frame without changing padding, ratio or resolution',()=>{
 const balanced={...bg,autoBalance:true};
 expect(backgroundGeometry(5,3,balanced)).toEqual({w:16,h:9,x:5,y:3});
 expect(backgroundGeometry(5,3,{...balanced,autoBalance:false})).toEqual({w:16,h:9,x:8,y:3});
 expect(bg.padding).toBe(3);
});
it('presentation shadow expands finite bounds, leaves source opaque pixels 1:1, and off restores the original',()=>{
 const s=createCanvas(3,2),c=s.getContext('2d');c.fillStyle='#ff0000';c.fillRect(0,0,3,2);
 const d=createDocument({w:3,h:2,ref:'SYNTH'});
 const render=(doc:EditorDocument)=>exportRaster(doc,s as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
 const off=render(d),on=render({...d,presentationShadow:true});
 expect([on.w,on.h]).toEqual([105,104]);
 for(let y=0;y<2;y++)for(let x=0;x<3;x++)expect(Array.from(on.rgba.slice(((y+21)*on.w+x+51)*4,((y+21)*on.w+x+51)*4+4))).toEqual([255,0,0,255]);
 // A six-pixel source can quantize its diffuse shadow to zero at 8-bit alpha.
 const large=createCanvas(30,20);large.getContext('2d').fillRect(0,0,30,20);
 const visible=exportRaster({...createDocument({w:30,h:20,ref:'SYNTH'}),presentationShadow:true},large as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
 expect(visible.rgba.some((v,i)=>i%4===3&&v>0&&v<255)).toBe(true);
 expect(render({...d,presentationShadow:false})).toEqual(off);
 expect(d.image).toEqual({w:3,h:2,ref:'SYNTH',transform:[1,0,0,1,0,0]});
});
it('roundtrips optional controls without changing legacy files or original PNG',()=>{
 const c=createCanvas(5,3),f:PshotFile={format:'pshot',version:1,image:{w:5,h:3,png:c.toDataURL('image/png').split(',')[1]},document:createDocument({w:5,h:3,ref:'SYNTH'})};
 const d={...f.document,background:{...bg,autoBalance:true},presentationShadow:true};
 expect(parse(serialize({...f,document:d})).document).toEqual(d);
 for(const enabled of [true,false])expect(parse(serialize({...f,document:{...d,presentationShadow:enabled,background:{...bg,autoBalance:enabled}}})).document).toEqual({...d,presentationShadow:enabled,background:{...bg,autoBalance:enabled}});
 expect(parse(serialize(f))).toEqual(f);
 for(const bad of [null,1,'yes',{}])expect(()=>parse(JSON.stringify({...f,document:{...d,presentationShadow:bad}}))).toThrow();
});
