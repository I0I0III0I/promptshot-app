import {describe,it,expect} from 'vitest';
import {createCanvas,GlobalFonts} from '@napi-rs/canvas';
import {counterInk,drawCounter} from './counterDrawing';
import {layoutText,drawText} from './textDrawing';
import {renderComposite} from './compositeDrawing';
import {createDocument} from './model/ops';
import {parse,serialize} from './model/pshot';
import {IDENTITY,TEXT_STYLES,type TextAnnotation,type CounterAnnotation} from './model/types';

const base={id:'synth',transform:IDENTITY,color:'#F6C945' as const,thickness:2,opacity:1};
const text=(patch:Partial<TextAnnotation>={}):TextAnnotation=>({...base,type:'text',x:20,y:20,w:240,h:90,text:'Été 2026',fontSize:32,fontFamily:'Geist Variable',style:'banner',align:'left',...patch});
const inks={light:'#FFFFFF',dark:'#000000'};
describe('counter contrast contract',()=>{
 it.each(['#FFD900','#F6C945','#fff','#ffffff','#aaa'])('%s chooses black for light palette/custom',color=>expect(counterInk(color,1)).toBe('#000000'));
 // A6/A2: one rule shared with text boxes — saturated colors keep a white numeral.
 it.each(['#12AB89','#FF4B3E','#FF8A3D','#3D7BFF','#8B6CFF','#FF5EA8'])('%s keeps white on a saturated color',color=>expect(counterInk(color,1)).toBe('#FFFFFF'));
 it.each(['#000','#000000','#123456','#111111','#3D3D3D'])('%s chooses white for dark custom',color=>expect(counterInk(color,1)).toBe('#FFFFFF'));
 it('switches around the WCAG crossover, not naive RGB mean',()=>{expect(counterInk('#757575',1)).toBe('#FFFFFF');expect(counterInk('#767676',1)).toBe('#000000');expect(counterInk('#00FF00',1)).toBe('#000000');expect(counterInk('#0000FF',1)).toBe('#FFFFFF');});
 it.each(['#0000','#00000000','#00000080','#0008'])('composes %s alpha and annotation opacity on actual opposite pixels',color=>{expect(counterInk(color,0.5,[255,255,255,255])).toBe('#000000');expect(counterInk(color,0.5,[0,0,0,255])).toBe('#FFFFFF');});
 it('matches numeral pixels to composed backdrop, retains state under affine transform',()=>{
  for(const background of ['#FFFFFF','#000000']){
   const c=createCanvas(150,150),ctx=c.getContext('2d');ctx.fillStyle=background;ctx.fillRect(0,0,150,150);ctx.translate(5,7);
   const a:CounterAnnotation={...base,type:'counter',x:65,y:65,radius:35,number:8,color:'#00000040',opacity:0.5};
   ctx.globalAlpha=0.37;drawCounter(ctx as unknown as CanvasRenderingContext2D,a);expect(ctx.globalAlpha).toBeCloseTo(0.37);
   // The caller's alpha now applies to the whole badge (a hidden Konva group stays hidden): check pixels at alpha 1.
   ctx.globalAlpha=1;drawCounter(ctx as unknown as CanvasRenderingContext2D,a);
   const pixels=ctx.getImageData(58,59,25,30).data,expected=background==='#FFFFFF'?0:255;
   expect(Array.from({length:pixels.length/4},(_,i)=>pixels[i*4]).some(x=>x===expected)).toBe(true);
  }
 });
});
describe('decorated text and compatibility',()=>{
 it.each(['banner','speech'] as const)('%s fits representative short/long/multiline sizes and imported face without glyph squeeze',style=>{
  expect(GlobalFonts.registerFromPath('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2','SYNTH Imported')).not.toBeNull();
  for(const family of ['Geist Variable','SYNTH Imported'])for(const size of [12,32,64])for(const value of ['Été 2026','Une phrase longue pour vérifier la zone intérieure sans perdre le contenu.','Été 2026\nDeuxième ligne']){
   const a=text({style,fontFamily:family,fontSize:size,text:value}),c=createCanvas(300,150),ctx=c.getContext('2d');ctx.font=`600 ${size}px "${family}"`;
   const l=layoutText(a,t=>ctx.measureText(t).width);expect(l.lines.map(x=>x.text).join('')).toBe(value.replace(/\n/g,''));
   expect(l.lines.at(-1)!.y+l.lineHeight).toBeLessThanOrEqual(l.clip.y+l.clip.h+0.01);
   ctx.font=l.font;for(const line of l.lines)expect(ctx.measureText(line.text.trimEnd()).width).toBeLessThanOrEqual(l.clip.w+0.1);
   drawText(ctx as unknown as CanvasRenderingContext2D,a,inks);expect(a.fontSize).toBe(size);expect(a.fontFamily).toBe(family);
  }
 });
 it('keeps all legacy preset identifiers and font data byte stable on codec roundtrip',()=>{
  const c=createCanvas(320,180),png=c.toBuffer('image/png').toString('base64');
  for(const style of TEXT_STYLES){const doc={...createDocument({w:320,h:180,ref:'SYNTH'}),annotations:[text({style,fontFamily:'PSLocal_SYNTH'})]};const file={format:'pshot' as const,version:1 as const,image:{w:320,h:180,png},document:doc};const json=serialize(file);expect(serialize(parse(json))).toBe(json);expect(parse(json).document.annotations[0]).toEqual(doc.annotations[0]);}
 });
 it('plain and shadow have different actual raster pixels at identical settings',()=>{
  const pixels=()=>createCanvas(300,150);const a=pixels(),b=pixels();for(const [c,style] of [[a,'plain'],[b,'shadow']] as const){const ctx=c.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,300,150);drawText(ctx as unknown as CanvasRenderingContext2D,text({style,color:'#3D7BFF'}),inks);}expect(a.toBuffer('image/png').equals(b.toBuffer('image/png'))).toBe(false);
 });
 it('shared composite renders alpha counters identically before/after serialization',()=>{
  const source=createCanvas(300,180);source.getContext('2d').fillRect(0,0,300,180);const annotations:CounterAnnotation[]=['#F6C945','#00000040','#FFFFFF80'].map((color,i)=>({...base,id:String(i),color:color as `#${string}`,type:'counter',x:50+i*90,y:80,radius:30,number:i+1}));const doc={...createDocument({w:300,h:180,ref:'SYNTH'}),annotations};const f={format:'pshot' as const,version:1 as const,image:{w:300,h:180,png:source.toBuffer('image/png').toString('base64')},document:doc};const output=[doc,parse(serialize(f)).document].map(d=>{const c=createCanvas(300,180);renderComposite(c.getContext('2d') as unknown as CanvasRenderingContext2D,d,source as unknown as CanvasImageSource,inks);return c.toBuffer('image/png');});expect(output[0].equals(output[1])).toBe(true);
 });
});
