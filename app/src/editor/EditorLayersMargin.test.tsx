// @vitest-environment jsdom
import {act} from 'react';
import {numberInput,setNumber} from './numberField.testSupport';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {parse} from './model/pshot';
const boundary=vi.hoisted(()=>({invoke:vi.fn(),stage:{} as any,point:{x:100,y:100}}));
vi.mock('@tauri-apps/api/core',()=>({invoke:boundary.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return {Stage:(p:any)=>{boundary.stage=p;return <>{p.children}</>;},...Object.fromEntries(['Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]))};});
vi.mock('./BackgroundPreview',()=>({BackgroundPreview:(p:any)=><div data-preview-padding={p.doc.background?.padding}/> }));
import {Editor} from './Editor';
it('reorders front-first rows in both directions, keeps identity selection, ignores cancel/noop/stale drags and saves the same project order',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=> '#ff0000'} as any);
 boundary.invoke.mockImplementation(async c=>c==='quick_info'?{id:1,w:400,h:300,at:0,bytes:0}:c==='project_original'?createCanvas(400,300).toBuffer('image/png').toString('base64'):c==='project_save'?'SYNTH.pshot':null);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const report=()=>boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
 const click=async(label:string)=>{const b=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;expect(b,label).not.toBeNull();await act(async()=>b.click());};
 const saveProject=async()=>{await click('Projet');const item=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')).find(b=>b.textContent?.startsWith('Enregistrer le projet'));expect(item,'Enregistrer le projet').toBeDefined();await act(async()=>item!.click());expect(host.querySelector('[role="menu"]')).toBeNull();};
 const rows=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.ed-layer'));
 const ids=()=>report().annotations.map((a:any)=>a.id);
 const event=async(el:Element,type:string,y=0)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,clientY:y});Object.defineProperty(e,'dataTransfer',{value:{effectAllowed:'',dropEffect:'',setData:()=>{},getData:()=>''}});await act(async()=>el.dispatchEvent(e));};
 try{
 await act(async()=>root.render(<Editor id={1}/>));
 const e={evt:{button:0,shiftKey:false},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
 for(let n=0;n<3;n++){await act(async()=>{boundary.point={x:100+n*10,y:100};boundary.stage.onMouseDown(e);});await act(async()=>{boundary.point={x:300+n*10,y:200};boundary.stage.onMouseUp(e);});}
 const original=ids(),selected=original[2];expect(rows()[0].classList.contains('is-on')).toBe(true);
 expect(rows()[0].draggable).toBe(true);
 await event(rows()[0],'dragstart');await event(rows()[2],'dragover',1);await event(rows()[2],'drop',1); // lower half of jsdom zero-height row: behind
 expect(ids()).toEqual([selected,original[0],original[1]]);expect(rows()[2].classList.contains('is-on')).toBe(true);
 await saveProject();expect(parse(boundary.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json).document.annotations.map(a=>a.id)).toEqual([selected,original[0],original[1]]);
 await click('Annuler');expect(ids()).toEqual(original);expect(rows()[0].classList.contains('is-on')).toBe(true);
 await click('Rétablir');expect(ids()).toEqual([selected,original[0],original[1]]);
 await event(rows()[2],'dragstart');await event(rows()[0],'drop',-1);expect(ids()).toEqual(original);expect(rows()[0].classList.contains('is-on')).toBe(true);
 await event(rows()[0],'dragstart');await event(rows()[0],'drop');await event(rows()[0],'dragend');
 await event(rows()[0],'dragstart');await event(rows()[0],'dragend');await event(rows()[2],'drop',1);expect(ids()).toEqual(original);
 await event(rows()[0],'dragstart');await click('Annuler');const undone=ids();await event(rows()[2],'drop',1);expect(ids()).toEqual(undone);await click('Rétablir');expect(ids()).toEqual(original);
 await saveProject();const saved=parse(boundary.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json);expect(saved.document.annotations.map(a=>a.id)).toEqual(original);
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
it('updates margin preview during a pointer gesture but commits only once; undo/redo and project keep final margin',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 boundary.invoke.mockImplementation(async c=>c==='quick_info'?{id:1,w:400,h:300,at:0,bytes:0}:c==='project_original'?createCanvas(400,300).toBuffer('image/png').toString('base64'):c==='project_save'?'SYNTH.pshot':null);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const click=async(label:string)=>{await act(async()=>host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());};
 const saveProject=async()=>{await click('Projet');const item=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')).find(b=>b.textContent?.startsWith('Enregistrer le projet'));expect(item,'Enregistrer le projet').toBeDefined();await act(async()=>item!.click());expect(host.querySelector('[role="menu"]')).toBeNull();};
 const report=()=>boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
 const input=()=>numberInput(host,'Marge')!;
 const set=async(n:number)=>setNumber(input(),String(n));
 try{
 await act(async()=>root.render(<Editor id={1}/>));await click('Arrière-plan');
 await act(async()=>input().dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})));
 await set(80);await set(96);
 expect(host.querySelector('[data-preview-padding]')?.getAttribute('data-preview-padding')).toBe('96');
 // Save during preview uses committed state, never the transient document.
 await saveProject();expect(parse(boundary.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json).document.background).toBeUndefined();
 await act(async()=>input().dispatchEvent(new MouseEvent('pointerup',{bubbles:true})));
 await saveProject();expect(parse(boundary.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json).document.background?.padding).toBe(96);
 await click('Annuler');expect(host.querySelector('[data-preview-padding]')).toBeNull();
 await click('Rétablir');expect(host.querySelector('[data-preview-padding]')?.getAttribute('data-preview-padding')).toBe('96');
 await act(async()=>input().dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})));await set(120);await act(async()=>input().dispatchEvent(new MouseEvent('pointercancel',{bubbles:true})));expect(host.querySelector('[data-preview-padding]')?.getAttribute('data-preview-padding')).toBe('96');
 await act(async()=>input().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true})));await set(97);await set(98);await act(async()=>input().dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp',bubbles:true})));await click('Annuler');expect(input().value).toBe('96');
 await act(async()=>input().dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})));await set(120);await act(async()=>input().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(input().value).toBe('96');
 await act(async()=>input().dispatchEvent(new MouseEvent('pointerdown',{bubbles:true})));await set(16384);await act(async()=>input().dispatchEvent(new MouseEvent('pointerup',{bubbles:true})));expect(input().value).toBe('96');expect(host.textContent).toContain('Fond refusé');
 expect(report()).toBeDefined();
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
