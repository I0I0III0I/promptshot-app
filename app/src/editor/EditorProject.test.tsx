// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
const b=vi.hoisted(()=>({invoke:vi.fn(),close:vi.fn(),onClose:vi.fn(),images:[] as any[]}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:b.close,onCloseRequested:b.onClose})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{if(p.image)b.images.push(p);useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {sample} from './model/testFixtures';
import {serialize,parse,type PshotFile} from './model/pshot';
const png='iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAYAAADDhn8LAAAAZUlEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAoIsBOPMAAbrqgvMAAAAASUVORK5CYII=';
const file=():PshotFile=>({format:'pshot',version:1,image:{w:200,h:100,png},document:{...sample(),annotations:[sample().annotations[0]],sources:[{w:200,h:100,ref:`data:image/png;base64,${png}`,transform:[1,0,0,1,200,0]}],w:400,crop:{x:10,y:10,w:300,h:80}}});
async function setup(project: {json:string;path:string}|null={json:serialize(file()),path:'C:/été capture.pshot'}){
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async()=>{}},naturalWidth:{configurable:true,get:()=>200},naturalHeight:{configurable:true,get:()=>100}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:()=>{}} as any);
 vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:()=>'#FF4B3E'} as any);
 b.invoke.mockReset();b.close.mockReset();b.onClose.mockResolvedValue(()=>{});b.images=[];
 b.invoke.mockImplementation(async c=>c==='project_save'?'C:/été capture.pshot':c==='project_confirm_close'?'cancel':c==='quick_info'?{id:1,w:200,h:100,at:0}:c==='project_original'?png:null);
 await act(async()=>root.render(<Editor id={1} project={project??undefined}/>));
 return {host,click:async(label:string)=>{const el=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);expect(el,label).not.toBeNull();await act(async()=>el!.click());},report:()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)?.[1].data,dispose:async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}};
}
it('reopens without Quick Access, restores source canvases and saves editable original bytes',async()=>{
 const s=await setup();try{
 expect(s.report().annotations).toEqual(file().document.annotations);expect(s.report().sources).toEqual(file().document.sources!.map(({ref,...s})=>s));
 expect(s.report().controls.some((c:any)=>c.label==='Enregistrer le projet sous (Ctrl+Alt+S)')).toBe(true);
 expect(b.invoke.mock.calls.some(([c])=>c==='quick_info')).toBe(false);expect(b.images.some(p=>p.x===200&&p.image.width===200)).toBe(true);
 await s.click('Rotation 90°');await s.click('Enregistrer le projet (Ctrl+S)');
 const saved=parse(b.invoke.mock.calls.find(([c])=>c==='project_save')![1].json);
 expect(saved.image).toEqual(file().image);expect(saved.document.annotations[0].type).toBe('rect');expect(saved.document.sources![0].ref).toBe(file().document.sources![0].ref);expect(saved.document.crop).not.toBeNull();
 await s.click('Ouvrir un projet (Ctrl+O)');expect(b.invoke.mock.calls.some(([c])=>c==='project_open')).toBe(true);
 await s.click('Rotation 90°');await s.click('Fermer');expect(b.close).not.toHaveBeenCalled();
 }finally{await s.dispose();}
});
it('shows cancellation/write failures without marking edits saved',async()=>{
 const s=await setup();try{
 await s.click('Rotation 90°');b.invoke.mockImplementation(async c=>{if(c==='project_save')throw new Error('disque plein');return null;});
 await s.click('Enregistrer le projet (Ctrl+S)');expect(s.host.querySelector('[role="alert"]')?.textContent).toContain('disque plein');
 b.invoke.mockImplementation(async()=>null);await s.click('Enregistrer le projet (Ctrl+S)');expect(s.host.querySelector('[role="status"]')?.textContent).toContain('annulé');
 }finally{await s.dispose();}
});
it('capture save uses native original PNG bytes and keyboard Save As avoids global capture shortcut',async()=>{
 const s=await setup(null);try{
 await s.click('Rotation 90°');
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,altKey:true,bubbles:true})));
 expect(b.invoke.mock.calls.some(([c])=>c==='project_original')).toBe(true);
 const args=b.invoke.mock.calls.find(([c])=>c==='project_save')![1];expect(args.saveAs).toBe(true);
 const saved=parse(args.json);expect(saved.image.png).toBe(png);expect(saved.document.image.ref).toBe('capture:1');expect(saved.document.w).toBe(100);
 }finally{await s.dispose();}
});
it('save cancellation during native close keeps the window and modifications',async()=>{
 const s=await setup();try{
 await s.click('Rotation 90°');b.invoke.mockImplementation(async c=>c==='project_confirm_close'?'save':null);
 const preventDefault=vi.fn();await act(async()=>b.onClose.mock.calls.at(-1)![0]({preventDefault}));
 expect(preventDefault).toHaveBeenCalled();expect(b.close).not.toHaveBeenCalled();expect(s.host.textContent).toContain('modifié');
 }finally{await s.dispose();}
});
it('edits made while saving remain dirty after the older snapshot is saved',async()=>{
 const s=await setup();try{
 await s.click('Rotation 90°');let finish!:(v:string)=>void;
 b.invoke.mockImplementation(c=>c==='project_save'?new Promise<string>(r=>{finish=r;}):Promise.resolve(null));
 await s.click('Enregistrer le projet (Ctrl+S)');await s.click('Rotation 90°');
 await act(async()=>finish('C:/été capture.pshot'));expect(s.host.textContent).toContain('modifié');
 const saved=parse(b.invoke.mock.calls.find(([c])=>c==='project_save')![1].json);expect(saved.document.w).toBe(100);expect(s.report().w).toBe(400);
 }finally{await s.dispose();}
});
it('refuses future versions visibly and cannot save the rejected document',async()=>{
 const s=await setup({json:serialize(file()).replace('"version":1','"version":2'),path:'future.pshot'});try{
 expect(s.host.querySelector('[role="alert"]')?.textContent).toMatch(/version.*2.*future/i);
 expect(s.host.querySelector<HTMLButtonElement>('button[aria-label="Enregistrer le projet (Ctrl+S)"]')?.disabled).toBe(true);
 }finally{await s.dispose();}
});
