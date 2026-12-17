import {it,expect} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createDocument,addAnnotation,reorderAnnotation} from './model/ops';
import {createHistory,push,undo,redo} from './model/history';
import {serialize,parse} from './model/pshot';
import {exportRaster} from './exportRaster';
import {IDENTITY,type BoxAnnotation} from './model/types';
it('paints the last layer in front after reorder, undo, redo and a real PNG-backed project codec roundtrip',()=>{
 const source=createCanvas(10,10),make=(id:string,color:'#FF0000'|'#0000FF'):BoxAnnotation=>({id,type:'rectFill',x:1,y:1,w:8,h:8,thickness:2,color,opacity:1,transform:IDENTITY});
 let d=addAnnotation(addAnnotation(createDocument({w:10,h:10,ref:'SYNTH'}),make('red','#FF0000')),make('blue','#0000FF'));
 const pixel=(doc:typeof d)=>Array.from(exportRaster(doc,source as unknown as CanvasImageSource,{light:'#ffffff',dark:'#000000'},()=>undefined,(w,h)=>createCanvas(w,h) as unknown as HTMLCanvasElement).rgba.slice((5*10+5)*4,(5*10+5)*4+4));
 expect(pixel(d)).toEqual([0,0,255,255]);
 const next=reorderAnnotation(d,'red',1),h=push(createHistory(d),next);
 expect(next.annotations.map(a=>a.id)).toEqual(['blue','red']);expect(pixel(next)).toEqual([255,0,0,255]);expect(pixel(undo(h).present)).toEqual([0,0,255,255]);expect(pixel(redo(undo(h)).present)).toEqual([255,0,0,255]);
 const json=serialize({format:'pshot',version:1,image:{w:10,h:10,png:source.toBuffer('image/png').toString('base64')},document:next});
 const reopened=parse(json).document;expect(reopened).toEqual(next);expect(pixel(reopened)).toEqual([255,0,0,255]);expect(d.annotations.map(a=>a.id)).toEqual(['red','blue']);
});
