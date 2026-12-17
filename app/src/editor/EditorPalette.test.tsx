// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { defaults } from '../settings/model';
const boundary = vi.hoisted(() => ({ invoke: vi.fn(), stage: {} as Record<string, any>, point: {x:10,y:10} }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: boundary.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ close: vi.fn(), minimize: vi.fn(), toggleMaximize: vi.fn() }) }));
vi.mock('react-konva', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  const Node = forwardRef<any, any>((props, ref) => { useImperativeHandle(ref, () => ({ nodes: () => {}, getLayer: () => null, findOne: () => null })); return <>{props.children}</>; });
  return { Stage: (props: any) => { boundary.stage = props; return <>{props.children}</>; }, Layer:Node,Group:Node,Line:Node,Circle:Node,Text:Node,Image:Node,Rect:Node,Shape:Node,Transformer:Node };
});
import { Editor } from './Editor';
it('la palette recolore la sélection avec une entrée annuler/rétablir et devient la couleur du prochain tracé', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host); const root=createRoot(host);
  vi.stubGlobal('ResizeObserver', class { constructor(private cb: () => void) {} observe(){this.cb();} disconnect(){} });
  vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
  Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:vi.fn(async()=>{})});
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
  vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:(key:string)=>key==='--ps-red'?'#FF4B3E':key==='--ps-blue'?'#3D7BFF':'#000000'} as CSSStyleDeclaration);
  boundary.invoke.mockImplementation(async command => command==='quick_info' ? {id:1,w:400,h:300,at:0,bytes:0} : command==='get_settings' ? defaults() : null);
  const report=() => boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
  const click=async(label:string)=> { const button=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`); expect(button,label).not.toBeNull(); await act(async()=>button!.click()); };
  const draw=async()=>{
    const event={evt:{button:0,shiftKey:false},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
    await act(async()=>{boundary.point={x:100,y:100};boundary.stage.onMouseDown(event);});
    await act(async()=>{boundary.point={x:200,y:200};boundary.stage.onMouseUp(event);});
  };
  try {
    await act(async()=>root.render(<Editor id={1}/>));
    await draw(); expect(report().annotations[0].color).toBe('#FF4B3E');
    await click('Bleu'); expect(report().annotations[0].color).toBe('#3D7BFF');
    await click('Annuler'); expect(report().annotations[0].color).toBe('#FF4B3E');
    await click('Rétablir'); expect(report().annotations[0].color).toBe('#3D7BFF');
    await draw(); expect(report().annotations[1].color).toBe('#3D7BFF');
  } finally { await act(async()=>root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
