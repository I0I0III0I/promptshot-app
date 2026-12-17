import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createDocument} from './model/ops';
import {backgroundWithMargin,backgroundGeometry} from './model/background';
import {backgroundContentSize} from './backgroundContentSize';
import {createWorkspace} from './workspace';
import {exportWorkspaceRaster} from './workspaceExport';
import {createMarginRenderer} from './marginPreview';
import {parse,serialize} from './model/pshot';
import type {Background,EditorDocument} from './model/types';
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
const colors={light:'#ffffff',dark:'#000000'};
for(const kind of ['single','multiple-negative','crop-negative','annotation-negative'] as const)for(const ratio of ['auto','1:1','4:3','16:9','9:16'] as const)it(`zero action and positive symmetric borders match preview/export/roundtrip: ${kind}/${ratio}`,()=>{
 const source=createCanvas(160,100);source.getContext('2d').fillStyle='#00ff00';source.getContext('2d').fillRect(0,0,160,100);
 const second=createCanvas(20,10);second.getContext('2d').fillStyle='#0000ff';second.getContext('2d').fillRect(0,0,20,10);
 let doc:EditorDocument=createDocument({w:160,h:100,ref:'SYNTH'});
 if(kind!=='single')doc={...doc,workspace:{version:1,imageOrder:[0,1]},image:{...doc.image,transform:[1,0,0,1,-20,-10]},sources:[{w:20,h:10,ref:second.toDataURL(),transform:[1,0,0,1,160,90]}]};
 if(kind==='crop-negative')doc={...doc,crop:{x:-10.2,y:-5.3,w:110.9,h:70.8}};
 if(kind==='annotation-negative')doc={...doc,annotations:[{id:'outside',type:'rectFill',transform:[1,0,0,1,0,0],color:'#00ff00',thickness:1,opacity:1,x:-35,y:-20,w:10,h:10}]};
 const original=JSON.stringify(doc),resolve=()=>second as unknown as CanvasImageSource;
 const plain=exportWorkspaceRaster(createWorkspace(doc),source as any,colors,resolve,factory),size=backgroundContentSize(doc);
 expect(size).toEqual({w:plain.w,h:plain.h});
 const old:Background={version:1,padding:0,ratio,alignment:'bottom-right',fill:{type:'solid',color:'#ff0000'}};
 const roundtrip=(d:EditorDocument)=>parse(serialize({format:'pshot',version:1,image:{w:160,h:100,png:source.toBuffer('image/png').toString('base64')},document:d})).document;
 expect(roundtrip({...doc,background:old}).background).toEqual(old); // no migration on load
 const zero=backgroundWithMargin(old,0);expect(zero.ratio).toBe('auto');
 const render=createMarginRenderer(doc,source as any,colors,resolve,factory);
 for(const padding of [0,12]){
  const background=backgroundWithMargin(zero,padding),out=exportWorkspaceRaster(createWorkspace(roundtrip({...doc,background})),source as any,colors,resolve,factory),preview=render(background,2000);
  expect([out.w,out.h]).toEqual([plain.w+padding*2,plain.h+padding*2]);
  expect(backgroundGeometry(size.w,size.h,background)).toEqual({w:out.w,h:out.h,x:padding,y:padding});
  expect(Array.from(preview.getContext('2d')!.getImageData(0,0,out.w,out.h).data)).toEqual(Array.from(out.rgba));
  for(let y=0;y<out.h;y++)for(let x=0;x<out.w;x++){
   const p=(y*out.w+x)*4,inside=x>=padding&&x<padding+plain.w&&y>=padding&&y<padding+plain.h;
   if(!inside)expect(Array.from(out.rgba.slice(p,p+4))).toEqual([255,0,0,255]);
   // Source alpha/gaps remain; opaque useful pixels are copied exactly, never scaled/cropped.
   else {const q=((y-padding)*plain.w+x-padding)*4;if(plain.rgba[q+3]===255)expect(Array.from(out.rgba.slice(p,p+4))).toEqual(Array.from(plain.rgba.slice(q,q+4)));}
  }
 }
 expect(JSON.stringify(doc)).toBe(original);
});
