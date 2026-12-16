// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';

const b=vi.hoisted(()=>({invoke:vi.fn(),close:vi.fn(),onClose:vi.fn(),images:[] as any[]}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:b.close,onCloseRequested:b.onClose})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{if(p.image)b.images.push(p);useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
import {sample} from './model/testFixtures';
import {serialize,parse,type PshotFile} from './model/pshot';
const png='iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAYAAADDhn8LAAAAZUlEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAoIsBOPMAAbrqgvMAAAAASUVORK5CYII=';
let prefs=defaults();
const file=():PshotFile=>({format:'pshot',version:1,image:{w:200,h:100,png},document:{...sample(),annotations:[sample().annotations[0]],sources:[{w:200,h:100,ref:`data:image/png;base64,${png}`,transform:[1,0,0,1,200,0]}],w:400,crop:{x:10,y:10,w:300,h:80}}});
async function setup(project: {json:string;path:string}|null={json:serialize(file()),path:'C:/été capture.pshot'}){
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async()=>{}},naturalWidth:{configurable:true,get:()=>200},naturalHeight:{configurable:true,get:()=>100}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FF4B3E'} as any);
 b.invoke.mockReset();b.close.mockReset();b.onClose.mockResolvedValue(()=>{});b.images=[];
 b.invoke.mockImplementation(async c=>c==='get_settings'?prefs:c==='project_save'?'C:/été capture.pshot':c==='project_confirm_close'?'cancel':c==='quick_info'?{id:1,w:200,h:100,at:0}:c==='project_original'?png:null);
 await act(async()=>root.render(<Editor id={1} project={project??undefined}/>));
 const click=async(label:string)=>{const el=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);expect(el,label).not.toBeNull();await act(async()=>el!.click());};
 // Menu « Projet » de la barre de titre : ouvre le menu DS puis active l'élément.
 const menu=async(item:string)=>{await click('Projet');const el=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')).find(x=>x.textContent?.includes(item));expect(el,item).toBeDefined();await act(async()=>el!.click());};
 const closeButton=async(label:string)=>{const el=Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find(x=>x.textContent===label);expect(el,label).toBeDefined();await act(async()=>el!.click());};
 return {host,click,menu,closeButton,state:()=>host.querySelector('.ed-doc-state')?.textContent??'',report:()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)?.[1].data,dispose:async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}};
}

// S8 — Réglages > Arrière-plan : fond posé sur une NOUVELLE capture, jamais sur un projet rouvert.
it('applique le fond par défaut à une nouvelle capture, sans la marquer modifiée',async()=>{
 prefs={...defaults(),defaultBackground:'tide',defaultBackgroundPadding:32};
 const s=await setup(null);try{
  expect(s.state()).toBe('');
  await s.menu('Enregistrer le projet');
  const saved=parse(b.invoke.mock.calls.find(([c])=>c==='project_save')![1].json);
  expect(saved.document.background).toMatchObject({padding:32,fill:{type:'preset',id:'tide'}});
 }finally{await s.dispose();prefs=defaults();}
});
it('« Aucun » laisse la capture sans fond',async()=>{
 prefs={...defaults(),defaultBackground:'none',defaultBackgroundPadding:32};
 const s=await setup(null);try{
  await s.menu('Enregistrer le projet');
  expect(parse(b.invoke.mock.calls.find(([c])=>c==='project_save')![1].json).document.background).toBeUndefined();
 }finally{await s.dispose();prefs=defaults();}
});
it('ne touche jamais au fond d’un projet .pshot rouvert',async()=>{
 prefs={...defaults(),defaultBackground:'ember',defaultBackgroundPadding:128};
 const s=await setup();try{
  expect(s.state()).toBe('Enregistré');
  await s.click('Rotation 90°');await s.menu('Enregistrer le projet');
  expect(parse(b.invoke.mock.calls.find(([c])=>c==='project_save')![1].json).document.background).toBeUndefined();
 }finally{await s.dispose();prefs=defaults();}
});
