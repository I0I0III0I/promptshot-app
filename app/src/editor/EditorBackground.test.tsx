// @vitest-environment jsdom
import {act} from 'react';
import {numberInput,setNumber} from './numberField.testSupport';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData,type Canvas} from '@napi-rs/canvas';
const native=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
vi.mock('./layoutPresetStore',async importOriginal=>{const actual=await importOriginal<typeof import('./layoutPresetStore')>();const data=new Map<string,string>();const store=actual.createLayoutPresetStore({getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v);}},async f=>f(),()=> 'layout-integration');return {...actual,webviewLayoutPresetStore:()=>store};});
import {Editor} from './Editor';
import {createDocument} from './model/ops';
import {serialize,parse} from './model/pshot';
import type {Background} from './model/types';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('uses final confidential raster for preview/export, registers personal project assets, preserves undo and exclusive recognition focus',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const source=createCanvas(4,4),ctx=source.getContext('2d');ctx.fillStyle='#FF0000';ctx.fillRect(0,0,4,4);ctx.fillStyle='#FFFFFF';ctx.fillRect(1,1,2,2);
 const personal=createCanvas(2,2);personal.getContext('2d').fillStyle='#00FF00';personal.getContext('2d').fillRect(0,0,2,2);
 const ref=personal.toDataURL('image/png');
 const bg:Background={version:1,padding:1,ratio:'auto',alignment:'center',fill:{type:'image',w:2,h:2,ref,fit:'cover'}};
 const doc={...createDocument({w:4,h:4,ref:'capture:7'}),crop:{x:1,y:1,w:2,h:2},background:bg};
 const project={path:'SYNTH.pshot',json:serialize({format:'pshot',version:1,image:{w:4,h:4,png:source.toBuffer('image/png').toString('base64')},document:doc})};
 native.invoke.mockImplementation(async command=>command==='project_save'?'SYNTH.pshot':command==='editor_export'?{status:'copied'}:command==='editor_ocr_capabilities'?{available_languages:['en-US'],max_dimension:4096,max_pixels:16000000}:command==='editor_ocr'?{language:'en-US',text:'SYNTH reopened',lines:['SYNTH reopened']}:null);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(el:HTMLElement){Object.defineProperty(el,'clientWidth',{configurable:true,value:800});Object.defineProperty(el,'clientHeight',{configurable:true,value:600});this.cb();}disconnect(){}});
 vi.stubGlobal('requestAnimationFrame',()=>0);
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 for(const [key,index] of [['naturalWidth',16],['naturalHeight',20]] as const)Object.defineProperty(HTMLImageElement.prototype,key,{configurable:true,get(){const raw=atob(this.src.split(',')[1]);return new DataView(Uint8Array.from(raw,(c:string)=>c.charCodeAt(0)).buffer).getUint32(index);}});
 const backing=new WeakMap<HTMLCanvasElement,Canvas>();
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){
 let c=backing.get(this);if(!c||c.width!==this.width||c.height!==this.height){c=createCanvas(this.width,this.height);backing.set(this,c);}const ctx=c.getContext('2d');
 return new Proxy(ctx,{get(target,key){
 if(key==='drawImage')return (image:any,...args:any[])=>{const sourceImage=image instanceof HTMLImageElement?(image.src===ref?personal:source):image instanceof HTMLCanvasElement?backing.get(image):image;(ctx.drawImage as any)(sourceImage,...args);};
 if(key==='getImageData')return (...args:any[])=>{const p=(ctx.getImageData as any)(...args);return {width:p.width,height:p.height,data:new Uint8ClampedArray(p.data)};};
 if(key==='putImageData')return (p:any,x:number,y:number)=>ctx.putImageData(new ImageData(p.data,p.width,p.height),x,y);
 const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
 },set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;
 });
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const button=(label:string)=>host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)??Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label)!;
 const saveProject=async()=>{await act(async()=>button('Projet').click());const item=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(b=>b.textContent?.startsWith('Enregistrer le projet'));expect(item,'Enregistrer le projet').toBeDefined();await act(async()=>item!.click());};
 try{
 await act(async()=>root.render(<Editor id={0} project={project}/>));
 const preview=()=>host.querySelector<HTMLCanvasElement>('[aria-label="Aperçu de sortie confidentiel"]');
 expect(preview()).not.toBeNull();expect([preview()!.width,preview()!.height]).toEqual([4,4]);
 const pixels=()=>Array.from(backing.get(preview()!)!.getContext('2d').getImageData(0,0,4,4).data);
 expect(pixels().slice(0,4)).toEqual([0,255,0,255]);expect(pixels().slice(20,24)).toEqual([255,255,255,255]);expect(pixels().filter((_,i)=>i%4===1)).not.toContain(0);
 await act(async()=>button('Copier').click());const exported=native.invoke.mock.calls.find(c=>c[0]==='editor_export')![1];expect([exported.w,exported.h]).toEqual([4,4]);expect(Array.from(atob(exported.rgba),(c:string)=>c.charCodeAt(0))).toEqual(pixels());
 // The project has no document.sources entry for the personal image. Exercise
 // real Editor resolver snapshots through both recognition adapters after reopen.
 expect(doc.sources??[]).toEqual([]);expect(native.invoke.mock.calls.some(c=>c[0]==='project_accept')).toBe(true);
 const expectedPixels=Array.from(atob(exported.rgba),(c:string)=>c.charCodeAt(0));
 // E15: opening the panel recognizes automatically (only en-US is installed here), then reads the QR code.
 let qrRaster:any;
 vi.stubGlobal('Worker',class{onmessage:any;terminate(){}postMessage(raster:any){qrRaster=raster;queueMicrotask(()=>this.onmessage({data:{ok:true,result:{kind:'absent'}}}));}});
 await act(async()=>button('Copier le texte ou un QR code').click());
 await vi.waitFor(async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,0));});expect(host.textContent).toContain('Aucun QR code');});
 expect(native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr')).toHaveLength(1);
 const ocr=native.invoke.mock.calls.find(c=>c[0]==='editor_ocr')![1].request;
 expect(ocr.language).toBe('en-US');expect([ocr.w,ocr.h]).toEqual([4,4]);expect(Array.from(atob(ocr.rgba),(c:string)=>c.charCodeAt(0))).toEqual(expectedPixels);expect(host.textContent).toContain('SYNTH reopened');
 expect([qrRaster.w,qrRaster.h]).toEqual([4,4]);expect(Array.from(qrRaster.rgba)).toEqual(expectedPixels);
 await act(async()=>button('Arrière-plan').click());expect(host.querySelector('[aria-label="Arrière-plan"].ed-panel')).not.toBeNull();
 await act(async()=>host.querySelector<HTMLButtonElement>('[data-background-preset="noir"]')!.click());expect(pixels().slice(0,4)).toEqual([5,5,6,255]);
 await act(async()=>{const input=host.querySelector<HTMLInputElement>('[aria-label="Nom du préréglage"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'SYNTH noir');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>button('Enregistrer le préréglage').click());expect(host.querySelector('[data-layout-chooser]')?.textContent).toBe('SYNTH noir');
 await act(async()=>button('Annuler').click());expect(pixels().slice(0,4)).toEqual([0,255,0,255]);
 await act(async()=>button('Appliquer le préréglage').click());expect(pixels().slice(0,4)).toEqual([5,5,6,255]);
 await act(async()=>button('Annuler').click());expect(pixels().slice(0,4)).toEqual([0,255,0,255]);
 await act(async()=>button('Rétablir').click());expect(pixels().slice(0,4)).toEqual([5,5,6,255]);
 await act(async()=>button('Annuler').click());expect(pixels().slice(0,4)).toEqual([0,255,0,255]);
 await saveProject();expect(parse(native.invoke.mock.calls.find(c=>c[0]==='project_save')![1].json).document.background).toEqual(bg);
 // Invalid expansion is rejected atomically without dropping the current image.
 const margin=numberInput(host,'Marge')!;
 // Exercise real preview pixels during drag, without committing intermediate values.
 const marginInput=async(n:number)=>setNumber(margin,String(n));
 await act(async()=>margin.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})));
 await marginInput(2);expect([preview()!.width,preview()!.height]).toEqual([6,6]);
 await marginInput(3);expect([preview()!.width,preview()!.height]).toEqual([8,8]);
 await saveProject();expect(parse(native.invoke.mock.calls.filter(c=>c[0]==='project_save').at(-1)![1].json).document.background?.padding).toBe(1);
 await act(async()=>margin.dispatchEvent(new MouseEvent('pointerup',{bubbles:true})));
 await act(async()=>button('Annuler').click());expect([preview()!.width,preview()!.height]).toEqual([4,4]);
 await act(async()=>button('Rétablir').click());expect([preview()!.width,preview()!.height]).toEqual([8,8]);
 await act(async()=>button('Annuler').click());
 await setNumber(margin,'16384');
 expect(host.textContent).toContain('Fond refusé');expect(pixels().slice(0,4)).toEqual([0,255,0,255]);
 const importedFile=new File([new Uint8Array(source.toBuffer('image/png'))],'SYNTH.png',{type:'image/png'});
 const readAsDataURL=FileReader.prototype.readAsDataURL;
 const choose=async(file:File)=>{
  const input=host.querySelector<HTMLInputElement>('input[type=file]')!;Object.defineProperty(input,'files',{configurable:true,value:[file]});
  const loaded=new Promise<void>(resolve=>vi.spyOn(FileReader.prototype,'readAsDataURL').mockImplementationOnce(function(this:FileReader,blob:Blob){this.addEventListener('loadend',()=>resolve(),{once:true});readAsDataURL.call(this,blob);}));
  // Keep the real FileReader event and its state updates inside the same act.
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));await loaded;});
 };
 let release!:()=>void;const decoding=vi.fn(()=>new Promise<void>(resolve=>{release=resolve;}));
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:decoding});
 await choose(importedFile);await act(async()=>{await vi.waitFor(()=>expect(decoding).toHaveBeenCalled());});
 // Round-trip history must also invalidate a pending decode, even if the held object returns.
 await act(async()=>button('Rétablir').click());await act(async()=>button('Annuler').click());
 await act(async()=>release());expect(pixels().slice(0,4)).toEqual([0,255,0,255]);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 await choose(importedFile);await vi.waitFor(async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,0));});expect(host.textContent).not.toContain('Import de l’image…');});
 expect(pixels().slice(0,4)).toEqual([255,0,0,255]);
 await act(async()=>button('Annuler').click());expect(pixels().slice(0,4)).toEqual([0,255,0,255]);
 await act(async()=>button('Rétablir').click());expect(pixels().slice(0,4)).toEqual([255,0,0,255]);
 await saveProject();const saved=parse(native.invoke.mock.calls.filter(c=>c[0]==='project_save').at(-1)![1].json);expect(saved.document.background?.fill).toMatchObject({type:'image',w:4,h:4,ref:source.toDataURL('image/png')});
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{throw new Error('SYNTH decode error');}});
 await choose(importedFile);await vi.waitFor(async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,0));});expect(host.textContent).toContain('Import PNG impossible');});expect(pixels().slice(0,4)).toEqual([255,0,0,255]);
 await act(async()=>button('Copier le texte ou un QR code').click());expect(host.querySelector('[aria-label="Arrière-plan"].ed-panel')).toBeNull();expect(host.querySelector('[aria-label="Reconnaissance locale"]')).not.toBeNull();
 await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(document.activeElement).toBe(button('Copier le texte ou un QR code'));
 await act(async()=>button('Arrière-plan').click());await act(async()=>button('Retirer le fond').click());expect([preview()!.width,preview()!.height]).toEqual([2,2]);
 await act(async()=>button('Annuler').click());expect([preview()!.width,preview()!.height]).toEqual([4,4]);
 await act(async()=>button('Appliquer').click());expect(host.querySelector('[aria-label="Arrière-plan"].ed-panel')).toBeNull();expect(preview()).not.toBeNull();
 await act(async()=>button('Arrière-plan').click());await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(document.activeElement).toBe(button('Arrière-plan'));
 }finally{await act(async()=>root.unmount());host.remove();}
});
