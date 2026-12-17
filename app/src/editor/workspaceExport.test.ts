import {it,expect} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createDocument} from './model/ops';
import {IDENTITY} from './model/types';
import {createWorkspace,setWorkspaceCrop,moveWorkspaceImage,reorderWorkspaceImage} from './workspace';
import {parse,serialize} from './model/pshot';
import {exportWorkspaceRaster} from './workspaceExport';
const colors={light:'#ffffff',dark:'#000000'};
const canvas=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
function source(w:number,h:number,color:string){const c=createCanvas(w,h);c.getContext('2d').fillStyle=color;c.getContext('2d').fillRect(0,0,w,h);return c as unknown as CanvasImageSource;}
function pixel(r:{w:number;rgba:Uint8ClampedArray},x:number,y:number){return Array.from(r.rgba.slice((y*r.w+x)*4,(y*r.w+x+1)*4));}
it('SYNTH paints overlapping primary above additional original without swapping persisted source identity',()=>{
 const doc={...createDocument({w:2,h:2,ref:'SYNTH:red'}),sources:[{w:2,h:2,ref:'SYNTH:blue',transform:IDENTITY}]};
 const before=createWorkspace(doc),red=source(2,2,'#ff0000'),blue=source(2,2,'#0000ff');
 const first=exportWorkspaceRaster(before,red,colors,()=>blue,canvas);
 expect(pixel(first,0,0)).toEqual([0,0,255,255]);
 const after=reorderWorkspaceImage(before,0,1),r=exportWorkspaceRaster(after,red,colors,()=>blue,canvas);
 expect(pixel(r,0,0)).toEqual([255,0,0,255]);expect(after.document).toBe(doc);
 expect(()=>exportWorkspaceRaster({...after,imageOrder:[0,0]},red,colors,()=>blue,canvas)).toThrow('order');
 expect(()=>exportWorkspaceRaster(before,red,colors,()=>undefined,canvas)).toThrow('Source');
});
it('SYNTH refuses huge automatic output before allocation but exports a small negative world crop with background',()=>{
 const doc={...createDocument({w:2,h:2,ref:'SYNTH:red'}),sources:[{w:2,h:2,ref:'SYNTH:blue',transform:[1,0,0,1,-1000000,-1000000] as const}],background:{version:1 as const,padding:1,ratio:'auto' as const,alignment:'center' as const,fill:{type:'solid' as const,color:'#123456' as const}}};
 const before=createWorkspace(doc),allocations:number[][]=[],create=(w:number,h:number)=>{allocations.push([w,h]);return canvas(w,h);};
 const red=source(2,2,'#ff0000'),blue=source(2,2,'#0000ff');
 expect(()=>exportWorkspaceRaster(before,red,colors,()=>blue,create)).toThrow('explicit crop');expect(allocations).toEqual([]);
 const cropped=setWorkspaceCrop(before,{x:-1000000,y:-1000000,w:2,h:2});
 const r=exportWorkspaceRaster(cropped,red,colors,()=>blue,create);
 expect([r.w,r.h]).toEqual([4,4]);expect(allocations.every(([w,h])=>w<=4&&h<=4)).toBe(true);
 expect(pixel(r,0,0)).toEqual([18,52,86,255]);expect(pixel(r,1,1)).toEqual([0,0,255,255]);
 expect(before.document).toBe(doc);expect(doc.crop).toBeNull();
});
it('SYNTH legacy .pshot roundtrip retains negative transforms, annotation data and embedded originals unchanged',()=>{
 const original=createCanvas(2,2),extra=createCanvas(1,1);
 const doc={...createDocument({w:2,h:2,ref:'capture:SYNTH'}),sources:[{w:1,h:1,ref:extra.toDataURL('image/png'),transform:[1,0,0,1,-12,-9] as const,name:'SYNTH extra'}]};
 const file={format:'pshot' as const,version:1 as const,image:{w:2,h:2,png:original.toDataURL('image/png').split(',')[1]},document:doc};
 const reopened=parse(serialize(file));expect(reopened).toEqual(file);
 const workspace=createWorkspace(reopened.document);expect(workspace.imageOrder).toEqual([0,1]);
 expect(workspace.document.sources![0]).toEqual(doc.sources[0]);
});
it('SYNTH rounds automatic fractional world bounds outward and matches an independent detached canvas',()=>{
 const original=source(2,1,'#ff0000');
 const workspace=moveWorkspaceImage(createWorkspace(createDocument({w:2,h:1,ref:'SYNTH:red'})),0,[1,0,0,1,-0.5,-0.5]);
 const r=exportWorkspaceRaster(workspace,original,colors,()=>undefined,canvas);
 expect([r.w,r.h]).toEqual([3,2]);
 const expected=createCanvas(3,2),ctx=expected.getContext('2d');ctx.setTransform(1,0,0,1,0.5,0.5);ctx.drawImage(original as never,0,0,2,1);
 expect(Array.from(r.rgba)).toEqual(Array.from(ctx.getImageData(0,0,3,2).data));
});
it('SYNTH applies privacy before cropping so a one-pixel crop cannot reveal an original sample',()=>{
 const c=createCanvas(4,1),ctx=c.getContext('2d');
 ctx.fillStyle='#000000';ctx.fillRect(0,0,4,1);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1,1);
 const doc={...createDocument({w:4,h:1,ref:'SYNTH:secret'}),annotations:[{id:'mask',type:'pixelate' as const,x:0,y:0,w:4,h:1,blockSize:4,seed:1,transform:[1,0,0,1,-100,-20] as const,color:'#000000' as const,thickness:1,opacity:1}]};
 const moved=moveWorkspaceImage(createWorkspace(doc),0,[1,0,0,1,-100,-20]);
 const crop=setWorkspaceCrop(moved,{x:-100,y:-20,w:1,h:1});
 const r=exportWorkspaceRaster(crop,c as unknown as CanvasImageSource,colors,()=>undefined,canvas);
 expect([r.w,r.h]).toEqual([1,1]);expect(pixel(r,0,0)).toEqual([64,64,64,255]);
});
it('SYNTH exports negative original and outside annotation, not camera or old raster extent',()=>{
 const doc={...createDocument({w:2,h:2,ref:'SYNTH:red'}),annotations:[{id:'outside',type:'rectFill' as const,x:-6,y:-2,w:2,h:2,transform:IDENTITY,color:'#00ff00' as const,thickness:1,opacity:1,shadow:false}]};
 const moved=moveWorkspaceImage(createWorkspace(doc),0,[1,0,0,1,-2,-2]);
 const r=exportWorkspaceRaster({...moved,camera:{x:999,y:999,zoom:0.1}},source(2,2,'#ff0000'),colors,()=>undefined,canvas);
 expect([r.w,r.h]).toEqual([6,2]);
 expect(pixel(r,0,0)).toEqual([0,255,0,255]);expect(pixel(r,5,1)).toEqual([255,0,0,255]);expect(pixel(r,3,1)).toEqual([0,0,0,0]);
 expect(doc.image.transform).toEqual(IDENTITY);
});
