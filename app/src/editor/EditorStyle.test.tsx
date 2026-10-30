// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { defaults } from '../settings/model';
const boundary = vi.hoisted(() => ({ invoke: vi.fn(), stage: {} as Record<string, any>, point: {x:10,y:10}, rects: [] as Record<string, any>[] }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: boundary.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ close: vi.fn(), minimize: vi.fn(), toggleMaximize: vi.fn() }) }));
vi.mock('react-konva', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  const Node = forwardRef<any, any>((props, ref) => { useImperativeHandle(ref, () => ({ nodes: () => {}, getLayer: () => null, findOne: () => null })); return <>{props.children}</>; });
  const Rect = forwardRef<any, any>((props, ref) => { boundary.rects.push(props); return <Node {...props} ref={ref}/>; });
  return { Stage: (props: any) => { boundary.stage = props; return <>{props.children}</>; }, Layer:Node,Group:Node,Line:Node,Circle:Node,Text:Node,Image:Node,Rect,Shape:Node,Transformer:Node };
});
import { Editor } from './Editor';
it('place Glisser avant Exporter dans le titre, sans action anglaise dans le pied', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host); const root=createRoot(host);
  vi.stubGlobal('ResizeObserver', class { observe(){} disconnect(){} });
  vi.stubGlobal('Image', class { src=''; decode(){return new Promise(()=>{});} });
  boundary.invoke.mockImplementation(command => command==='quick_info' ? new Promise(()=>{}) : Promise.resolve(command==='get_settings' ? defaults() : null));
  try {
    await act(async()=>root.render(<Editor id={1}/>));
    const actions=Array.from(host.querySelectorAll<HTMLButtonElement>('header button'));
    const drag=actions.find(button=>button.textContent?.trim()==='Glisser');
    const exporter=actions.find(button=>button.textContent?.trim()==='Exporter');
    expect(drag).toBeDefined();
    expect(exporter).toBeDefined();
    expect(actions.indexOf(drag!)).toBeLessThan(actions.indexOf(exporter!));
    expect(drag!.disabled).toBe(true);
    expect(host.querySelector('footer')?.textContent).not.toMatch(/Drag me|Glisser/);
    expect(host.textContent).not.toContain('Drag me');
  } finally { await act(async()=>root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
it('révèle chaque outil focalisé dans la barre défilante, même partiellement visible', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host); const root=createRoot(host);
  vi.stubGlobal('ResizeObserver', class { observe(){} disconnect(){} });
  vi.stubGlobal('Image', class { src=''; decode(){return new Promise(()=>{});} });
  boundary.invoke.mockImplementation(command => command==='quick_info' ? new Promise(()=>{}) : Promise.resolve(command==='get_settings' ? defaults() : null));
  try {
    await act(async()=>root.render(<Editor id={1}/>));
    const bar=host.querySelector<HTMLElement>('.ed-toolbar')!;
    bar.scrollIntoView=vi.fn();
    await act(async()=>bar.focus());
    expect(bar.scrollIntoView).not.toHaveBeenCalled();
    for(const button of Array.from(bar.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))) {
      button.scrollIntoView=vi.fn();
      await act(async()=>button.focus());
      expect(button.scrollIntoView,button.getAttribute('aria-label')!).toHaveBeenCalledWith({block:'nearest',inline:'nearest'});
    }
  } finally { await act(async()=>root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
it('règle épaisseur et rayon du rectangle, historique et prochains tracés avec contrôles DS', async () => {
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
    const event={target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
    await act(async()=>{boundary.point={x:100,y:100};boundary.stage.onMouseDown(event);});
    await act(async()=>{boundary.point={x:200,y:200};boundary.stage.onMouseUp(event);});
  };
  try {
    await act(async()=>root.render(<Editor id={1}/>));
    await draw(); expect(report().annotations[0].thickness).toBe(4);
    const setRadius=async(value:string)=>{
      const input=host.querySelector<HTMLInputElement>('input[aria-label="Rayon"]');
      expect(input, 'contrôle Rayon DS du rectangle contour').not.toBeNull();
      expect(input!.type).toBe('range');
      await act(async()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
        input!.dispatchEvent(new Event('input',{bubbles:true}));
        input!.dispatchEvent(new Event('change',{bubbles:true}));
      });
    };
    await setRadius('4');expect(report().annotations[0].radius).toBe(4);
    await setRadius('4');
    await click('Annuler (Ctrl+Z)');expect(report().annotations[0].radius ?? 0).toBe(0);
    await click('Rétablir (Ctrl+Y)');expect(report().annotations[0].radius).toBe(4);
    const styled=report().annotations[0];
    expect(boundary.rects.filter(props=>props.annId===styled.id).at(-1)!.cornerRadius).toBe(4);
    await click('Rectangle (R)');await draw();expect(report().annotations.at(-1).radius).toBe(4);
    await setRadius('999');expect(report().annotations.at(-1).radius).toBe(20);
    await setRadius('-1');expect(report().annotations.at(-1).radius).toBe(0);
    // Return to the original single-object history scenario below.
    await click('Annuler (Ctrl+Z)');await click('Annuler (Ctrl+Z)');await click('Annuler (Ctrl+Z)');
    await click('Rectangle (R)');
    const firstLayer=host.querySelector<HTMLButtonElement>('.ed-layer')!;
    await act(async()=>firstLayer.click());
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Rayon"]')!.value).toBe('4');
    const setWidth=async(value:string)=>{
      const input=host.querySelector<HTMLInputElement>('input[aria-label="Épaisseur"]');
      expect(input).not.toBeNull();
      await act(async()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
        input!.dispatchEvent(new Event('input',{bubbles:true}));
        input!.dispatchEvent(new Event('change',{bubbles:true}));
      });
    };
    await setWidth('12'); expect(report().annotations[0].thickness).toBe(12);
    await setWidth('12'); // no duplicate history entry for an unchanged value
    await click('Annuler (Ctrl+Z)'); expect(report().annotations[0].thickness).toBe(4);
    await click('Rétablir (Ctrl+Y)'); expect(report().annotations[0].thickness).toBe(12);
    await draw(); expect(report().annotations[1].thickness).toBe(12);
    await setWidth('0'); expect(report().annotations[1].thickness).toBe(1);
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Épaisseur"]')!.value).toBe('1');
    await draw(); expect(report().annotations[2].thickness).toBe(1);
    await setWidth('999'); expect(report().annotations[2].thickness).toBe(32);
    await setWidth('-1'); expect(report().annotations[2].thickness).toBe(1);
    await click('Flèche (A)');
    expect(host.querySelector('aside')?.textContent).toContain('Style de flèche');
    const escape=async()=>act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));});
    await escape();await click('Texte (T)');
    expect(host.querySelector('input[aria-label="Épaisseur"]')).toBeNull();
    expect(host.textContent).toContain('Épaisseur non applicable');
    await draw();const text=report().annotations.at(-1);
    expect(text.type).toBe('text');expect(text.thickness).toBe(4);
    // Picking a layer while another tool is active exposes the layer's actual controls.
    await escape();await click('Rectangle (R)');
    const textLayer=Array.from(host.querySelectorAll<HTMLButtonElement>('.ed-layer')).find(b=>b.textContent?.includes('Texte'))!;
    await act(async()=>textLayer.click());
    expect(host.querySelector('input[aria-label="Épaisseur"]')).toBeNull();
    expect(host.querySelector('input[value="Texte"]')).not.toBeNull();
    await escape();await click('Surligneur (H)');
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{},getImageData:()=>({data:new Uint8ClampedArray(129*129*4)})} as any);
    await draw();expect(report().annotations.at(-1).autoSize).toBe(true);
    await setWidth('9');expect(report().annotations.at(-1)).toMatchObject({thickness:9,autoSize:false});
    await click('Annuler (Ctrl+Z)');expect(report().annotations.at(-1).autoSize).toBe(true);
    await click('Rétablir (Ctrl+Y)');expect(report().annotations.at(-1)).toMatchObject({thickness:9,autoSize:false});
    await draw();expect(report().annotations.at(-1)).toMatchObject({thickness:9,autoSize:false});
    await click('Taille automatique');
    await draw();expect(report().annotations.at(-1).autoSize).toBe(true);
    for(const label of ['Rectangle plein (F)','Texte (T)','Compteur (N)','Flou (B)','Pixeliser (X)','Spotlight (S)','Recadrer (C)']) {
      await click(label);expect(host.querySelector('input[aria-label="Épaisseur"]'),label).toBeNull();
      expect(host.querySelector('input[aria-label="Rayon"]'),label).toBeNull();
    }
    for(const [label,type] of [['Rectangle (R)','rect'],['Ellipse (E)','ellipse'],['Ligne (L)','line'],['Flèche (A)','arrow'],['Crayon (P)','pencil']]) {
      await click(label);await setWidth('8');await draw();
      expect(report().annotations.at(-1)).toMatchObject({type,thickness:8});
    }
    await escape();await click('Rectangle plein (F)');await draw();
    const filled=report().annotations.at(-1);
    expect(filled.type).toBe('rectFill');
    const filledPreview=boundary.rects.filter(props=>props.annId===filled.id).at(-1)!;
    expect(filledPreview.fillEnabled).toBe(true);
    expect(filledPreview.cornerRadius).toBe(0);
    expect(filled.radius).toBeUndefined();
    expect(filledPreview.strokeEnabled,'un rectangle plein ne doit pas ajouter de contour absent de l’export').toBe(false);
    await escape();await click('Rectangle (R)');await draw();
    const outline=report().annotations.at(-1);
    expect(boundary.rects.filter(props=>props.annId===outline.id).at(-1)!.strokeEnabled).not.toBe(false);
  } finally { await act(async()=>root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});