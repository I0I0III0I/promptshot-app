import {expect,it} from 'vitest';
import {createCanvas,type Canvas} from '@napi-rs/canvas';
import {createDocument} from './model/ops';
import {IDENTITY,type LineAnnotation,type Matrix} from './model/types';
import {parse,serialize,type PshotFile} from './model/pshot';
import {arrowGeometry} from './arrowGeometry';
import {arrowHandlePoints,moveArrowHandle} from './arrowEditing';
import {imageDimensions,resizeImage} from './imageLayers';
import {renderComposite} from './compositeDrawing';
import {createWorkspace,workspaceBounds} from './workspace';
const line:LineAnnotation={id:'line',type:'line',color:'#12AB89',thickness:4,opacity:1,transform:IDENTITY,start:{x:20,y:80},end:{x:180,y:80}};
const source=createCanvas(200,100),blank=source.toBuffer('image/png').toString('base64');
const file=(a:LineAnnotation):PshotFile=>({format:'pshot',version:1,image:{w:200,h:100,png:blank},document:{...createDocument({w:200,h:100,ref:'SYNTH'}),annotations:[a]}});
const raster=(a:LineAnnotation)=>{const c=createCanvas(200,100);renderComposite(c.getContext('2d') as unknown as CanvasRenderingContext2D,file(a).document,source as unknown as CanvasImageSource,{light:'#FFFFFF',dark:'#000000'});return c;};
it('roundtrips legacy straight lines unchanged and optional control, validates malformed controls',()=>{
 const old=file(line),curved=moveArrowHandle(line,'middle',{x:100,y:40});
 expect(parse(serialize(old))).toEqual(old);expect(parse(serialize(old)).document.annotations[0]).not.toHaveProperty('control');
 expect(arrowGeometry(line).points).toEqual([line.start,line.end]);
 expect(parse(serialize(file(curved))).document.annotations[0]).toEqual(curved);
 expect(()=>serialize(file({...curved,control:{x:NaN,y:0}}))).toThrow();
 expect(()=>parse(JSON.stringify(file({...curved,control:{x:1,y:2,extra:1} as any})))).toThrow();
});
it.each([{transform:[1,0,0,1,0,0] as Matrix},{transform:[0,2,-3,0,100,20] as Matrix},{transform:[-2,0.2,0.4,3,20,10] as Matrix}])('shares affine curve handles and has no trimmed shaft or arrowheads ($transform)',({transform})=>{
 const a={...line,transform},point={x:90,y:35},curved=moveArrowHandle(a,'middle',point),g=arrowGeometry(curved);
 expect(arrowHandlePoints(curved).middle.x).toBeCloseTo(point.x);expect(arrowHandlePoints(curved).middle.y).toBeCloseTo(point.y);expect(curved.transform).toBe(transform);
 expect(g.points).toHaveLength(33);expect(g.heads).toEqual([]);expect(g.shaftPoints).toEqual(g.points);expect(g.points[0]).toEqual(a.start);expect(g.points.at(-1)).toEqual(a.end);
});
it('raster export paints the custom colour at the curve midpoint, not the old chord; reopened raster is byte-identical',()=>{
 const curved=moveArrowHandle(line,'middle',{x:100,y:40});const before=raster(line),after=raster(curved);
 const at=(c:Canvas,x:number,y:number)=>Array.from(c.getContext('2d').getImageData(x,y,1,1).data);
 expect(at(before,100,80)).toEqual([18,171,137,255]);expect(at(before,100,40)[3]).toBe(0);
 expect(at(after,100,40)).toEqual([18,171,137,255]);expect(at(after,100,80)[3]).toBe(0);
 const reopened=parse(serialize(file(curved))).document.annotations[0] as LineAnnotation;expect(raster(reopened).toBuffer('image/png')).toEqual(after.toBuffer('image/png'));
 const outside={...curved,control:{x:100,y:-300}};expect(workspaceBounds(createWorkspace(file(outside).document)).y).toBeLessThan(-100);
});
it('resizes only the requested image footprint under rotated/sheared/reflected placement',()=>{
 const doc={...file(line).document,sources:[{w:200,h:100,ref:'SYNTH-extra',transform:[0,1,-2,0,420,15] as Matrix}]};
 const after=resizeImage(doc,1,100,50);expect(imageDimensions(after,1).w).toBeCloseTo(100);expect(imageDimensions(after,1).h).toBeCloseTo(50);
 expect(after.image).toBe(doc.image);expect(after.annotations).toBe(doc.annotations);expect(after.w).toBe(doc.w);expect(after.sources![0].w).toBe(200);expect(after.sources![0].h).toBe(100);expect(after.sources![0].ref).toBe(doc.sources[0].ref);
 expect(()=>resizeImage(doc,1,0,50)).toThrow();expect(()=>resizeImage(doc,1,16384,16384)).toThrow();expect(()=>resizeImage(doc,2,100,50)).toThrow();
});
it('raster makes selected-image resize visible without resampling the stored original or changing peers',()=>{
 const red=createCanvas(200,100),blue=createCanvas(200,100);red.getContext('2d').fillStyle='#12AB89';red.getContext('2d').fillRect(0,0,200,100);blue.getContext('2d').fillStyle='#123456';blue.getContext('2d').fillRect(0,0,200,100);
 const d={...createDocument({w:200,h:100,ref:'red'}),w:420,sources:[{w:200,h:100,ref:'blue',transform:[1,0,0,1,220,0] as Matrix}]};
 const paint=(doc:typeof d)=>{const c=createCanvas(420,100);renderComposite(c.getContext('2d') as unknown as CanvasRenderingContext2D,doc,red as unknown as CanvasImageSource,{light:'#FFFFFF',dark:'#000000'},()=>blue as unknown as CanvasImageSource);return c.getContext('2d');};
 const before=paint(d),after=paint(resizeImage(d,1,100,50) as typeof d);
 expect(Array.from(before.getImageData(370,70,1,1).data)).toEqual([18,52,86,255]);expect(after.getImageData(370,70,1,1).data[3]).toBe(0);expect(Array.from(after.getImageData(250,25,1,1).data)).toEqual([18,52,86,255]);expect(Array.from(after.getImageData(10,10,1,1).data)).toEqual([18,171,137,255]);
});
