// @vitest-environment jsdom
// Offline reproduction of preserved CDP event ordering, not native qualification.
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';

import {createCanvas,loadImage,type Canvas} from '@napi-rs/canvas';
import {numberInput} from './numberField.testSupport';
const b=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({onCloseRequested:async()=>()=>{}})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
import {parse} from './model/pshot';
const {readFileSync}=await vi.importActual<{readFileSync:(path:string,encoding:'utf8')=>string}>('node:fs');
const json=readFileSync('../tools/native-ready/delivery-ready/fixtures/dark-curved.pshot','utf8');
const fixture=parse(json);
type UserPath='mouse'|'keyboard'|'input-shortcut'|'escape'|'active-text';
async function run(focusUndo:boolean,userPath?:UserPath){
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 const images=new WeakMap<HTMLImageElement,Awaited<ReturnType<typeof loadImage>>>(),surfaces=new WeakMap<HTMLCanvasElement,Canvas>();
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async function(this:HTMLImageElement){images.set(this,await loadImage(this.src));}},naturalWidth:{configurable:true,get(){return images.get(this)?.width??0;}},naturalHeight:{configurable:true,get(){return images.get(this)?.height??0;}}});
 function surface(el:HTMLCanvasElement){let c=surfaces.get(el);if(!c||c.width!==el.width||c.height!==el.height){c=createCanvas(el.width,el.height);surfaces.set(el,c);}return c;}
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){const ctx=surface(this).getContext('2d');return new Proxy(ctx,{get(target,key){if(key==='drawImage')return (source:any,...args:any[])=>{const native=source instanceof HTMLCanvasElement?surface(source):source instanceof HTMLImageElement?images.get(source):source;return (target.drawImage as any)(native,...args);};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;},set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FF4B3E'} as any);
 b.invoke.mockReset();b.invoke.mockImplementation(async c=>c==='get_settings'?defaults():c==='project_save'?'SYNTH.pshot':c==='editor_pending'?{json,path:'SYNTH.pshot'}:null);
 // Boutons nommés par aria-label, ou élément du menu DS « Projet » (role="menuitem") par son texte.
 const button=(name:string)=>(host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)??Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')).find(x=>x.textContent?.includes(name)))!;
 const events:string[]=[];
 for(const type of ['mousedown','focusin','focusout','mouseup','click','keydown','keyup','input'])host.addEventListener(type,e=>{
  const el=e.target as HTMLElement,name=el.getAttribute('aria-label')??(el instanceof HTMLInputElement?el.labels?.[0]?.textContent:undefined)??el.tagName;
  events.push(`${type}:${name}${e instanceof KeyboardEvent?`:${e.ctrlKey?'Ctrl+':''}${e.key}`:''}`);
 });
 const click=async(name:string)=>{await act(async()=>button(name).click());};
 // jsdom does not perform the browser's mousedown focus default action.
 // Model it explicitly, BETWEEN mousedown and mouseup/click, not after Undo.
 const mouse=async(name:string)=>{
  const el=button(name);
  await act(async()=>el.dispatchEvent(new MouseEvent('pointerdown',{button:0,bubbles:true,cancelable:true})));
  let allowed=false;await act(async()=>{allowed=el.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}));});
  if(allowed)await act(async()=>el.focus());
  await act(async()=>{el.dispatchEvent(new MouseEvent('mouseup',{button:0,bubbles:true}));el.click();});
 };
 const key=async(key:string,ctrlKey=false)=>{
  const e=new KeyboardEvent('keydown',{key,ctrlKey,bubbles:true,cancelable:true});
  await act(async()=>document.activeElement!.dispatchEvent(e));
  await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keyup',{key,ctrlKey,bubbles:true,cancelable:true})));
  return e;
 };
 vi.stubGlobal('__TAURI_INTERNALS__',{metadata:{currentWindow:{label:'offline-SYNTH'}},invoke:b.invoke});
 const source=readFileSync('../tools/v3-i08/native-final/editor_probe.mjs','utf8').replace('export async function editorProbe','async function editorProbe');
 const probe=new Function(source+';return editorProbe;')();
 const report=async()=>(await probe({label:'offline-SYNTH',imageId:0,path:'SYNTH.pshot'})).document;
 try{
  await act(async()=>root.render(<Editor id={0} project={{json,path:'SYNTH.pshot'}}/>));
  for(let i=0;i<100&&!host.textContent!.includes('Projet ouvert :');i++)await act(async()=>{await new Promise(r=>setTimeout(r,10));});
  expect(host.textContent).toContain('Projet ouvert :');
  if(userPath)await mouse('Arrière-plan');else await click('Arrière-plan');
  let field=numberInput(host,'Marge')!;await act(async()=>field.focus());
  if(userPath==='active-text'||userPath==='escape'){
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'72');field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'72'}));});
   expect((await report()).background).toBeUndefined();
   if(userPath==='active-text'){
    const textUndo=await key('z',true);expect(textUndo.defaultPrevented).toBe(false);
    // Browser text-history default is not implemented by jsdom: do not fake a document Undo.
    expect((await report()).background).toBeUndefined();expect(field.value).toBe('72');
    await key('Enter');expect((await report()).background.padding).toBe(72);
    await mouse('Annuler');expect((await report()).background).toBeUndefined();
   }else{
    await key('Escape');expect((await report()).background).toBeUndefined();
    expect(numberInput(host,'Marge')!.value).toBe('64');
   }
   field=numberInput(host,'Marge')!;await act(async()=>field.focus());
  }
  for(const type of ['keydown','keyup'])await act(async()=>field.dispatchEvent(new KeyboardEvent(type,{key:'ArrowUp',bubbles:true})));
  const changed=await report();expect(changed.background.padding).toBe(65);
  if(userPath){
   if(userPath==='input-shortcut'){
    expect((await key('z',true)).defaultPrevented).toBe(false);
    expect((await report()).background.padding).toBe(65);expect(document.activeElement).toBe(field);
   }
   await mouse('Annuler');expect((await report()).background).toBeUndefined();
   if(userPath==='keyboard'){
    expect((await key('y',true)).defaultPrevented).toBe(true);expect((await report()).background.padding).toBe(65);
    expect((await key('z',true)).defaultPrevented).toBe(true);
   }else{await mouse('Rétablir');await mouse('Annuler');}
  }else{
   await click('Annuler');await click('Rétablir');
   if(focusUndo)await act(async()=>button('Annuler').focus());
   await click('Annuler');
  }
  const restored=await report();expect(restored.background).toBeUndefined();
  if(userPath)await mouse('Arrière-plan');else await click('Arrière-plan');const postHook=await report();
  // Enregistrer passe désormais par le menu « Projet » de la barre de titre.
  if(userPath){await mouse('Projet');await mouse('Enregistrer le projet');}else{await click('Projet');await click('Enregistrer le projet');}
  const saved=parse(b.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json);
  if(userPath){
   const down=events.indexOf('mousedown:Annuler'),blur=events.indexOf('focusout:Marge'),clicked=events.indexOf('click:Annuler');
   if(userPath==='mouse'||userPath==='input-shortcut'||userPath==='keyboard'){expect(blur).toBeGreaterThan(down);expect(clicked).toBeGreaterThan(blur);}
   console.info('USER_EXPOSURE '+JSON.stringify({path:userPath,events,restoredBackground:restored.background??null}));
  }
  return {changed,restored,postHook,saved};
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
}
it('reproduces legacy synthetic click: close focuses toolbar, blur reapplies stale 65 before Save',async()=>{
 const r=await run(false);expect(r.postHook.background).toEqual(r.changed.background);expect(r.saved.document.background).toEqual(r.changed.background);expect(r.saved.document).not.toEqual(fixture.document);
 const {background,...remaining}=r.saved.document;expect(remaining).toEqual(fixture.document);expect(r.saved.image).toEqual(fixture.image);
});
it('focus-before-undo follows mounted button interaction and preserves entire curved fixture on Save',async()=>{
 const r=await run(true);expect(r.postHook.background).toBeUndefined();expect(r.saved).toEqual(fixture);
});
it.each<UserPath>(['mouse','keyboard','input-shortcut','escape','active-text'])('realistic %s path does not reapply stale margin after document Undo',async path=>{
 const r=await run(false,path);expect(r.postHook.background).toBeUndefined();expect(r.saved).toEqual(fixture);
});
