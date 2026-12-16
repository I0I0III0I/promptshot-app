// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {defaults} from '../settings/model';
const boundary=vi.hoisted(()=>({invoke:vi.fn(),stage:{} as any,point:{x:100,y:100},rects:[] as any[],circles:[] as any[]}));
vi.mock('@tauri-apps/api/core',()=>({invoke:boundary.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:vi.fn(),minimize:vi.fn(),toggleMaximize:vi.fn()})}));
vi.mock('react-konva',async()=>{
 const {forwardRef,useImperativeHandle}=await import('react');
 const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});
 return {Stage:(p:any)=>{boundary.stage=p;return <>{p.children}</>;},Layer:Node,Group:Node,Line:Node,Circle:(p:any)=>{boundary.circles.push(p);return null;},Text:Node,Image:Node,Rect:(p:any)=>{boundary.rects.push(p);return null;},Shape:Node,Transformer:Node};
});
import {Editor} from './Editor';
it('uses official number/scroll controls, only two arrow types, and validates an editable crop as one undo action',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:vi.fn(async()=>{})});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=> '#ff0000'} as any);
 boundary.invoke.mockImplementation(async c=>c==='quick_info'?{id:1,w:400,h:300,at:0,bytes:0}:c==='get_settings'?defaults():null);
 const report=()=>boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
 const click=async(label:string)=>{const b=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);expect(b,label).not.toBeNull();await act(async()=>b!.click());};
 const crop=()=>boundary.rects.filter(p=>p.name==='crop-preview').at(-1);
 const event={evt:{button:0,shiftKey:false},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
 try{
 await act(async()=>root.render(<Editor id={1}/>));
 // Réglages numériques : curseurs DS (input range) de l'inspecteur, jamais de champ number natif.
 expect(host.querySelector('input[type="number"]')).toBeNull();
 expect(host.querySelector('aside input[type="range"][aria-label="Épaisseur"]')).not.toBeNull();expect(host.querySelectorAll('[role="scrollbar"]').length).toBeGreaterThanOrEqual(2);
 await click('Flèche');
 const types=host.querySelector('[role="radiogroup"][aria-label="Pointes"]')!;
 expect(Array.from(types.querySelectorAll('[role="radio"]')).map(e=>e.textContent)).toEqual(['Simple','Double']);
 await click('Recadrer');
 await act(async()=>{boundary.point={x:150,y:150};boundary.stage.onMouseDown(event);});
 await act(async()=>{boundary.point={x:450,y:350};boundary.stage.onMouseMove(event);});
 expect(crop()).toBeDefined();expect(report().crop).toBeNull();expect(report().canUndo).toBe(false);
 await act(async()=>boundary.stage.onMouseUp(event));
 expect(report().crop).toBeNull();expect(crop().draggable).toBe(true);
 await act(async()=>crop().onDragMove({cancelBubble:false,target:{x:()=>30,y:()=>40,position:vi.fn()}}));
 expect(crop()).toMatchObject({x:30,y:40});expect(report().crop).toBeNull();
 const handle=boundary.circles.filter(p=>p.name==='crop-handle-se').at(-1);expect(handle).toBeDefined();
 await act(async()=>handle.onDragMove({cancelBubble:false,target:{position:()=>({x:250,y:200})}}));
 expect(crop()).toMatchObject({x:30,y:40,width:220,height:160});expect(report().crop).toBeNull();
 await click('Annuler le recadrage');expect(report().crop).toBeNull();expect(report().canUndo).toBe(false);expect(host.querySelector('[aria-label="Valider le recadrage"]')).toBeNull();
 await act(async()=>{boundary.point={x:150,y:150};boundary.stage.onMouseDown(event);});
 await act(async()=>{boundary.point={x:450,y:350};boundary.stage.onMouseUp(event);});
 await click('Valider le recadrage');expect(report().crop).not.toBeNull();expect(report().canUndo).toBe(true);
 await click('Annuler');expect(report().crop).toBeNull();expect(report().canUndo).toBe(false);
 await click('Rétablir');expect(report().crop).not.toBeNull();
 // Validation au clavier (Entrée) : même effet, une seule entrée d'annulation.
 await click('Annuler');expect(report().crop).toBeNull();
 await act(async()=>{boundary.point={x:150,y:150};boundary.stage.onMouseDown(event);});
 await act(async()=>{boundary.point={x:450,y:350};boundary.stage.onMouseUp(event);});
 await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));});
 expect(report().crop).not.toBeNull();
 await click('Annuler');expect(report().crop).toBeNull();expect(report().canUndo).toBe(false);
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
