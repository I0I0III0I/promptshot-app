// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
const b=vi.hoisted(()=>({invoke:vi.fn(),stage:{} as any,images:[] as any[],transformer:{} as any}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{if(p.image)b.images.push(p);useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return {Stage:(p:any)=>{b.stage=p;return <>{p.children}</>;},Layer:Node,Group:Node,Line:Node,Circle:Node,Text:Node,Image:Node,Rect:Node,Shape:Node,Transformer:forwardRef<any,any>((p,r)=>{b.transformer=p;useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return null;})};});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
it('exposes both image layers, snaps live move, commits once, resizes, cancels and undoes',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async()=>{}},naturalWidth:{configurable:true,get:()=>40},naturalHeight:{configurable:true,get:()=>30}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FF4B3E'} as any);
 b.invoke.mockImplementation(async c=>c==='get_settings'?defaults():c==='quick_info'?{id:1,w:100,h:80,at:0}:null);
 const report=()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
 const click=async(label:string)=>{await act(async()=>host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());};
 try{
 await act(async()=>root.render(<Editor id={1}/>));
 expect(host.querySelectorAll('.ed-image-layer')).toHaveLength(1);
 const drop=new Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(drop,'dataTransfer',{value:{files:[new File(['x'],'add.png',{type:'image/png'})]}});
 await act(async()=>{host.querySelector('main')!.dispatchEvent(drop);await new Promise(r=>setTimeout(r,40));});
 expect(host.querySelectorAll('.ed-image-layer')).toHaveLength(2);
 await act(async()=>host.querySelector('[data-image-index="0"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',altKey:true,bubbles:true})));
 expect(report().workspace.imageOrder).toEqual([1,0]);
 await click('Annuler (Ctrl+Z)');expect(report().workspace.imageOrder).toEqual([0,1]);
 const image=()=>b.images.filter(p=>p.annId==='image:1').at(-1)!;
 expect(b.images.at(-1).listening).toBe(false);
 await act(async()=>host.querySelector<HTMLButtonElement>('[data-image-index="1"]')!.click());expect(b.transformer.resizeEnabled).toBe(true);expect(image()?.draggable).toBe(true);
 let matrix=[1,0,0,1,101,0];const node={getTransform:()=>({getMatrix:()=>matrix}),setAttrs:vi.fn(),stopDrag:vi.fn()};
 await act(async()=>image().onDragStart({target:node}));await act(async()=>image().onDragMove({target:node}));expect(report().sources[0].transform[4]).toBe(100);
 matrix=[1,0,0,1,70,15];await act(async()=>image().onDragEnd({target:node}));expect(report().sources[0].transform).toEqual(matrix);
 await click('Annuler (Ctrl+Z)');expect(report().sources[0].transform).toEqual([1,0,0,1,100,0]);
 await click('Rétablir (Ctrl+Y)');expect(report().sources[0].transform).toEqual(matrix);
 await act(async()=>image().onTransformStart({target:node}));matrix=[2,0,0,2,60,10];await act(async()=>image().onTransformEnd({target:node}));expect(report().sources[0].transform).toEqual(matrix);
 await click('Annuler (Ctrl+Z)');expect(report().sources[0].transform).toEqual([1,0,0,1,70,15]);
 await act(async()=>image().onDragStart({target:node}));matrix=[1,0,0,1,1,1];await act(async()=>image().onDragMove({target:node}));
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await act(async()=>image().onDragEnd({target:node}));expect(report().sources[0].transform).toEqual([1,0,0,1,70,15]);
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
