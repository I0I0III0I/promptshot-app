import { describe, expect, it } from 'vitest';
import { annotationNodeMatrix, annotationFromNode } from './annotationTransform';
import { multiply, transformPoint } from './model/ops';
import { annotations } from './model/testFixtures';
import { IDENTITY, type Annotation, type Matrix } from './model/types';
const matrices: Matrix[] = [[0,1,-1,0,300,0],[-1,0,0,1,400,0],[0,2,3,0,0,0],IDENTITY];
describe('complete local annotation frames',()=>{
 for(const original of annotations) {
  for(const transform of matrices) it(`${original.type}/${original.id} ${transform}: origin, drag and resize preserve local geometry`,()=>{
   const a={...original,transform};
   const local='x' in a?{x:a.x,y:a.y}:{x:0,y:0};
   const node=annotationNodeMatrix(a);
   expect(transformPoint(node,{x:0,y:0})).toEqual(transformPoint(transform,local));
   const dragged=multiply([1,0,0,1,11,-7],node);
   const moved=annotationFromNode(a,dragged);
   expect(moved.transform).toEqual(multiply([1,0,0,1,11,-7],transform));
   const resized=annotationFromNode(moved,multiply(dragged,[2,0,0,3,0,0]));
   expect(transformPoint(annotationNodeMatrix(resized),{x:4,y:5})).toEqual(transformPoint(multiply(dragged,[2,0,0,3,0,0]),{x:4,y:5}));
   const {transform:_,...geometry}=resized;const {transform:__,...before}=a;
   expect(geometry).toEqual(before);
  });
 }
});
