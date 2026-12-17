// @vitest-environment jsdom
import {SOFT_SHADOW_STYLE} from './presentationShadow';
import {act} from 'react';
import {numberInput,setNumber} from './numberField.testSupport';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData,type Canvas} from '@napi-rs/canvas';
const native=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {createDocument} from './model/ops';
import {serialize,parse} from './model/pshot';
import {exportCall} from '../ipcTestKit';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it.each(['project','quick-on','quick-off','legacy-quick','admission-shadow','admission-background'])('shadow history, final preview/export and intact original via %s',async assignment=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const admission=assignment.startsWith('admission'),w=admission?(assignment==='admission-shadow'?16300:16280):20,h=admission?1:15;
 const source=createCanvas(w,h);source.getContext('2d').fillStyle='#FF0000';source.getContext('2d').fillRect(0,0,w,h);
 const png=source.toBuffer('image/png').toString('base64');
 const doc={...createDocument({w,h,ref:'capture:7'}),...(admission?{background:{version:1 as const,padding:0,ratio:'auto' as const,alignment:'center' as const,fill:{type:'solid' as const,color:'#FFFFFF' as const}},...(assignment==='admission-background'?{presentationShadow:true}:{})}:{})};
 const project={path:'SYNTH.pshot',json:serialize({format:'pshot',version:1,image:{w,h,png},document:doc})};
 native.invoke.mockImplementation(async command=>command==='project_save'?'SYNTH.pshot':command==='project_original'?png:command==='quick_info'?{id:7,w:20,h:15,...(assignment==='legacy-quick'?{}:{presentationShadow:assignment==='quick-on'})}:command==='editor_export'?{status:'copied'}:null);
 vi.stubGlobal('ResizeObserver',class{observe(el:HTMLElement){Object.defineProperty(el,'clientWidth',{configurable:true,value:800});Object.defineProperty(el,'clientHeight',{configurable:true,value:600});}disconnect(){}});
 vi.stubGlobal('requestAnimationFrame',()=>0);
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 for(const [key,value] of [['naturalWidth',w],['naturalHeight',h]] as const)Object.defineProperty(HTMLImageElement.prototype,key,{configurable:true,get:()=>value});
 const backing=new WeakMap<HTMLCanvasElement,Canvas>();
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){
 let c=backing.get(this);if(!c||c.width!==this.width||c.height!==this.height){c=createCanvas(this.width,this.height);backing.set(this,c);}const ctx=c.getContext('2d');
 return new Proxy(ctx,{get(target,key){
 if(key==='drawImage')return (image:any,...args:any[])=>{(ctx.drawImage as any)(image instanceof HTMLImageElement?source:image instanceof HTMLCanvasElement?backing.get(image):image,...args);};
 if(key==='getImageData')return (...args:any[])=>{const p=(ctx.getImageData as any)(...args);return {width:p.width,height:p.height,data:new Uint8ClampedArray(p.data)};};
 if(key==='putImageData')return (p:any,x:number,y:number)=>ctx.putImageData(new ImageData(p.data,p.width,p.height),x,y);
 const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
 },set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;
 });
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const button=(label:string)=>host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)??Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label)!;
 const click=async(label:string)=>{expect(button(label),label).toBeTruthy();await act(async()=>button(label).click());};
 const preview=()=>host.querySelector<HTMLCanvasElement>('[aria-label="Aperçu de sortie confidentiel"]');
 const save=async()=>{await click('Projet');const item=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(b=>b.textContent?.startsWith('Enregistrer le projet'));expect(item,'Enregistrer le projet').toBeDefined();await act(async()=>item!.click());return parse(native.invoke.mock.calls.filter(c=>c[0]==='project_save').at(-1)![1].json);};
 try{
 await act(async()=>root.render(<Editor id={7} project={assignment==='project'||admission?project:undefined}/>));
 if(admission){
   await click('Arrière-plan');
   if(assignment==='admission-shadow'){
     expect(button('Ombre de présentation').disabled).toBe(true);
     expect(host.textContent).toContain('Ajoutez une marge pour afficher l’ombre.');
     await click('Ombre de présentation');
     expect(button('Annuler').disabled).toBe(true);
     const unchanged=await save();expect(unchanged.document).toEqual(doc);expect(unchanged.image.png).toBe(png);return;
   }
   else await setNumber(numberInput(host,'Marge')!,'2');
   expect(host.textContent).toContain(assignment==='admission-shadow'?'Ombre refusée':'Fond refusé');
   expect(button('Annuler').disabled).toBe(true);
   const refused=await save();expect(refused.document).toEqual(doc);expect(refused.image.png).toBe(png);return;
 }
 if(assignment==='quick-on'){
   expect([preview()!.width,preview()!.height]).toEqual([122,117]);
   const initial=await save();expect(initial.document.presentationShadow).toBe(true);expect(initial.image.png).toBe(png);
   await click('Copier');expect(exportCall(native.invoke.mock.calls.find(c=>c[0]==='editor_export')!)).toMatchObject({w:122,h:117});
   await act(async()=>root.render(<Editor key="reopened" id={0} project={{path:'REOPENED.pshot',json:serialize(initial)}}/>));
   expect([preview()!.width,preview()!.height]).toEqual([122,117]);expect((await save()).image.png).toBe(png);
   await click('Arrière-plan');await click('Ombre de présentation');expect((await save()).document.presentationShadow).toBe(false);
   await click('Annuler');const legacy=(await save()).document;expect(legacy.presentationShadow).toBe(true);
   // Un .pshot existant (ombre sans style) garde l'ancien rendu : aucun style ajouté.
   expect(legacy.presentationShadowStyle).toBeUndefined();return;
 }
 if(assignment!=='project')expect((await save()).document.presentationShadow??false).toBe(false);
 await click('Arrière-plan');await click('Ombre de présentation');
 expect([preview()!.width,preview()!.height]).toEqual([122,117]);
 let saved=await save();expect(saved.document.presentationShadow).toBe(true);expect(saved.document.background).toBeUndefined();
 // Nouvelle activation : défaut adouci écrit explicitement dans le document.
 expect(saved.document.presentationShadowStyle).toEqual(SOFT_SHADOW_STYLE);expect(saved.image.png).toBe(png);expect(saved.document.image).toEqual(doc.image);expect(saved.document.annotations).toEqual(doc.annotations);
 await click('Annuler');expect((await save()).document.presentationShadow??false).toBe(false);expect([preview()!.width,preview()!.height]).toEqual([20,15]);
 await click('Rétablir');await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect([preview()!.width,preview()!.height]).toEqual([122,117]);
 await click('Copier');const exported=exportCall(native.invoke.mock.calls.find(c=>c[0]==='editor_export')!);expect([exported.w,exported.h]).toEqual([122,117]);
 const pixels=backing.get(preview()!)!.getContext('2d').getImageData(0,0,122,117).data;expect(Array.from(exported.rgba)).toEqual(Array.from(pixels));expect(Array.from(pixels).some((v,i)=>i%4===3&&v>0&&v<255)).toBe(true);
 await click('Arrière-plan');await click('Ombre de présentation');saved=await save();expect(saved.document.presentationShadow).toBe(false);expect(saved.image.png).toBe(png);
 }finally{await act(async()=>root.unmount());host.remove();}
});
