import {expect,it} from 'vitest';
import {appendImages,createDocument,rotate,flip,resize,crop,addAnnotation} from './ops';
import {createHistory,push,undo,redo} from './history';
import {IDENTITY} from './types';
it('appends original sources rightward atomically without flattening annotations; transforms every source',()=>{
 const d=crop(addAnnotation(createDocument({ref:'original',w:4,h:3}),{id:'a',type:'rect',x:1,y:1,w:2,h:1,transform:IDENTITY,color:'#fff',thickness:1,opacity:1}),{x:1,y:0,w:3,h:3});
 const combined=appendImages(d,[{ref:'data:image/png;base64,original',w:2,h:5},{ref:'second',w:1,h:2}]);
 expect([combined.w,combined.h]).toEqual([7,5]);expect(combined.crop).toBeNull();
 expect(combined.annotations).toBe(d.annotations);expect(combined.image).toBe(d.image);
 expect(combined.sources?.map(s=>s.transform)).toEqual([[1,0,0,1,4,0],[1,0,0,1,6,0]]);
 const transformed=resize(flip(rotate(combined),'horizontal'),10,14);
 expect(transformed.sources?.[0]).toMatchObject({ref:'data:image/png;base64,original',w:2,h:5,transform:[0,2,2,0,0,8]});
 const h=push(createHistory(d),combined);expect(undo(h).present).toBe(d);expect(redo(undo(h)).present).toBe(combined);
 expect(()=>appendImages(d,[{ref:'bad',w:0,h:1}])).toThrow();
 expect(()=>appendImages(d,[{ref:'huge',w:20000,h:1}])).toThrow();
 expect(()=>appendImages({...d,sources:Array(256).fill({ref:'old',w:1,h:1,transform:IDENTITY})},[{ref:'next',w:1,h:1}])).toThrow(/256/);
});
