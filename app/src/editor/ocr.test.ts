import {expect,it,vi} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {recognizeFinalDocument} from './ocr';
import {exportRaster} from './exportRaster';
import {createDocument} from './model/ops';
import {IDENTITY,type Annotation} from './model/types';
const colors={light:'#FFFFFF',dark:'#000000'};
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
it.each(['blur','pixelate'] as const)('IPC sees only final cropped %s raster, no originals or metadata',async type=>{
 const source=createCanvas(100,40),ctx=source.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,100,40);ctx.fillStyle='#000000';ctx.fillText('SYNTH SECRET',0,20);
 const base=createDocument({w:100,h:40,ref:'PRIVATE ORIGINAL'});
 const mask={id:'mask',transform:IDENTITY,color:'#000000',thickness:1,opacity:1,x:0,y:0,w:80,h:40};
 const annotation:Annotation=type==='blur'?{...mask,color:'#000000',type,radius:12,mode:'secure'}:{...mask,color:'#000000',type,blockSize:8,seed:42};
 const doc={...base,annotations:[annotation],crop:{x:1.2,y:0,w:70.6,h:40}};
 const expected=exportRaster(doc,source as unknown as CanvasImageSource,colors,()=>undefined,factory);
 const invoke=vi.fn().mockResolvedValue({language:'fr-FR',text:'été français',lines:['été français']});
 const result=await recognizeFinalDocument(doc,source as unknown as CanvasImageSource,colors,()=>undefined,'fr-FR',invoke,factory);
 expect(result.text).toBe('été français');const [command,args]=invoke.mock.calls[0];expect(command).toBe('editor_ocr');
 expect(Object.keys(args.request).sort()).toEqual(['h','language','rgba','w']);expect([args.request.w,args.request.h]).toEqual([69,40]);
 expect(Uint8Array.from(atob(args.request.rgba),(c:string)=>c.charCodeAt(0))).toEqual(new Uint8Array(expected.rgba));
 expect(JSON.stringify(args)).not.toContain('PRIVATE');
 const original=exportRaster({...doc,annotations:[]},source as unknown as CanvasImageSource,colors,()=>undefined,factory);expect(expected.rgba).not.toEqual(original.rgba);
});
it('fails closed on transparent/partial pixels without sending hidden RGB or invoking native',async()=>{
 const source=createCanvas(2,2);const invoke=vi.fn();
 await expect(recognizeFinalDocument(createDocument({w:2,h:2,ref:'secret'}),source as unknown as CanvasImageSource,colors,()=>undefined,'en-US',invoke,factory)).rejects.toThrow(/opaque/);
 expect(invoke).not.toHaveBeenCalled();
});
it('propagates controlled native errors without fallback or retry',async()=>{
 const source=createCanvas(1,1);source.getContext('2d').fillRect(0,0,1,1);const failure={code:'language_unavailable',message:'Langue indisponible'};const invoke=vi.fn().mockRejectedValue(failure);
 await expect(recognizeFinalDocument(createDocument({w:1,h:1,ref:'secret'}),source as unknown as CanvasImageSource,colors,()=>undefined,'fr-FR',invoke,factory)).rejects.toEqual(failure);expect(invoke).toHaveBeenCalledTimes(1);
});
it('E15 : rattache la taille de l’image reconnue aux boîtes de lignes renvoyées par le natif',async()=>{
 const source=createCanvas(30,20),ctx=source.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,30,20);
 const doc=createDocument({w:30,h:20,ref:'x'});
 const invoke=vi.fn().mockResolvedValue({language:'fr-FR',text:'A',lines:['A'],boxes:[[2,3,10,8]]});
 const result=await recognizeFinalDocument(doc,source as unknown as CanvasImageSource,colors,()=>undefined,'fr-FR',invoke,factory);
 expect(result).toMatchObject({boxes:[[2,3,10,8]],w:30,h:20});
 const plain=vi.fn().mockResolvedValue({language:'fr-FR',text:'A',lines:['A']});
 expect(await recognizeFinalDocument(doc,source as unknown as CanvasImageSource,colors,()=>undefined,'fr-FR',plain,factory)).not.toHaveProperty('w');
});
