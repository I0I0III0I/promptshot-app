import {expect,it} from 'vitest';
import {exportRaster} from './exportRaster';
import {createDocument} from './model/ops';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {annotations} from './model/testFixtures';
import {rotate,flip,resize} from './model/ops';
import {IDENTITY,type Annotation} from './model/types';
const colors={light:'#FFFFFF',dark:'#000000'};
const render=(doc:Parameters<typeof exportRaster>[0],source:unknown,resolve:(ref:string)=>CanvasImageSource|undefined=()=>undefined)=>exportRaster(doc,source as CanvasImageSource,colors,resolve,factory);
const pixel=(r:ReturnType<typeof exportRaster>,x:number,y:number)=>Array.from(r.rgba.slice((y*r.w+x)*4,(y*r.w+x)*4+4));
it.each(['blur','pixelate'] as const)('destructively masks earlier text and preserves later annotations (%s)',kind=>{
 const source=createCanvas(200,100);const c=source.getContext('2d');c.fillStyle='#FFFFFF';c.fillRect(0,0,200,100);
 const text={...annotations.find(a=>a.type==='text')!,transform:IDENTITY,x:10,y:20,w:100,h:30,text:'SYNTH SECRET',fontSize:18} as Annotation;
 const baseMask={id:'mask',transform:IDENTITY,color:'#000000' as const,thickness:2,opacity:1,x:0,y:0,w:140,h:80};
 const mask:Annotation=kind==='blur'?{...baseMask,type:'blur',radius:12,mode:'secure'}:{...baseMask,type:'pixelate',blockSize:8,seed:42};
 const top={...annotations.find(a=>a.type==='rectFill')!,x:50,y:40,w:10,h:10,color:'#00FF00'} as Annotation;
 const base=createDocument({w:200,h:100,ref:'SYNTH original'});
 const before=render({...base,annotations:[text]},source),masked=render({...base,annotations:[text,mask]},source);
 expect(masked.rgba).not.toEqual(before.rgba);
 expect(render({...base,annotations:[mask,text]},source).rgba).not.toEqual(masked.rgba);
 const final=render({...base,annotations:[text,mask,top],crop:{x:40,y:30,w:40,h:40}},source);
 expect(pixel(final,15,15)).toEqual([0,255,0,255]);
 expect([final.w,final.h]).toEqual([40,40]);
});
it.each(annotations.map((a,i)=>({a,name:`${a.type}-${a.id}-${i}`})))('real detached raster renders $name under transformed image/crop',({a})=>{
 const source=createCanvas(200,100);const c=source.getContext('2d');
 for(let x=0;x<200;x++){c.fillStyle=Math.floor(x/10)%2?'#FFFFFF':'#000000';c.fillRect(x,0,1,100);}
 // The highlighter multiplies (A13): over a black stripe it is invisible by design, so
 // both strokes span black AND white stripes.
 const annotation=a.type==='pencil'||a.type==='highlighter'?{...a,points:[{x:20,y:20},{x:40,y:30}]}:a;
 const doc=resize(flip(rotate({...createDocument({w:200,h:100,ref:'SYNTH'}),annotations:[annotation]}),'horizontal'),200,100);
 const result=render({...doc,crop:{x:2,y:2,w:196,h:96}},source);
 const without=render({...doc,annotations:[],crop:{x:2,y:2,w:196,h:96}},source);
 expect([result.w,result.h]).toEqual([196,96]);expect(result.rgba).not.toEqual(without.rgba);
});
it.each(['png','jpeg','webp'] as const)('decodes original %s source bytes, composites affine placement and crops without originals',async format=>{
 const original=createCanvas(8,4);original.getContext('2d').fillStyle='#00FF00';original.getContext('2d').fillRect(0,0,8,4);
 const bytes=await (format==='png'?original.encode('png'):original.encode(format));const decoded=await loadImage(bytes);
 const doc={...createDocument({w:8,h:4,ref:'capture:SYNTH-secret'}),w:12,h:8,image:{w:8,h:4,ref:'capture:SYNTH-secret',transform:[0,1,-1,0,4,0] as const},sources:[{w:8,h:4,ref:'SYNTH-'+format,transform:[0,1,-1,0,12,0] as const}],crop:{x:8,y:0,w:4,h:8}};
 const result=render(doc,decoded,ref=>ref===doc.sources[0].ref?decoded as unknown as CanvasImageSource:undefined);
 expect([result.w,result.h]).toEqual([4,8]);expect(pixel(result,1,3)[1]).toBeGreaterThan(250);expect(pixel(result,1,3)[3]).toBe(255);
 expect(()=>render(doc,decoded)).toThrow(/Source image absente/);
 expect(Object.keys(result)).toEqual(['w','h','rgba']);
});
it('contains no pixels outside a rotated, reflected source crop and owns a detached RGBA buffer',()=>{
 const source=createCanvas(4,2),c=source.getContext('2d');c.fillStyle='#FF0000';c.fillRect(0,0,2,2);c.fillStyle='#00FF00';c.fillRect(2,0,2,2);
 const doc=flip(rotate(createDocument({w:4,h:2,ref:'SYNTH'})),'vertical');
 const r=render({...doc,crop:{x:0,y:0,w:2,h:2}},source);
 expect(pixel(r,0,0)).toEqual([0,255,0,255]);expect(pixel(r,1,1)).toEqual([0,255,0,255]);
 c.clearRect(0,0,4,2);expect(pixel(r,0,0)).toEqual([0,255,0,255]);
});
import {vi} from 'vitest';
it('keeps only wholly included pixels for fractional crops and rejects invalid geometry before allocation',()=>{
 const source=createCanvas(4,4);const doc={...createDocument({w:4,h:4,ref:'secret'}),crop:{x:0.2,y:0.2,w:3.6,h:3.6}};
 const result=exportRaster(doc,source as unknown as CanvasImageSource,{light:'#FFFFFF',dark:'#000000'},()=>undefined,factory);
 expect([result.w,result.h]).toEqual([2,2]);
 const create=vi.fn(factory);
 for(const invalid of [{...doc,w:0},{...doc,w:20000},{...doc,crop:{x:NaN,y:0,w:1,h:1}},{...doc,crop:{x:-1,y:0,w:1,h:1}}]){
  expect(()=>exportRaster(invalid,source as unknown as CanvasImageSource,{light:'#FFFFFF',dark:'#000000'},()=>undefined,create)).toThrow();
 }
 expect(create).not.toHaveBeenCalled();
});
it('never exposes a missing original reference in output errors',()=>{
 const source=createCanvas(1,1),doc={...createDocument({w:1,h:1,ref:'private-capture'}),sources:[{w:1,h:1,ref:'SYNTH-PRIVATE-ORIGINAL-BYTES',transform:IDENTITY}]};
 expect(()=>render(doc,source)).toThrowError(/^Source image absente$/);
});
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it('renders full ordered document then crops into new pixels without hidden RGB',()=>{
 const source=createCanvas(4,2);const ctx=source.getContext('2d');ctx.fillStyle='#FF0000';ctx.fillRect(0,0,4,2);
 const doc={...createDocument({w:4,h:2,ref:'secret-original'}),crop:{x:1,y:0,w:2,h:2}};
 const result=exportRaster(doc,source as unknown as CanvasImageSource,{light:'#FFFFFF',dark:'#000000'},()=>undefined,factory);
 expect(result).toEqual({w:2,h:2,rgba:new Uint8ClampedArray([255,0,0,255,255,0,0,255,255,0,0,255,255,0,0,255])});
 expect(source.width).toBe(4);expect(doc.image.ref).toBe('secret-original');
});
