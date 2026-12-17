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
const key=async(k:string,o:KeyboardEventInit={})=>act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,...o}));});
it('gestes standard (E6) et saisie directe du texte (E2), chacun en une entrée d’historique', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host); const root=createRoot(host);
  vi.stubGlobal('ResizeObserver', class { constructor(private cb: () => void) {} observe(){this.cb();} disconnect(){} });
  vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
  Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:vi.fn(async()=>{})});
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{},measureText:(t:string)=>({width:t.length*10}),font:''} as any);
  vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#000000'} as unknown as CSSStyleDeclaration);
  boundary.invoke.mockImplementation(async command => command==='quick_info' ? {id:1,w:400,h:300,at:0,bytes:0} : command==='get_settings' ? defaults() : null);
  const report=() => boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
  const anns=()=>report().annotations as Array<{id:string;type:string;text?:string;transform:number[]}>;
  const event=(shiftKey=false)=>({evt:{button:0,shiftKey},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}});
  const draw=async(from:{x:number;y:number},to:{x:number;y:number},shift=false)=>{
    await act(async()=>{boundary.point=from;boundary.stage.onMouseDown(event(shift));});
    await act(async()=>{boundary.point=to;boundary.stage.onMouseMove?.(event(shift));boundary.stage.onMouseUp(event(shift));});
  };
  try {
    await act(async()=>root.render(<Editor id={1}/>));
    // Maj : carré.
    await key('r');await draw({x:100,y:100},{x:220,y:160},true);
    const r=anns()[0] as any;expect(r.type).toBe('rect');expect(Math.abs(r.w)).toBeCloseTo(Math.abs(r.h));
    // Ctrl+D : duplication décalée, sélectionnée.
    await key('d',{ctrlKey:true});expect(anns()).toHaveLength(2);expect(anns()[1].id).not.toBe(anns()[0].id);
    const before=anns()[1].transform[4];
    // Flèches : 1 px, Maj = 10 px, coalescés en une seule entrée d’historique.
    await key('ArrowRight');await key('ArrowRight',{shiftKey:true});
    expect(anns()[1].transform[4]-before).toBeCloseTo(11);
    await key('z',{ctrlKey:true});expect(anns()[1].transform[4]).toBeCloseTo(before);
    await key('y',{ctrlKey:true});
    // Ctrl+A puis Suppr : une seule entrée ; Ctrl+Z restaure tout.
    await key('a',{ctrlKey:true});await key('Delete');expect(anns()).toHaveLength(0);
    await key('z',{ctrlKey:true});expect(anns()).toHaveLength(2);
    // Ctrl+C / Ctrl+V.
    await key('a',{ctrlKey:true});await key('c',{ctrlKey:true});await key('v',{ctrlKey:true});expect(anns()).toHaveLength(4);
    // E2 : clic avec l’outil Texte = saisie directe sur le canevas.
    await key('Escape');await key('t');
    await act(async()=>{boundary.point={x:300,y:300};boundary.stage.onMouseDown(event());});
    await act(async()=>{boundary.stage.onMouseUp(event());});
    const area=host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Texte de l’annotation"]');
    expect(area).not.toBeNull();
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,'Bonjour');area!.dispatchEvent(new Event('input',{bubbles:true}));});
    await act(async()=>{area!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
    expect(host.querySelector('textarea[aria-label="Texte de l’annotation"]')).toBeNull();
    const text=anns().at(-1)!;expect(text.type).toBe('text');expect(text.text).toBe('Bonjour');
    await key('z',{ctrlKey:true});expect(anns().some(a=>a.type==='text')).toBe(false);
    // Texte vide à la création : rien n’est ajouté.
    await act(async()=>{boundary.point={x:320,y:200};boundary.stage.onMouseDown(event());});
    await act(async()=>{boundary.stage.onMouseUp(event());});
    const empty=host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Texte de l’annotation"]')!;
    await act(async()=>{empty.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
    expect(anns().some(a=>a.type==='text')).toBe(false);
  } finally { await act(async()=>root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
