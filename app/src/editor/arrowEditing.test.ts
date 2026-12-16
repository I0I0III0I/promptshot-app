import { describe, expect, it } from 'vitest';
import { arrowHandlePoints, moveArrowHandle } from './arrowEditing';
import { IDENTITY, type ArrowAnnotation, type Matrix } from './model/types';
import { transformPoint, addAnnotation, createDocument, updateAnnotation } from './model/ops';
import { createHistory, push, undo, redo } from './model/history';
import { parse, serialize } from './model/pshot';
import { createCanvas } from '@napi-rs/canvas';
const arrow = (transform: Matrix = IDENTITY): ArrowAnnotation => ({id:'a',type:'arrow',color:'#ff0000',opacity:1,thickness:32,style:'standard',start:{x:20,y:30},end:{x:220,y:30},control:{x:120,y:80},transform});
describe('arrow point editing preserves the existing v1 model', () => {
 it('does not convert a straight arrow or create a new value when a handle has not moved',()=>{
  const a=arrow();for(const handle of ['start','end','middle'] as const)expect(moveArrowHandle(a,handle,arrowHandlePoints(a)[handle])).toBe(a);
 });
 it.each<Matrix>([IDENTITY,[0,2,-3,0,500,20],[-2,0.2,0.5,3,500,10]])('moves each endpoint independently in document coordinates (%j)', (...m) => {
  const a=arrow(m), target={x:44,y:65};
  for(const handle of ['start','end'] as const){const next=moveArrowHandle(a,handle,transformPoint(m,target)); expect(next[handle]).toEqual(target);expect(next[handle==='start'?'end':'start']).toBe(a[handle==='start'?'end':'start']);expect(next.control).toBe(a.control);expect(next.transform).toBe(a.transform);}
 });
 it('places the middle on the actual curve and solves its control point',()=>{
  const a=arrow();expect(arrowHandlePoints(a).middle).toEqual({x:120,y:30});
  const next=moveArrowHandle(a,'middle',{x:140,y:90});expect(next.style).toBe('curved');expect(next.control).toEqual({x:160,y:150});expect(arrowHandlePoints(next).middle).toEqual({x:140,y:90});expect(next.start).toBe(a.start);expect(next.end).toBe(a.end);
 });
 it('undoes and redoes one completed edit and roundtrips without changing the project version',()=>{
  const a=arrow();const doc=addAnnotation(createDocument({w:400,h:200,ref:'original'}),a);
  const next=moveArrowHandle(a,'middle',{x:130,y:70});const h=push(createHistory(doc),updateAnnotation(doc,a.id,next));expect(undo(h).present).toBe(doc);expect(redo(undo(h)).present).toEqual(h.present);
  const png=createCanvas(400,200).toBuffer('image/png').toString('base64');
  const saved=parse(serialize({format:'pshot',version:1,image:{w:400,h:200,png},document:h.present}));expect(saved.version).toBe(1);expect(saved.document).toEqual(h.present);
 });
 it('refuses singular transforms and invalid pointers',()=>{expect(()=>moveArrowHandle(arrow([0,0,0,0,0,0]),'start',{x:1,y:1})).toThrow();expect(()=>moveArrowHandle(arrow(),'end',{x:NaN,y:1})).toThrow();});
});
