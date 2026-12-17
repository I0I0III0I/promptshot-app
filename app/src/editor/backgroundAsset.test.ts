// @vitest-environment jsdom
import {expect,it,vi} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {readBackgroundAsset} from './backgroundAsset';
it('rejects MIME/bytes/budget before browser decode',async()=>{
 const decode=vi.fn();Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:decode});
 await expect(readBackgroundAsset(new File(['x'],'bad.jpg',{type:'image/jpeg'}))).rejects.toThrow();
 await expect(readBackgroundAsset(new File(['not PNG'],'bad.png',{type:'image/png'}))).rejects.toThrow();
 const large=new File([],'huge.png',{type:'image/png'});Object.defineProperty(large,'size',{value:16*1024*1024+1});await expect(readBackgroundAsset(large)).rejects.toThrow();
 const png=createCanvas(2,2).toBuffer('image/png');const file=new File([new Uint8Array(png)],'valid.png',{type:'image/png'});
 await expect(readBackgroundAsset(file,134217728)).rejects.toThrow(/128/);
 await expect((readBackgroundAsset as any)(file,0,64*1024*1024,0)).rejects.toThrow(/64/);
 await expect((readBackgroundAsset as any)(file,0,0,256)).rejects.toThrow(/256/);expect(decode).not.toHaveBeenCalled();
});
it('admits real JPEG through decode and PNG canonicalization, never renamed bytes',async()=>{
 const jpeg=createCanvas(2,2).toBuffer('image/jpeg');
 Object.defineProperty(HTMLImageElement.prototype,'naturalWidth',{configurable:true,get:()=>2});Object.defineProperty(HTMLImageElement.prototype,'naturalHeight',{configurable:true,get:()=>2});
 const decode=vi.fn(async()=>{});Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:decode});
 const png=createCanvas(2,2).toDataURL('image/png');
 const ctx=vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn()} as any);
 const url=vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue(png);
 try{const asset=await readBackgroundAsset(new File([new Uint8Array(jpeg)],'real.jpg',{type:'image/jpeg'}));expect(asset.fill.ref).toBe(png);expect(decode).toHaveBeenCalledOnce();
 decode.mockClear();await expect(readBackgroundAsset(new File([new Uint8Array(jpeg)],'renamed.png',{type:'image/png'}))).rejects.toThrow();expect(decode).not.toHaveBeenCalled();
 }finally{ctx.mockRestore();url.mockRestore();}
});
it('retains exact embedded bytes and rejects decoded-size mismatches',async()=>{
 const png=createCanvas(2,2).toBuffer('image/png');const file=new File([new Uint8Array(png)],'valid.png',{type:'image/png'});
 Object.defineProperty(HTMLImageElement.prototype,'naturalWidth',{configurable:true,get:()=>3});Object.defineProperty(HTMLImageElement.prototype,'naturalHeight',{configurable:true,get:()=>2});
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 await expect(readBackgroundAsset(file)).rejects.toThrow(/Dimensions/);
 Object.defineProperty(HTMLImageElement.prototype,'naturalWidth',{configurable:true,get:()=>2});
 const draw=vi.fn();const spy=vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:draw} as any);
 try{const asset=await readBackgroundAsset(file);expect(asset.fill).toEqual({type:'image',w:2,h:2,ref:`data:image/png;base64,${png.toString('base64')}`,fit:'cover'});expect(draw).toHaveBeenCalledOnce();}finally{spy.mockRestore();}
});
