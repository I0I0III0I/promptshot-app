import { expect, it } from 'vitest';
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { renderComposite } from './compositeDrawing';
import { exportRaster } from './exportRaster';
import { createDocument, rotate, flip, resize } from './model/ops';
import { IDENTITY, type Annotation, type EditorDocument } from './model/types';

const colors={light:'#FFFFFF',dark:'#16161B'};
const rect={id:'outline',type:'rect' as const,x:10,y:10,w:60,h:40,transform:IDENTITY,color:'#FF4B3E' as const,thickness:2,opacity:1,shadow:false};
// Geometry oracles below compare exact pixels: the default soft shadow (A10) is off here.
const source=createCanvas(100,80);
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
const doc=(annotations:readonly Annotation[]):EditorDocument=>({...createDocument({w:100,h:80,ref:'SYNTH-private'}),annotations});
const composite=(d:EditorDocument)=>{
  const canvas=createCanvas(d.w,d.h);
  renderComposite(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,d,source as unknown as CanvasImageSource,colors);
  return canvas;
};
const bytes=(canvas:Canvas)=>canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
const pixel=(data:Uint8ClampedArray,w:number,x:number,y:number)=>Array.from(data.slice((y*w+x)*4,(y*w+x)*4+4));

it('renders rounded outline pixels under the full affine transform; zero/absent remain exact legacy pixels',()=>{
  const legacy=composite(doc([rect]));
  expect(bytes(composite(doc([{...rect,radius:0}])))).toEqual(bytes(legacy));
  const rounded=composite(doc([{...rect,radius:20}]));
  expect(pixel(bytes(rounded),100,10,10)).toEqual([0,0,0,0]);
  expect(pixel(bytes(rounded),100,40,10)).toEqual([255,75,62,255]);
  expect(bytes(rounded)).not.toEqual(bytes(legacy));
  for(const radius of [4,20]) {
    const transformed=resize(flip(rotate(doc([{...rect,radius}])),'horizontal'),120,90);
    const a=transformed.annotations[0];
    const oracle=createCanvas(transformed.w,transformed.h),c=oracle.getContext('2d');
    c.setTransform(...a.transform);c.strokeStyle=rect.color;c.lineWidth=rect.thickness;c.lineCap='round';c.lineJoin='round';
    c.beginPath();c.roundRect(rect.x,rect.y,rect.w,rect.h,radius);c.stroke();
    expect(bytes(composite(transformed))).toEqual(bytes(oracle));
  }
});

it('clamps radius for small rectangles consistently with real Konva display and hit geometry',()=>{
  const a={...rect,w:12,h:8,radius:20};
  const rendered=composite(doc([a]));
  expect(bytes(rendered)).toEqual(bytes(composite(doc([{...a,radius:4}]))));
  const node=new KonvaRect({width:a.w,height:a.h,cornerRadius:Math.min(a.radius,a.w/2,a.h/2),stroke:a.color,strokeWidth:a.thickness});
  const canvas=createCanvas(100,80),ctx=canvas.getContext('2d');
  ctx.translate(a.x,a.y);ctx.strokeStyle=a.color;ctx.lineWidth=a.thickness;
  // Konva Rect uses its real scene path for the hit canvas too; no custom rectangular hitFunc.
  const context=new Proxy({fillStrokeShape:()=>ctx.stroke()} as any,{get:(target,key)=>key in target?target[key]:typeof (ctx as any)[key]==='function'?(ctx as any)[key].bind(ctx):(ctx as any)[key]});
  node._sceneFunc(context);
  for(const [x,y] of [[10,10],[16,10],[10,14],[16,14],[22,14]])
    expect(pixel(bytes(rendered),100,x,y)).toEqual(pixel(bytes(canvas),100,x,y));
  expect(node.getClientRect({skipStroke:true})).toMatchObject({width:12,height:8});
});

it.each(['blur','pixelate'] as const)('exports rounded styles only through ordered masked pixels and final crop (%s)',type=>{
  const styled={...rect,radius:20};
  const mask:Annotation=type==='blur'
    ? {...rect,id:'mask',type:'blur',x:0,y:0,w:100,h:80,radius:12,mode:'secure'}
    : {...rect,id:'mask',type:'pixelate',x:0,y:0,w:100,h:80,blockSize:10,seed:42};
  const before=doc([styled,mask]);
  const expected=composite(before).getContext('2d').getImageData(5,5,80,60).data;
  const result=exportRaster({...before,crop:{x:5,y:5,w:80,h:60}},source as unknown as CanvasImageSource,colors,()=>undefined,factory);
  expect(result).toMatchObject({w:80,h:60});
  expect(result.rgba).toEqual(expected);
  const wrongOrder=exportRaster({...doc([mask,styled]),crop:{x:5,y:5,w:80,h:60}},source as unknown as CanvasImageSource,colors,()=>undefined,factory);
  expect(result.rgba).not.toEqual(wrongOrder.rgba);
  for(let i=0;i<result.rgba.length;i+=4)if(result.rgba[i+3]===0)expect(Array.from(result.rgba.slice(i,i+3))).toEqual([0,0,0]);
  expect(Object.keys(result)).toEqual(['w','h','rgba']);
});
