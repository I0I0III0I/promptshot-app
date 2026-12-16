import {expect,it} from 'vitest';
import {createCanvas,GlobalFonts} from '@napi-rs/canvas';
import {createDocument} from './model/ops';
import {IDENTITY,type TextAnnotation} from './model/types';
import {parse,serialize} from './model/pshot';
import {drawText,layoutText} from './textDrawing';
import {exportRaster} from './exportRaster';
it('keeps legacy/custom families byte-stable and renders both bundled choices through the same display/export font',()=>{
 const source=createCanvas(400,120),png=source.toBuffer('image/png').toString('base64');
 const base=createDocument({w:400,h:120,ref:'SYNTH'});
 const colors={light:'#ffffff',dark:'#000000'};
 const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
 for(const [family,path] of [['Geist Variable','geist/files/geist-latin-wght-normal.woff2'],['Geist Mono Variable','geist-mono/files/geist-mono-latin-wght-normal.woff2']]){
  expect(GlobalFonts.registerFromPath(`node_modules/@fontsource-variable/${path}`,family)).toBeTruthy();
  const a:TextAnnotation={id:'text',type:'text',transform:IDENTITY,color:'#000000',thickness:2,opacity:1,x:10,y:10,w:380,h:100,text:'SYNTH Police 123',style:'plain',fontSize:24,fontFamily:family,align:'left'};
  const file={format:'pshot' as const,version:1 as const,image:{w:400,h:120,png},document:{...base,annotations:[a]}};
  const reopened=parse(serialize(file));expect(reopened).toEqual(file);
  const display=createCanvas(400,120);drawText(display.getContext('2d') as unknown as CanvasRenderingContext2D,a,colors);
  const exported=exportRaster(reopened.document,source as unknown as CanvasImageSource,colors,()=>undefined,factory);
  expect(exported.rgba).toEqual(new Uint8ClampedArray(display.getContext('2d').getImageData(0,0,400,120).data));
  expect(exported.rgba.some((v,i)=>i%4===3&&v>0)).toBe(true);
  expect(layoutText(a,()=>1).font).toContain(family);
 }
 for(const family of ['Geist','Custom Local']){
  const a:TextAnnotation={id:'old',type:'text',transform:IDENTITY,color:'#000000',thickness:2,opacity:1,x:0,y:0,w:400,h:100,text:'ancien',style:'plain',fontSize:24,fontFamily:family,align:'left'};
  const file={format:'pshot' as const,version:1 as const,image:{w:400,h:120,png},document:{...base,annotations:[a]}};
  expect(serialize(parse(serialize(file)))).toBe(serialize(file));
  expect(layoutText({...a,style:'mono'},()=>1).font).toBe('600 24px "Geist Mono Variable"');
 }
});
