import { expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { HitCanvas } from 'konva/lib/Canvas';
import { Util } from 'konva/lib/Util';
import { Circle } from 'konva/lib/shapes/Circle';
import { Group } from 'konva/lib/Group';
import { arrowHandlePoints } from './arrowEditing';
import { IDENTITY, type ArrowAnnotation, type Matrix } from './model/types';

it('real Konva hit raster keeps endpoint/middle targets screen-sized through zoom and affine geometry',()=>{
 const make=vi.spyOn(Util,'createCanvasElement').mockImplementation(()=>Object.assign(createCanvas(256,256),{style:{}}) as unknown as HTMLCanvasElement);
 try {
  for(const z of [0.25,1,2.5]) for(const transform of [IDENTITY,[0,1,-1,0,70,10] as Matrix,[-1,0,0,1,70,10] as Matrix]) {
   const a:ArrowAnnotation={id:'a',type:'arrow',style:'curved',color:'#ff0000',thickness:32,opacity:1,start:{x:20,y:20},end:{x:50,y:20},control:{x:35,y:50},transform};
   for(const point of Object.values(arrowHandlePoints(a))){
    const canvas=new HitCanvas({width:256,height:256,pixelRatio:1});const context=canvas.getContext();
    const group=new Group({x:60,y:40,scaleX:z,scaleY:z});
    const node=new Circle({x:point.x,y:point.y,radius:5/z,hitStrokeWidth:8/z,strokeWidth:1.5/z,fill:'#fff',stroke:'#f00'});group.add(node);
    context.save();context.transform(...node.getAbsoluteTransform().getMatrix() as unknown as Matrix);
    // The real Konva circle path and HitContext, not a mocked hit function.
    node._sceneFunc(context);context.restore();
    const cx=60+point.x*z,cy=40+point.y*z;
    const alpha=(dx:number)=>context.getImageData(Math.floor(cx+dx),Math.floor(cy),1,1).data[3];
    expect(alpha(0)).toBe(255);expect(alpha(7)).toBeGreaterThan(0);expect(alpha(11)).toBe(0);
    group.destroy();
   }
  }
 } finally {make.mockRestore();}
});
