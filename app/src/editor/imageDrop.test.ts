// @vitest-environment jsdom
import {expect,it,vi} from 'vitest';
import {readDroppedImages} from './imageDrop';
it('keeps original bytes and file order, decodes to a stable canvas, rejects unsupported or oversized files',async()=>{
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:vi.fn(async()=>{})},naturalWidth:{configurable:true,get:()=>2},naturalHeight:{configurable:true,get:()=>3}});
 const draw=vi.fn();vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:draw} as any);
 try{
 const result=await readDroppedImages([new File(['original PNG bytes'],'one.png',{type:'image/png'}),new File(['jpeg'],'two.jpg',{type:'image/jpeg'})]);
 expect(result.map(r=>[r.image.w,r.image.h])).toEqual([[2,3],[2,3]]);
 expect(atob(result[0].image.ref.split(',')[1])).toBe('original PNG bytes');
 expect(result[0].canvas.width).toBe(2);expect(result[0].canvas.height).toBe(3);expect(draw).toHaveBeenCalledTimes(2);
 await expect(readDroppedImages([new File(['bad'],'x.svg',{type:'image/svg+xml'})])).rejects.toThrow();
 await expect(readDroppedImages(Array(17).fill(new File(['x'],'x.png',{type:'image/png'})))).rejects.toThrow();
 }finally{vi.restoreAllMocks();}
});
