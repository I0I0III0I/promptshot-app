// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
const b=vi.hoisted(()=>({invoke:vi.fn(),raster:vi.fn(),close:vi.fn(),drop:vi.fn()}));
vi.mock('./imageDrop',()=>({readDroppedImages:b.drop}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:b.close,onCloseRequested:async()=>()=>{}})}));
vi.mock('./exportRaster',()=>({exportRaster:b.raster,rgbaBase64:()=> 'AQID/w=='}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
import {exportCall} from '../ipcTestKit';
async function setup(){
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async()=>{}},naturalWidth:{configurable:true,get:()=>200},naturalHeight:{configurable:true,get:()=>100}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FFFFFF'} as any);
 Object.defineProperty(document,'fonts',{configurable:true,value:{ready:Promise.resolve(),load:vi.fn(async()=>[])}});
 b.invoke.mockReset();b.raster.mockReset();b.close.mockReset();
 b.raster.mockReturnValue({w:1,h:1,rgba:new Uint8ClampedArray([1,2,3,255])});
 b.invoke.mockImplementation(async c=>c==='get_settings'?defaults():c==='quick_info'?{id:1,w:200,h:100,at:0}:c==='editor_export'?{status:'copied'}:null);
 await act(async()=>root.render(<Editor id={1}/>));
 expect(document.fonts.load).toHaveBeenCalledWith('16px "Geist Variable"');
 expect(document.fonts.load).toHaveBeenCalledWith('16px "Geist Mono Variable"');
 return {host,button:(label:string)=>Array.from(host.querySelectorAll('button')).find(x=>x.getAttribute('aria-label')===label||x.textContent===label)!,click:async(label:string)=>{const el=Array.from(host.querySelectorAll('button')).find(x=>x.getAttribute('aria-label')===label||x.textContent===label);expect(el,label).toBeDefined();await act(async()=>el!.click());},menu:async(item:string)=>{const p=host.querySelector<HTMLButtonElement>('button[aria-label="Projet"]');expect(p,'Projet').not.toBeNull();await act(async()=>p!.click());const el=Array.from(host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')).find(x=>x.textContent?.includes(item));expect(el,item).toBeDefined();await act(async()=>el!.click());},dispose:async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}};
}
it('copies and saves only final pixels through one output command, with undo applied',async()=>{
 const s=await setup();try{
 await s.click('Rotation 90°');await s.click('Copier');
 expect(b.raster.mock.calls[0][0].w).toBe(100);
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true})));
 b.invoke.mockImplementation(async()=>({status:'saved',path:'SYNTH.png'}));await s.click('Exporter');
 expect(b.raster.mock.calls[1][0].w).toBe(200);
 const outputs=b.invoke.mock.calls.filter(([c])=>c==='editor_export');
 // Axe 7 : corps binaire (pixels bruts), métadonnées en en-têtes ; plus de base64 dans du JSON.
 expect(outputs.map(c=>({...exportCall(c),rgba:Array.from(exportCall(c).rgba)}))).toEqual([{action:'copy',w:1,h:1,rgba:[1,2,3,255]},{action:'save',w:1,h:1,rgba:[1,2,3,255]}]);
 expect(b.invoke.mock.calls.some(([c])=>['quick_copy','quick_save','quick_drag','project_original'].includes(c))).toBe(false);
 expect(s.host.textContent).toContain('SYNTH.png');
 const report=b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)?.[1].data;
 expect(report.controls.some((c:any)=>c.label==='Glisser')).toBe(true);
 expect(report.outputStatus).toContain('SYNTH.png');
 }finally{await s.dispose();}
});
it('takes a coherent action snapshot before font loading and rejects concurrent output',async()=>{
 const s=await setup();try{
 let ready!:()=>void;Object.defineProperty(document,'fonts',{value:{ready:new Promise<void>(r=>{ready=r;})}});
 await s.click('Copier');await s.click('Rotation 90°');await s.click('Exporter');
 expect(b.raster).not.toHaveBeenCalled();expect(s.host.querySelector('[role="alert"]')?.textContent).toMatch(/cours/);
 await act(async()=>ready());expect(b.raster.mock.calls[0][0].w).toBe(200);
 expect(b.invoke.mock.calls.filter(([c])=>c==='editor_export')).toHaveLength(1);
 }finally{await s.dispose();}
});
it('reports render/native errors and cancellations with no original fallback',async()=>{
 const s=await setup();try{
 // friendlyError : une erreur technique de rendu est remplacée par un message générique lisible…
 b.raster.mockImplementation(()=>{throw new TypeError('Cannot read properties of undefined (reading \'width\')');});await s.click('Copier');
 expect(s.host.querySelector('[role="alert"]')?.textContent).toBe('L’image n’a pas pu être préparée. Réessayez.');expect(s.host.textContent).not.toContain('undefined');
 expect(b.invoke.mock.calls.some(([c])=>c==='editor_export')).toBe(false);
 // … tandis qu'un message français lisible (rendu ou natif) est conservé.
 b.raster.mockImplementation(()=>{throw new Error('Image source introuvable');});await s.click('Copier');expect(s.host.querySelector('[role="alert"]')?.textContent).toContain('Image source introuvable');
 expect(b.invoke.mock.calls.some(([c])=>c==='editor_export')).toBe(false);
 b.raster.mockReset();b.raster.mockReturnValue({w:1,h:1,rgba:new Uint8ClampedArray(4)});b.invoke.mockRejectedValue(new Error('Écriture impossible : disque plein'));await s.click('Exporter');expect(s.host.querySelector('[role="alert"]')?.textContent).toContain('Écriture impossible : disque plein');
 b.invoke.mockResolvedValue({status:'cancelled'});await s.click('Exporter');expect(s.host.querySelector('[role="status"]')?.textContent).toMatch(/annul/);
 }finally{await s.dispose();}
});
it('waits for imports instead of exporting an incomplete source batch',async()=>{
 const s=await setup();try{
 let finish!:(v:any[])=>void;b.drop.mockReturnValue(new Promise<any[]>(r=>{finish=r;}));
 const event=new Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{files:[new File(['SYNTH'],'SYNTH.png',{type:'image/png'})]}});
 await act(async()=>s.host.querySelector('main')!.dispatchEvent(event));
 await s.click('Copier');expect(b.raster).not.toHaveBeenCalled();expect(s.host.querySelector('[role="alert"]')?.textContent).toMatch(/cours/);
 await act(async()=>finish([]));
 }finally{await s.dispose();}
});
it('does not close or save an editable project while final output is preparing',async()=>{
 const s=await setup();try{
 let ready!:()=>void;Object.defineProperty(document,'fonts',{value:{ready:new Promise<void>(r=>{ready=r;})}});
 await s.click('Copier');await s.click('Fermer');await s.menu('Enregistrer le projet');
 expect(b.close).not.toHaveBeenCalled();expect(b.invoke.mock.calls.some(([c])=>c==='project_original'||c==='project_save')).toBe(false);
 await act(async()=>ready());
 expect(b.invoke.mock.calls.filter(([c])=>c==='editor_export')).toHaveLength(1);
 }finally{await s.dispose();}
});
it('Glisser starts on a pressed left mouse gesture, never a click or keyboard activation',async()=>{
 const s=await setup();try{
 await s.click('Glisser');expect(b.raster).not.toHaveBeenCalled();
 await act(async()=>s.button('Glisser').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0,buttons:1})));
 expect(exportCall(b.invoke.mock.calls.find(([c])=>c==='editor_export')!).action).toBe('drag');
 }finally{await s.dispose();}
});
