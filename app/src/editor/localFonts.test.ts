import {expect,it,vi} from 'vitest';
import {LocalFonts, missingLocalFonts} from './localFonts';
it('validates format and budgets before decode, uses content-derived safe names, and releases faces',async()=>{
 const faces={add:vi.fn(),delete:vi.fn()};let loads=0;
 const factory=vi.fn((family:string)=>({family,load:async()=>{loads++;return {family};}}));
 const fonts=new LocalFonts(faces as any,factory as any);
 const file=(bytes:number[],name='bad";url(x).ttf')=>({name,size:bytes.length,arrayBuffer:async()=>new Uint8Array(bytes).buffer}) as File;
 await expect(fonts.import(file([0,0,0,0]))).rejects.toThrow(/format/i);expect(loads).toBe(0);
 const asset=await fonts.import(file([0,1,0,0,1]));expect(asset.family).toMatch(/^PSLocal_[a-f0-9]{64}$/);
 expect(asset.label).not.toMatch(/[";()]/);expect(loads).toBe(1);
 expect((await fonts.import(file([0,1,0,0,1]))).family).toBe(asset.family);expect(loads).toBe(1);
 expect(missingLocalFonts([{type:'text',style:'plain',fontFamily:asset.family}] as any,new Set())).toEqual([asset.family]);
 fonts.dispose();expect(faces.delete).toHaveBeenCalledTimes(1);
});
it('does not retain failed faces or oversized files',async()=>{
 const faces={add:vi.fn(),delete:vi.fn()};const factory=vi.fn(()=>({load:async()=>{throw Error('FontFace refusée');}}));const fonts=new LocalFonts(faces as any,factory as any);
 await expect(fonts.import({name:'a.ttf',size:9*1024*1024} as File)).rejects.toThrow(/8 Mo/);expect(factory).not.toHaveBeenCalled();
 const bomb=new Uint8Array(48);bomb.set([119,79,70,50]);new DataView(bomb.buffer).setUint32(16,64*1024*1024);
 await expect(fonts.import({name:'bomb.woff2',size:48,arrayBuffer:async()=>bomb.buffer} as File)).rejects.toThrow(/décompressée/);expect(factory).not.toHaveBeenCalled();
 await expect(fonts.import({name:'a.ttf',size:4,arrayBuffer:async()=>new Uint8Array([0,1,0,0]).buffer} as File)).rejects.toThrow(/FontFace/);expect(faces.add).not.toHaveBeenCalled();
});
