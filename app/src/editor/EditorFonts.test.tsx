// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {parse} from './model/pshot';
const boundary=vi.hoisted(()=>({invoke:vi.fn(),stage:{} as any,point:{x:100,y:100}}));
vi.mock('@tauri-apps/api/core',()=>({invoke:boundary.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return {Stage:(p:any)=>{boundary.stage=p;return <>{p.children}</>;},...Object.fromEntries(['Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]))};});
import {Editor} from './Editor';
it('chooses bundled fonts before creation and on selection, saves them and supports undo/redo',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{},measureText:(t:string)=>({width:t.length*10})} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=> '#ff0000'} as any);
 boundary.invoke.mockImplementation(async c=>c==='quick_info'?{id:1,w:400,h:300,at:0,bytes:0}:c==='project_original'?createCanvas(400,300).toBuffer('image/png').toString('base64'):c==='project_save'?'SYNTH.pshot':null);
 const load=vi.fn(async()=>[]);
 Object.defineProperty(document,'fonts',{configurable:true,value:{load,ready:Promise.resolve()}});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const click=async(label:string)=>{if(['Geist','Geist Mono'].includes(label))await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Police de texte"]')!.click());const b=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)??Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label);expect(b,label).not.toBeNull();await act(async()=>b!.click());};
 const font=()=>boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data.annotations[0]?.fontFamily;
 try{
 await act(async()=>root.render(<Editor id={1}/>));
 expect(load.mock.calls).toEqual([['16px "Geist Variable"'],['16px "Geist Mono Variable"']]);
 await click('Texte');
 expect(host.querySelector('[aria-label="Police de texte"]')).not.toBeNull();
 await click('Geist Mono');
 const e={evt:{button:0,shiftKey:false},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
 await act(async()=>boundary.stage.onMouseDown(e));await act(async()=>{boundary.point={x:300,y:200};boundary.stage.onMouseUp(e);});
 // Saisie directe sur le canevas : le texte est créé à la validation (sortie du champ).
 const field=host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Texte de l’annotation"]')!;expect(field).not.toBeNull();
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(field,'Bonjour');field.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>field.blur());
 expect(host.querySelector('textarea[aria-label="Texte de l’annotation"]')).toBeNull();
 expect(font()).toBe('Geist Mono Variable');
 await click('Geist');expect(font()).toBe('Geist Variable');
 await click('Annuler');expect(font()).toBe('Geist Mono Variable');
 await click('Rétablir');expect(font()).toBe('Geist Variable');
 expect(host.querySelector('[aria-label="mono"]')).toBeNull();
 await click('Ombre portée');await click('Sans effet');await click('Geist');
 await click('Projet');
 const item=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')).find(b=>b.textContent?.includes('Enregistrer le projet'));expect(item).toBeDefined();
 await act(async()=>item!.click());
 const saved=parse(boundary.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json).document.annotations[0];
 expect(saved.type).toBe('text');if(saved.type==='text'){expect(saved.fontFamily).toBe('Geist Variable');expect(saved.style).toBe('plain');}
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
