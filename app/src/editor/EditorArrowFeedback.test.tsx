// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { defaults } from '../settings/model';
// @ts-expect-error Node test IO; application intentionally has no Node type dependency.
import { readFileSync } from 'node:fs';
const boundary=vi.hoisted(()=>({invoke:vi.fn(),stage:{} as any,point:{x:100,y:100},circles:[] as any[],shapes:[] as any[],images:[] as any[]}));
vi.mock('@tauri-apps/api/core',()=>({invoke:boundary.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:vi.fn(),minimize:vi.fn(),toggleMaximize:vi.fn()})}));
vi.mock('react-konva',async()=>{
 const {forwardRef,useImperativeHandle}=await import('react');
 const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});
 const Shape=forwardRef<any,any>((p,r)=>{boundary.shapes.push(p);return <Node {...p} ref={r}/>;});
 return {Stage:(p:any)=>{boundary.stage=p;return <>{p.children}</>;},Layer:Node,Group:Node,Line:Node,Circle:(p:any)=>{boundary.circles.push(p);return null;},Text:Node,Image:(p:any)=>{boundary.images.push(p);return null;},Rect:(p:any)=>{if(String(p.name).includes('-handle-'))boundary.circles.push(p);return null;},Shape,Transformer:Node};
});
import { Editor } from './Editor';
it('shows distinct flip axes without swapping actions and edits all three arrow handles with a single undo step',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:vi.fn(async()=>{})});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=> '#ff0000'} as any);
 boundary.invoke.mockImplementation(async c=>c==='quick_info'?{id:1,w:400,h:300,at:0,bytes:0}:c==='get_settings'?defaults():null);
 const report=()=>boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
 const click=async(label:string)=>{const b=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;expect(b,label).not.toBeNull();await act(async()=>b.click());};
 try{
 await act(async()=>root.render(<Editor id={1}/>));
 const horizontal=host.querySelector('[aria-label="Retournement horizontal"]')!,vertical=host.querySelector('[aria-label="Retournement vertical"]')!;
 expect(vertical.classList.contains('ed-flip-vertical')).toBe(true);expect(horizontal.classList.contains('ed-flip-vertical')).toBe(false);
 expect(readFileSync('src/editor/editor.css','utf8')).toMatch(/\.ed-flip-vertical\s+\.i-flip\s*\{\s*transform:\s*rotate\(90deg\)/);
 await click('Retournement horizontal');expect(boundary.images.at(-1)).toMatchObject({x:400,y:0,scaleX:1,scaleY:-1,rotation:-180});await click('Annuler (Ctrl+Z)');
 await click('Retournement vertical');expect(boundary.images.at(-1)).toMatchObject({x:0,y:300,scaleX:1,scaleY:-1,rotation:-0});await click('Annuler (Ctrl+Z)');
 await click('Flèche (A)');const event={target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
 await act(async()=>{boundary.point={x:100,y:100};boundary.stage.onMouseDown(event);});await act(async()=>{boundary.point={x:500,y:300};boundary.stage.onMouseUp(event);});
 const original=report().annotations[0];
 expect(boundary.shapes.filter(p=>p.annId===original.id).at(-1)).toMatchObject({lineCap:'round',lineJoin:'round'});
 for(const name of ['start','end','middle']){
  const handle=()=>boundary.circles.filter(p=>p.name===`arrow-handle-${name}`).at(-1);
  expect(handle(),name).toBeDefined();expect(handle().hitStrokeWidth*report().zoom).toBeGreaterThanOrEqual(8);
  const e={cancelBubble:false,target:{position:()=>({x:180,y:140})}};
  await act(async()=>handle().onDragStart(e));await act(async()=>handle().onDragMove(e));
  expect(report().annotations[0]).toEqual(original); // preview is not history
  await act(async()=>handle().onDragEnd(e));const edited=report().annotations[0];expect(edited).not.toEqual(original);
  if(name==='middle')expect(edited.style).toBe('curved');else expect(edited[name==='start'?'end':'start']).toEqual(original[name==='start'?'end':'start']);
  await click('Annuler (Ctrl+Z)');expect(report().annotations[0]).toEqual(original);await click('Rétablir (Ctrl+Y)');expect(report().annotations[0]).toEqual(edited);await click('Annuler (Ctrl+Z)');
 }
 const middle=()=>boundary.circles.filter(p=>p.name==='arrow-handle-middle').at(-1);
 const cancelEvent={cancelBubble:false,target:{position:()=>({x:210,y:180})}};
 await act(async()=>middle().onDragStart(cancelEvent));await act(async()=>middle().onDragMove(cancelEvent));
 expect(report().previewAnnotations[0]).not.toEqual(original);
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
 expect(report().annotations[0]).toEqual(original);expect(report().previewAnnotations[0]).toEqual(original);
 }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
