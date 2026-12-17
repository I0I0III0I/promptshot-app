// @vitest-environment jsdom
import {act} from 'react';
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
  return { Stage: (props: any) => { boundary.stage = props; return <>{props.children}</>; }, Layer:Node,Group:Node,Line:Node,Circle:Node,Text:Node,Image:Node,Rect,Shape:Rect,Transformer:Node };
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
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{},measureText:(t:string)=>({width:t.length*10})} as any);
  vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:(key:string)=>key==='--ps-red'?'#FF4B3E':key==='--ps-blue'?'#3D7BFF':'#000000'} as CSSStyleDeclaration);
  boundary.invoke.mockImplementation(async command => command==='quick_info' ? {id:1,w:400,h:300,at:0,bytes:0} : command==='get_settings' ? defaults() : null);
  const report=() => boundary.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data;
  const click=async(label:string)=> { const button=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`); expect(button,label).not.toBeNull(); await act(async()=>button!.click()); };
  const draw=async()=>{
    const event={evt:{button:0,shiftKey:false},target:{getAttr:()=>undefined,getParent:()=>null,getStage:()=>({getPointerPosition:()=>boundary.point})}};
    await act(async()=>{boundary.point={x:100,y:100};boundary.stage.onMouseDown(event);});
    await act(async()=>{boundary.point={x:200,y:200};boundary.stage.onMouseUp(event);});
  };
  // Curseur DS de l'inspecteur : aperçu continu, entrée d'historique au relâchement (pointerup).
  const slider=(label:string)=>host.querySelector<HTMLInputElement>(`aside input[type="range"][aria-label="${label}"]`);
  const setSlider=async(label:string,value:string)=>{
    const input=slider(label);expect(input,`curseur ${label}`).not.toBeNull();
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input!.dispatchEvent(new Event('input',{bubbles:true}));input!.dispatchEvent(new Event('change',{bubbles:true}));});
    await act(async()=>{input!.dispatchEvent(new Event('pointerup',{bubbles:true}));});
  };
  const typeText=async(value:string)=>{
    const field=host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Texte de l’annotation"]');expect(field).not.toBeNull();
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(field,value);field!.dispatchEvent(new Event('input',{bubbles:true}));});
    await act(async()=>field!.blur());
  };
  try {
    await act(async()=>root.render(<Editor id={1}/>));
    await draw(); expect(report().annotations[0].thickness).toBe(4);
    const setRadius=async(value:string)=>setSlider('Coins',value);
    await setRadius('4');expect(report().annotations[0].radius).toBe(4);
    const undoDepth=report().canUndo;
    await setRadius('4');expect(report().canUndo).toBe(undoDepth);
    await click('Annuler');expect(report().annotations[0].radius ?? 0).toBe(0);
    await click('Rétablir');expect(report().annotations[0].radius).toBe(4);
    const styled=report().annotations[0];
    // The preview shape paints through the shared drawAnnotation: its path is a 4 px roundRect.
    const painted:any[][]=[];const native=new Proxy({} as any,{get:(o,k)=>k==='getTransform'?()=>({a:1,b:0,c:0,d:1}):o[k]??((...args:any[])=>{painted.push([k,...args]);}),set:(o,k,v)=>{o[k]=v;return true;}});
    boundary.rects.filter(props=>props.annId===styled.id).at(-1)!.sceneFunc({_context:native});
    expect(painted.find(c=>c[0]==='roundRect')?.[5]).toBe(4);
    await click('Rectangle');await draw();expect(report().annotations.at(-1).radius).toBe(4);
    await setRadius('999');expect(report().annotations.at(-1).radius).toBe(20);
    await setRadius('-1');expect(report().annotations.at(-1).radius).toBe(0);
    // Return to the original single-object history scenario below.
    await click('Annuler');await click('Annuler');await click('Annuler');
    expect(report().annotations).toHaveLength(1);expect(report().annotations[0].radius).toBe(4);
    await click('Rectangle');
    const firstLayer=host.querySelector<HTMLElement>('.ed-layer')!;
    await act(async()=>firstLayer.click());
    expect(slider('Coins')!.value).toBe('4');
    const setWidth=async(value:string)=>setSlider('Épaisseur',value);
    await setWidth('12'); expect(report().annotations[0].thickness).toBe(12);
    await setWidth('12'); // no duplicate history entry for an unchanged value
    await click('Annuler'); expect(report().annotations[0].thickness).toBe(4);
    expect(report().canUndo).toBe(true);
    await click('Rétablir'); expect(report().annotations[0].thickness).toBe(12);
    await draw(); expect(report().annotations[1].thickness).toBe(12);
    await setWidth('0'); expect(report().annotations[1].thickness).toBe(1);
    expect(slider('Épaisseur')!.value).toBe('1');
    await draw(); expect(report().annotations[2].thickness).toBe(1);
    await setWidth('999'); expect(report().annotations[2].thickness).toBe(32);
    await setWidth('-1'); expect(report().annotations[2].thickness).toBe(1);
    await click('Flèche');
    expect(host.querySelector('aside [role="radiogroup"][aria-label="Pointes"]')).not.toBeNull();
    const escape=async()=>act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));});
    await escape();await click('Texte');
    expect(slider('Épaisseur')).toBeNull();
    expect(host.textContent).not.toContain('Épaisseur non applicable');
    await draw();await typeText('Bonjour');const text=report().annotations.at(-1);
    expect(text.type).toBe('text');expect(text.thickness).toBe(4);expect(text.text).toBe('Bonjour');
    // Picking a layer while another tool is active exposes the layer's actual controls.
    await escape();await click('Rectangle');
    const textLayer=Array.from(host.querySelectorAll<HTMLElement>('.ed-layer')).find(b=>b.textContent?.includes('Texte'))!;
    await act(async()=>textLayer.click());
    expect(slider('Épaisseur')).toBeNull();
    expect(host.querySelector('[role="radiogroup"][aria-label="Style de texte"]')).not.toBeNull();
    await escape();await click('Surligneur');
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{},measureText:(t:string)=>({width:t.length*10}),getImageData:()=>({data:new Uint8ClampedArray(129*129*4)})} as any);
    await draw();expect(report().annotations.at(-1).autoSize).toBe(true);
    await setWidth('9');expect(report().annotations.at(-1)).toMatchObject({thickness:9,autoSize:false});
    await click('Annuler');expect(report().annotations.at(-1).autoSize).toBe(true);
    await click('Rétablir');expect(report().annotations.at(-1)).toMatchObject({thickness:9,autoSize:false});
    await draw();expect(report().annotations.at(-1)).toMatchObject({thickness:9,autoSize:false});
    await click('Taille automatique');
    await draw();expect(report().annotations.at(-1).autoSize).toBe(true);
    for(const label of ['Rectangle plein','Texte','Compteur','Flou','Pixeliser','Projecteur','Recadrer']) {
      await click(label);expect(slider('Épaisseur'),label).toBeNull();
      if(label==='Rectangle plein')expect(slider('Coins')).not.toBeNull();else expect(slider('Coins'),label).toBeNull();
    }
    for(const [label,type] of [['Rectangle','rect'],['Ellipse','ellipse'],['Ligne','line'],['Flèche','arrow'],['Crayon','pencil']]) {
      await click(label);await setWidth('8');await draw();
      expect(report().annotations.at(-1)).toMatchObject({type,thickness:8});
    }
    await escape();await click('Rectangle plein');await setRadius('0');await draw();
    const filled=report().annotations.at(-1);
    expect(filled.type).toBe('rectFill');
    const filledPreview=boundary.rects.filter(props=>props.annId===filled.id).at(-1)!;
    expect(filledPreview.fillEnabled).toBe(true);
    const squarePaint:any[][]=[];const squareCtx=new Proxy({} as any,{get:(o,k)=>k==='getTransform'?()=>({a:1,b:0,c:0,d:1}):o[k]??((...args:any[])=>{squarePaint.push([k,...args]);}),set:(o,k,v)=>{o[k]=v;return true;}});
    filledPreview.sceneFunc({_context:squareCtx});
    expect(squarePaint.some(c=>c[0]==='roundRect')).toBe(false);expect(squarePaint.some(c=>c[0]==='rect')).toBe(true);
    // Les valeurs de l'inspecteur sont désormais écrites explicitement sur le tracé (défaut 0).
    expect(filled.radius ?? 0).toBe(0);
    expect(filledPreview.strokeEnabled,'un rectangle plein ne doit pas ajouter de contour absent de l’export').toBe(false);
    await escape();await click('Rectangle');await draw();
    const outline=report().annotations.at(-1);
    expect(boundary.rects.filter(props=>props.annId===outline.id).at(-1)!.strokeEnabled).not.toBe(false);
  } finally { await act(async()=>root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
