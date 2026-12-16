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
it('opens the real panel from editor OCR control, routes final pixels and restores focus on Escape',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 native.invoke.mockImplementation(async command=>command==='get_settings'?defaults():command==='quick_info'?{id:7,w:100,h:40}:command==='editor_ocr_capabilities'?{available_languages:['en-US','fr-FR'],max_dimension:4096,max_pixels:16000000}:command==='editor_ocr'?{language:'fr-FR',text:'SYNTH été français',lines:['SYNTH été français']}:null);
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
  const trigger=host.querySelector<HTMLButtonElement>('[aria-label="Copier le texte (OCR / QR)"]');expect(trigger).not.toBeNull();expect(trigger!.disabled).toBe(false);
  await act(async()=>trigger!.click());expect(host.querySelector('[aria-label="Reconnaissance locale"]')).not.toBeNull();
  const btn=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!;
  await act(async()=>btn('Français · fr-FR').click());await act(async()=>btn('Reconnaître le texte').click());
  const calls=native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr');expect(calls).toHaveLength(1);
  expect(Object.keys(calls[0][1].request).sort()).toEqual(['h','language','rgba','w']);expect(calls[0][1].request).toMatchObject({w:100,h:40,language:'fr-FR'});
  expect(host.textContent).toContain('SYNTH été français');
  await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(host.querySelector('[aria-label="Reconnaissance locale"]')).toBeNull();expect(document.activeElement).toBe(trigger);
  // Real immutable history transition invalidates an in-flight old raster, even
  // when Undo restores the original document object.
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Rotation 90°"]')!.click());
  await act(async()=>trigger!.click());
  let reply!:(value:any)=>void;native.invoke.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
  await act(async()=>btn('Reconnaître le texte').click());
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Annuler (Ctrl+Z)"]')!.click());
  await act(async()=>reply({language:'en-US',text:'STALE ROTATED SECRET',lines:[]}));
  expect(host.textContent).not.toContain('STALE ROTATED SECRET');
  await act(async()=>btn('Reconnaître le texte').click());
  expect(native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr').at(-1)![1].request).toMatchObject({w:100,h:40});
 }finally{await act(async()=>root.unmount());host.remove();}
});
