import {expect,it} from 'vitest';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {backgroundGeometry} from './model/background';
import {createDocument,rotate,flip} from './model/ops';
import {parse,serialize,type PshotFile} from './model/pshot';
import type {Background,EditorDocument} from './model/types';
import {exportRaster} from './exportRaster';

// Independent, literal acceptance table: never derive expected layout from the
// production geometry/compositor, or compare one export to another export.
const alignments=['top-left','top','top-right','left','center','right','bottom-left','bottom','bottom-right'] as const;
const layouts=[
 {ratio:'auto',w:7,h:4,x:[1,1,1],y:[1,1,1]},
 {ratio:'1:1',w:7,h:7,x:[1,1,1],y:[1,2,4]},
 {ratio:'4:3',w:8,h:6,x:[1,1,2],y:[1,2,3]},
 {ratio:'16:9',w:16,h:9,x:[1,5,10],y:[1,3,6]},
 {ratio:'9:16',w:9,h:16,x:[1,2,3],y:[1,7,13]},
] as const;
const cases=layouts.flatMap(layout=>alignments.map((alignment,i)=>({layout,alignment,x:layout.x[i%3],y:layout.y[Math.floor(i/3)]})));
const background=(ratio:Background['ratio'],alignment:Background['alignment'],padding=1):Background=>({version:1,padding,ratio,alignment,fill:{type:'solid',color:'#123456'}});
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
const colors={light:'#FFFFFF',dark:'#000000'};
const pixel=(x:number,y:number)=>[20+x*31,40+y*47,80+x*9+y*5,255];
function fixture(w:number,h:number){
 const canvas=createCanvas(w,h),ctx=canvas.getContext('2d'),data=ctx.createImageData(w,h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.data.set(pixel(x,y),(y*w+x)*4);
 ctx.putImageData(data,0,0);return canvas;
}
it.each(cases)('model exact canvas and placement $layout.ratio / $alignment',({layout,alignment,x,y})=>{
 expect(backgroundGeometry(5,2,background(layout.ratio,alignment))).toEqual({w:layout.w,h:layout.h,x,y});
});
it.each(cases)('independent decoded save/reopen pixel oracle $layout.ratio / $alignment',async({layout,alignment,x,y})=>{
 const source=fixture(5,2),png=source.toDataURL('image/png');
 const file:PshotFile={format:'pshot',version:1,image:{w:5,h:2,png:png.split(',')[1]},document:{...createDocument({w:5,h:2,ref:'SYNTH private'}),background:background(layout.ratio,alignment)}};
 const json=serialize(file),reopened=parse(json),decoded=await loadImage(`data:image/png;base64,${reopened.image.png}`);
 expect(serialize(reopened)).toBe(json);expect(reopened.image).toEqual(file.image);
 const out=exportRaster(reopened.document,decoded as unknown as CanvasImageSource,colors,()=>undefined,factory);
 expect([out.w,out.h]).toEqual([layout.w,layout.h]);
 const expected:number[]=[];
 for(let py=0;py<layout.h;py++)for(let px=0;px<layout.w;px++)expected.push(...(px>=x&&px<x+5&&py>=y&&py<y+2?pixel(px-x,py-y):[18,52,86,255]));
 expect(Array.from(out.rgba)).toEqual(expected);
});
const transforms=[0,1,2,3].flatMap(turns=>(['none','horizontal','vertical'] as const).map(axis=>({turns,axis})));
it.each(transforms)('independent quarter-turn/reflect/fractional crop pixel oracle $turns / $axis',async({turns,axis})=>{
 const source=fixture(5,3),png=source.toDataURL('image/png');
 let doc:EditorDocument=createDocument({w:5,h:3,ref:'SYNTH'});
 let rows=Array.from({length:3},(_,y)=>Array.from({length:5},(_,x)=>pixel(x,y)));
 for(let n=0;n<turns;n++){
  doc=rotate(doc);
  rows=Array.from({length:rows[0].length},(_,y)=>Array.from({length:rows.length},(_,x)=>rows[rows.length-1-x][y]));
 }
 if(axis!=='none'){
  doc=flip(doc,axis);rows=axis==='horizontal'?rows.map(row=>[...row].reverse()):[...rows].reverse();
 }
 doc={...doc,crop:{x:.2,y:.2,w:doc.w-.4,h:doc.h-.4},background:background('16:9','bottom-right',2)};
 const reopened=parse(serialize({format:'pshot',version:1,image:{w:5,h:3,png:png.split(',')[1]},document:doc}));
 const decoded=await loadImage(`data:image/png;base64,${reopened.image.png}`);
 const out=exportRaster(reopened.document,decoded as unknown as CanvasImageSource,colors,()=>undefined,factory);
 const inner=rows.slice(1,-1).map(row=>row.slice(1,-1)),cw=inner[0].length,ch=inner.length;
 expect([out.w,out.h]).toEqual([16,9]);
 const expected:number[]=[];
 for(let y=0;y<9;y++)for(let x=0;x<16;x++)expected.push(...(x>=14-cw&&x<14&&y>=7-ch&&y<7?inner[y-(7-ch)][x-(14-cw)]:[18,52,86,255]));
 expect(Array.from(out.rgba)).toEqual(expected);
});
