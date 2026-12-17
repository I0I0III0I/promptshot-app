import {expect,it} from 'vitest';
import {appendImages,createDocument,rotate} from './model/ops';
import {createHistory,push,undo,redo} from './model/history';
import {imageLayers,placeImage,snapImage} from './imageLayers';
import {serialize,parse} from './model/pshot';
const doc=()=>appendImages(createDocument({w:100,h:80,ref:'capture:1'}),[{w:40,h:30,ref:'data:image/png;base64,extra'}]);
it('moves either original independently without flattening, preserves crop, background and one history step',()=>{
 const d={...doc(),crop:{x:2,y:3,w:90,h:60}};const next=placeImage(d,0,[1,0,0,1,12,15]);
 expect(next.image.transform).toEqual([1,0,0,1,12,15]);expect(next.sources).toBe(d.sources);expect(next.crop).toBe(d.crop);expect(next.image.ref).toBe(d.image.ref);
 const h=push(createHistory(d),next);expect(undo(h).present).toBe(d);expect(redo(undo(h)).present).toBe(next);
});
it('snaps touching edges independently on both axes and respects a zoom-derived threshold',()=>{
 const d=doc();expect(snapImage(d,1,[1,0,0,1,104,3],5)).toEqual([1,0,0,1,100,0]);
 expect(snapImage(d,1,[1,0,0,1,104,3],2)).toEqual([1,0,0,1,104,3]);
 expect(snapImage(d,1,[1,0,0,1,61,49],2)).toEqual([1,0,0,1,60,50]);
});
it('keeps affine rotated sources and rejects singular, nonfinite and foreign edits',()=>{
 const d=rotate(doc());expect(imageLayers(d)).toHaveLength(2);expect(placeImage(d,1,[0,2,-3,0,80,20]).sources![0].transform).toEqual([0,2,-3,0,80,20]);
 expect(()=>placeImage(d,2,[1,0,0,1,0,0])).toThrow();expect(()=>placeImage(d,0,[0,0,0,0,0,0])).toThrow();expect(()=>placeImage(d,0,[1,0,0,1,NaN,0])).toThrow();
});
