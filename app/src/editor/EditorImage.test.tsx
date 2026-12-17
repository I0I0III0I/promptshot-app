// @vitest-environment jsdom
import {act} from 'react';
import {setNumber} from './numberField.testSupport';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
const b=vi.hoisted(()=>({invoke:vi.fn(),stage:{} as any,nodes:[] as any[],images:[] as any[],p:{x:100,y:100}}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');
 const Node=forwardRef<any,any>((p,r)=>{if(p.annId)b.nodes.push(p);if(p.image)b.images.push(p);useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});
 return {Stage:(p:any)=>{b.stage=p;return <>{p.children}</>;},Layer:Node,Group:Node,Line:Node,Circle:Node,Text:Node,Image:Node,Rect:Node,Shape:Node,Transformer:Node};});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
import {compose} from './view';
import {transformPoint} from './model/ops';
import {createWorkspace,workspaceBounds} from './workspace';
it('real editor actions transform, move, resize, drop and undo editable content',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:async()=>{}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(new Proxy({} as any,{get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>{o[k]=v;return true;}}));
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FF4B3E'} as any);
 b.invoke.mockImplementation(async c=>c==='get_settings'?defaults():c==='quick_info'?{id:1,w:400,h:300,at:0}:null);
 const report=()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
 const click=async(label:string)=>{const el=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);expect(el,label).not.toBeNull();await act(async()=>el!.click());};
 try{
  await act(async()=>root.render(<Editor id={1}/>));
  const e={evt:{button:0,shiftKey:false},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>b.p})}};
  await act(async()=>b.stage.onMouseDown(e));await act(async()=>{b.p={x:200,y:200};b.stage.onMouseUp(e);});
  const original=report().annotations[0];
  // E8 : le bloc Image n'apparaît que sans annotation sélectionnée.
  expect(host.querySelector('button[aria-label="Rotation 90°"]')).toBeNull();
  await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
  await click('Rotation 90°');expect(report().w).toBe(300);expect(report().h).toBe(400);
  const rotated=report().annotations[0],n=b.nodes.at(-1);
  expect(n.x).toBeCloseTo(300-original.y);expect(n.y).toBeCloseTo(original.x);
  await act(async()=>n.onDragEnd({target:{getTransform:()=>({getMatrix:()=>[0,1,-1,0,n.x+10,n.y]})}}));
  expect(report().annotations[0].transform[4]).toBeCloseTo(rotated.transform[4]+10);
  await click('Retournement horizontal');await click('Retournement vertical');
  await click('Annuler');await click('Rétablir');
  const reflected=b.nodes.at(-1), scaled=compose({...reflected,scaleX:reflected.scaleX*2,scaleY:reflected.scaleY*3});
  await act(async()=>reflected.onTransformEnd({target:{getTransform:()=>({getMatrix:()=>scaled})}}));
  const transformed=report().annotations[0];
  expect(transformed.w).toBe(original.w);expect(transformed.h).toBe(original.h);
  const corner=transformPoint(transformed.transform,original);
  expect(corner.x).toBeCloseTo(reflected.x);expect(corner.y).toBeCloseTo(reflected.y);
  const width=host.querySelector<HTMLInputElement>('input[aria-label="Largeur image"]')!;
  expect(width).not.toBeNull();
  await setNumber(width,'600');
  expect(report().w).toBe(600);expect(report().h).toBe(800); // appliqué sur Entrée, proportions conservées par défaut
  expect(report().annotations[0].w).toBe(original.w);
  await click('Annuler');expect(report().w).toBe(300);
  Object.defineProperties(HTMLImageElement.prototype,{naturalWidth:{configurable:true,get:()=>2},naturalHeight:{configurable:true,get:()=>3}});
  const drop=new Event('drop',{bubbles:true,cancelable:true});
  Object.defineProperty(drop,'dataTransfer',{value:{files:[new File(['original'],'add.png',{type:'image/png'})]}});
  await act(async()=>{host.querySelector('main')!.dispatchEvent(drop);await new Promise(r=>setTimeout(r,40));});
  expect(report().w).toBe(300);expect(report().sources).toHaveLength(1);
  expect(report().annotations).toHaveLength(1);expect(report().annotations[0].w).toBe(original.w);
  await click('Annuler');expect(report().w).toBe(300);expect(report().sources??[]).toHaveLength(0);
  await click('Rétablir');expect(report().sources).toHaveLength(1);
  const invalid=new Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(invalid,'dataTransfer',{value:{files:[new File(['svg'],'x.svg',{type:'image/svg+xml'})]}});
  await act(async()=>host.querySelector('main')!.dispatchEvent(invalid));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Formats acceptés');expect(report().w).toBe(300);
  await click('Projecteur');b.images=[];
  await act(async()=>{b.p={x:110,y:120};b.stage.onMouseDown(e);});
  await act(async()=>{b.p={x:180,y:200};b.stage.onMouseUp(e);});
  expect(report().annotations.at(-1).type).toBe('spotlight');
  const bounds=workspaceBounds(createWorkspace({...report(),crop:null}));
  expect(b.images.filter(p=>p.listening===false).map(p=>[p.width,p.height])).toContainEqual([Math.ceil(bounds.x+bounds.w)-Math.floor(bounds.x),Math.ceil(bounds.y+bounds.h)-Math.floor(bounds.y)]); // physical overhang, independent of preserved viewport zoom
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
