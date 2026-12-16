import {expect,it} from 'vitest';
import {arrowGeometry} from './arrowGeometry';
import {moveArrowHandle} from './arrowEditing';
import {IDENTITY,type ArrowAnnotation} from './model/types';
import {createCanvas} from '@napi-rs/canvas';
import {parse,serialize} from './model/pshot';
const a:ArrowAnnotation={id:'a',type:'arrow',transform:IDENTITY,color:'#ff0000',opacity:1,thickness:16,style:'double',start:{x:20,y:100},end:{x:300,y:100},control:{x:160,y:100}};
it('roundtrips bent double and all legacy styles without migrating their rendering',()=>{
 const png=createCanvas(400,300).toBuffer('image/png').toString('base64');
 for(const annotation of [moveArrowHandle(a,'middle',{x:160,y:200}),...(['standard','curved','thin','double'] as const).map(style=>({...a,style}))]){
  const file={format:'pshot' as const,version:1 as const,image:{w:400,h:300,png},document:{w:400,h:300,image:{w:400,h:300,ref:'original',transform:IDENTITY},annotations:[annotation],crop:null}};
  const loaded=parse(serialize(file)).document.annotations[0] as ArrowAnnotation;
  expect(loaded).toEqual(annotation);expect(arrowGeometry(loaded)).toEqual(arrowGeometry(annotation));
 }
});
it('keeps two independently directed heads when bending a double arrow',()=>{
 const bent=moveArrowHandle(a,'middle',{x:160,y:200});
 expect(bent.style).toBe('double');
 const g=arrowGeometry(bent);expect(g.heads).toHaveLength(2);expect(g.points.length).toBeGreaterThan(2);
 expect(g.heads[0].points[1].y).not.toEqual(g.heads[1].points[1].y);
});
it('centres both recessed shaft ends on their triangle axes at sharp curve angles',()=>{
 const g=arrowGeometry({...a,style:'curved',control:{x:280,y:380}});
 const [tip,left,right]=g.heads[0].points,cap=g.shaftPoints.at(-1)!;
 const axis={x:tip.x-(left.x+right.x)/2,y:tip.y-(left.y+right.y)/2};
 expect((tip.x-cap.x)*axis.y-(tip.y-cap.y)*axis.x).toBeCloseTo(0,8);
});
