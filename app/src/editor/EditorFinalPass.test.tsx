// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {numberInput,setNumber} from './numberField.testSupport';
import {defaults} from '../settings/model';
import {sample} from './model/testFixtures';
import {parse,serialize,type PshotFile} from './model/pshot';
import {imageDimensions} from './imageLayers';
const b=vi.hoisted(()=>({invoke:vi.fn(),circles:[] as any[],shapes:[] as any[],images:[] as any[]}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return {Stage:Node,Layer:Node,Group:Node,Line:Node,Text:Node,Rect:(p:any)=>{if(String(p.name).includes('-handle-'))b.circles.push(p);return <Node {...p}/>;},Transformer:Node,Image:forwardRef<any,any>((p,r)=>{b.images.push(p);return <Node {...p} ref={r}/>;}),Circle:(p:any)=>{b.circles.push(p);return null;},Shape:(p:any)=>{b.shapes.push(p);return null;}};});
import {Editor} from './Editor';
const png='iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAYAAADDhn8LAAAAZUlEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAoIsBOPMAAbrqgvMAAAAASUVORK5CYII=';
const file=():PshotFile=>({format:'pshot',version:1,image:{w:200,h:100,png},document:{...sample(),annotations:sample().annotations.filter(a=>!['blur','pixelate','spotlight'].includes(a.type)),sources:[{w:200,h:100,ref:`data:image/png;base64,${png}`,name:'Image SYNTH B',transform:[1,0,0,1,220,0]}],w:420}});
async function setup(json=serialize(file())){
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async()=>{}},naturalWidth:{configurable:true,get:()=>200},naturalHeight:{configurable:true,get:()=>100}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FF4B3E'} as any);
 b.invoke.mockReset();b.circles=[];b.shapes=[];b.images=[];
 b.invoke.mockImplementation(async c=>c==='get_settings'?defaults():c==='project_save'?'SYNTH.pshot':null);
 await act(async()=>root.render(<Editor id={0} project={{json,path:'SYNTH.pshot'}}/>));
 const click=async(selector:string)=>{const el=host.querySelector<HTMLButtonElement>(selector);expect(el,selector).not.toBeNull();await act(async()=>el!.click());};
 return {host,click,action:(label:string)=>click(`button[aria-label="${label}"]`),report:()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)![1].data,save:async()=>{await click('[aria-label="Enregistrer le projet (Ctrl+S)"]');return b.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json as string;},dispose:async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}};
}
it('targets the selected image in document px, keeps ratio explicit, preserves zoom, peers and raster, undoes and reopens',async()=>{
 const s=await setup();let saved='';try{
 await s.click('[data-image-index="1"]');expect(s.host.querySelector('[data-image-index="1"]')!.classList.contains('ed-layer')).toBe(true);
 expect(s.host.textContent).toContain('Sélection : Image SYNTH B');expect(numberInput(s.host,'Largeur image')!.value).toBe('200');
 const before=s.report(),original=file();await s.action('Zoomer (Ctrl++)');const zoom=s.report().zoom;
 await setNumber(numberInput(s.host,'Largeur image')!,'100');expect(numberInput(s.host,'Hauteur image')!.value).toBe('50');
 expect(s.report().sources).toEqual(before.sources);await s.action('Redimensionner');
 const after=s.report();expect(after.sources[0].transform).toEqual([0.5,0,0,0.5,220,0]);expect(after.zoom).toBe(zoom);expect(after.w).toBe(420);expect(after.annotations).toEqual(before.annotations);expect(after.image).toEqual(before.image);
 expect(b.images.filter(p=>p.annId==='image:1').at(-1)).toMatchObject({scaleX:0.5,scaleY:0.5,x:220});
 await s.action('Annuler (Ctrl+Z)');expect(s.report().sources).toEqual(before.sources);expect(numberInput(s.host,'Largeur image')!.value).toBe('200');
 await s.action('Rétablir (Ctrl+Y)');expect(s.report().sources).toEqual(after.sources);
 await act(async()=>Array.from(s.host.querySelectorAll<HTMLButtonElement>('[aria-label="Ratio des dimensions"] button')).find(x=>x.textContent==='Libre')!.click());
 await setNumber(numberInput(s.host,'Hauteur image')!,'75');expect(numberInput(s.host,'Largeur image')!.value).toBe('100');await s.action('Redimensionner');
 saved=await s.save();const d=parse(saved).document;expect(imageDimensions(d,1)).toEqual({w:100,h:75});expect(d.sources![0].ref).toBe(original.document.sources![0].ref);expect(d.image).toEqual(original.document.image);
 await s.click('[data-image-index="0"]');expect(numberInput(s.host,'Largeur image')!.value).toBe('200');expect(numberInput(s.host,'Hauteur image')!.value).toBe('100');
 }finally{await s.dispose();}
 const r=await setup(saved);try{await r.click('[data-image-index="1"]');expect(numberInput(r.host,'Largeur image')!.value).toBe('100');expect(numberInput(r.host,'Hauteur image')!.value).toBe('75');}finally{await r.dispose();}
});
it('edits all line handles with preview then one undo, draws no head, saves and reopens the control',async()=>{
 const s=await setup();let saved='',edited:any;try{
 await s.click('[data-layer-id="line"]');const original=s.report().annotations.find((a:any)=>a.id==='line');
 for(const name of ['start','end','middle']){
  const handle=()=>b.circles.filter(p=>p.name===`line-handle-${name}`).at(-1);expect(handle()).toBeDefined();
  const event={cancelBubble:false,target:{position:()=>({x:90,y:30})}};
  await act(async()=>handle().onDragStart(event));await act(async()=>handle().onDragMove(event));expect(s.report().annotations.find((a:any)=>a.id==='line')).toEqual(original);
  await act(async()=>handle().onDragEnd(event));edited=s.report().annotations.find((a:any)=>a.id==='line');expect(edited).not.toEqual(original);
  await s.action('Annuler (Ctrl+Z)');expect(s.report().annotations.find((a:any)=>a.id==='line')).toEqual(original);await s.action('Rétablir (Ctrl+Y)');expect(s.report().annotations.find((a:any)=>a.id==='line')).toEqual(edited);
  if(name!=='middle')await s.action('Annuler (Ctrl+Z)');
 }
 expect(edited.control).toBeDefined();const trace={beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),strokeShape:vi.fn(),closePath:vi.fn(),fillShape:vi.fn()};b.shapes.filter(p=>p.annId==='line').at(-1).hitFunc(trace,{});expect(trace.lineTo).toHaveBeenCalledTimes(32);expect(trace.closePath).not.toHaveBeenCalled();expect(trace.fillShape).not.toHaveBeenCalled();
 saved=await s.save();expect(parse(saved).document.annotations.find(a=>a.id==='line')).toEqual(edited);
 }finally{await s.dispose();}
 const r=await setup(saved);try{expect(r.report().annotations.find((a:any)=>a.id==='line')).toEqual(edited);}finally{await r.dispose();}
});
it('applies custom DS hex colour to every colourable type, rejects invalid input, and preserves undo and codec',async()=>{
 const s=await setup();try{
 for(const a of file().document.annotations.filter(a=>!['spotlight','blur','pixelate'].includes(a.type))){
  await s.click(`[data-layer-id="${a.id}"]`);const input=numberInput(s.host,'Couleur personnalisée')!;expect(input.closest('.ps-input')).not.toBeNull();
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'#12ab89');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
  expect(s.report().annotations.find((x:any)=>x.id===a.id).color).toBe('#12AB89');await s.action('Annuler (Ctrl+Z)');expect(s.report().annotations.find((x:any)=>x.id===a.id).color).toBe(a.color);await s.action('Rétablir (Ctrl+Y)');
 }
 const input=numberInput(s.host,'Couleur personnalisée')!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'nothex');input.dispatchEvent(new Event('input',{bubbles:true}));});await act(async()=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));expect(input.getAttribute('aria-invalid')).toBe('true');expect(s.host.textContent).toContain('Format attendu');
 const saved=parse(await s.save());for(const a of saved.document.annotations.filter(a=>!['spotlight','blur','pixelate'].includes(a.type)))expect(a.color).toBe('#12AB89');
 expect(s.host.querySelectorAll('.ps-swatch').length).toBeGreaterThanOrEqual(10);
 }finally{await s.dispose();}
});
