// @vitest-environment jsdom
// Real Editor + panel + reviewed adapters; only native/window/Konva and browser
// raster primitives are replaced. No OS recognition or visual qualification.
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData,type Canvas} from '@napi-rs/canvas';
const native=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('opens the real panel from editor OCR control, recognizes automatically in French, routes final pixels and restores focus on Escape',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 let hold:((value:any)=>void)|undefined,holdNext=false;
 native.invoke.mockImplementation(async(command,args)=>{
  if(command==='editor_ocr'&&holdNext){holdNext=false;return new Promise(resolve=>{hold=resolve;});}
  return command==='get_settings'?defaults():command==='quick_info'?{id:7,w:100,h:40}:command==='editor_ocr_capabilities'?{available_languages:['en-US','fr-FR'],max_dimension:4096,max_pixels:16000000}:command==='editor_ocr'?{language:args.request.language,text:'SYNTH été français',lines:['SYNTH été français'],boxes:[[4,6,60,12]]}:null;
 });
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
 vi.stubGlobal('scrollIntoView',vi.fn());
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 vi.stubGlobal('requestAnimationFrame',()=>0);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 const backing=new WeakMap<HTMLCanvasElement,Canvas>();const fixture=createCanvas(100,40);fixture.getContext('2d').fillStyle='#FFFFFF';fixture.getContext('2d').fillRect(0,0,100,40);
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){
  let c=backing.get(this);if(!c||c.width!==this.width||c.height!==this.height){c=createCanvas(this.width,this.height);backing.set(this,c);}const ctx=c.getContext('2d');
  return new Proxy(ctx,{get(target,key){
   if(key==='drawImage')return (image:any,...args:any[])=>{const source=image instanceof HTMLImageElement?fixture:image instanceof HTMLCanvasElement?backing.get(image):image;(ctx.drawImage as any)(source,...args);};
   if(key==='getImageData')return (...args:any[])=>{const p=(ctx.getImageData as any)(...args);return {width:p.width,height:p.height,data:new Uint8ClampedArray(p.data)};};
   if(key==='putImageData')return (p:any,x:number,y:number)=>ctx.putImageData(new ImageData(p.data,p.width,p.height),x,y);
   const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
  },set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;
 });
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<Editor id={7}/>));
  const trigger=host.querySelector<HTMLButtonElement>('[aria-label="Copier le texte ou un QR code"]');expect(trigger).not.toBeNull();expect(trigger!.disabled).toBe(false);
  await act(async()=>trigger!.click());expect(host.querySelector('[aria-label="Reconnaissance locale"]')).not.toBeNull();
  // No manual language check nor « Reconnaître » step: opening the panel starts OCR.
  const calls=native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr');expect(calls).toHaveLength(1);
  expect(Object.keys(calls[0][1].request).sort()).toEqual(['h','language','rgba','w']);expect(calls[0][1].request).toMatchObject({w:100,h:40,language:'fr-FR'});
  expect(host.textContent).toContain('SYNTH été français');
  // E15 : la zone reconnue est surlignée sur l'image tant que le panneau est ouvert.
  expect(host.querySelectorAll('.ed-ocr-region')).toHaveLength(1);
  await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(host.querySelector('[aria-label="Reconnaissance locale"]')).toBeNull();expect(document.activeElement).toBe(trigger);
  // Real immutable history transition invalidates an in-flight old raster, even
  // when Undo restores the original document object.
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Rotation 90°"]')!.click());
  holdNext=true;
  await act(async()=>trigger!.click());
  expect(native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr').at(-1)![1].request).toMatchObject({w:40,h:100});expect(hold).toBeDefined();
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Annuler"]')!.click());
  await act(async()=>hold!({language:'fr-FR',text:'STALE ROTATED SECRET',lines:[]}));
  expect(host.textContent).not.toContain('STALE ROTATED SECRET');
  // The stale job released the lock: recognition relaunches by itself for the restored document.
  expect(native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr')).toHaveLength(3);
  expect(native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr').at(-1)![1].request).toMatchObject({w:100,h:40,language:'fr-FR'});
  expect(host.textContent).toContain('SYNTH été français');
 }finally{await act(async()=>root.unmount());host.remove();}
});
