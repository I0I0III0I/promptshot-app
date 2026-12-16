// @vitest-environment jsdom
import {act} from 'react';
import {numberInput,setNumber} from './numberField.testSupport';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';

const b=vi.hoisted(()=>({invoke:vi.fn(),close:vi.fn(),onClose:vi.fn(),images:[] as any[]}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:b.close,onCloseRequested:b.onClose})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{if(p.image)b.images.push(p);useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {defaults} from '../settings/model';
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
 b.invoke.mockImplementation(async c=>c==='get_settings'?defaults():c==='project_save'?'C:/été capture.pshot':c==='project_confirm_close'?'cancel':c==='quick_info'?{id:1,w:200,h:100,at:0}:c==='project_original'?png:null);
 await act(async()=>root.render(<Editor id={1} project={project??undefined}/>));
 return {host,click:async(label:string)=>{const el=host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);expect(el,label).not.toBeNull();await act(async()=>el!.click());},report:()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)?.[1].data,dispose:async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}};
}
it('présente le document et les propriétés avant l’image, même avec un nom long',async()=>{
 const name='SYNTH '+ 'nom très long '.repeat(30)+'.pshot';
 const s=await setup({json:serialize(file()),path:`C:\\SYNTH\\${name}`});try{
 const title=s.host.querySelector('.ps-titlebar__title');
 const fixture=(globalThis as any).process?.env.EDITOR_LAYOUT_FIXTURE;
 if(fixture){
   const {readFileSync,writeFileSync}=await vi.importActual<{readFileSync:(path:string,encoding:'utf8')=>string;writeFileSync:(path:string,content:string)=>void}>('node:fs');
   const css=['src/ds/styles/promptshot.css','src/fonts.css','src/editor/editor.css'].map(path=>readFileSync(path,'utf8')).join('\n');
   // Only this offline fixture interprets #light; the injected checker observes the applied DS scope.
   writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><style>${css}</style><body class="ps">${s.host.innerHTML}<script>document.body.classList.toggle('ps-light', location.hash === '#light');</script><script>${readFileSync('tests/editor-layout-check.js','utf8')}</script></body>`);
 }
 expect(title?.textContent).toBe(name);expect(title?.getAttribute('title')).toBe(name);
 expect(s.host.querySelector('header')?.textContent).toContain('Enregistré');
 const sections=Array.from(s.host.querySelectorAll('aside .ps-section'));
 expect(sections[0].textContent).toContain('Rectangle');
 expect(sections.map(e=>e.querySelector('.t-cap')?.textContent).filter(Boolean)).toEqual(['Style','Couleur','Image','Calques · 3']);
 expect(s.host.querySelector('.ed-tip')).toBeNull();
 const toolbar=s.host.querySelector<HTMLElement>('.ed-toolbar [role="scrollbar"]')!;
 expect(toolbar.getAttribute('aria-orientation')).toBe('horizontal');
 expect(s.host.querySelector(`[id="${toolbar.getAttribute('aria-controls')}"]`)?.classList.contains('ps-lscroll__vp')).toBe(true);
 await s.click('Rotation 90°');expect(s.host.querySelector('header')?.textContent).toContain('modifié');
 await s.click('Enregistrer le projet (Ctrl+S)');
 expect(s.host.querySelector('.ps-titlebar__title')?.textContent).toBe('été capture.pshot');
 expect(s.host.querySelector('header')?.textContent).toContain('Enregistré');
 }finally{await s.dispose();}
});
it.each([96])('préserve une épaisseur chargée de %s sans défaut logique ni modification implicite',async thickness=>{
 const original=file();const data={...original,document:{...original.document,annotations:original.document.annotations.map(a=>({...a,thickness}))}};
 const s=await setup({json:serialize(data),path:'SYNTH.pshot'});try{
 await act(async()=>s.host.querySelector<HTMLButtonElement>('.ed-layer')!.click());
 expect(numberInput(s.host,'Épaisseur')?.value).toBe(String(thickness));
 expect(s.report().annotations[0].thickness).toBe(thickness);expect(s.report().canUndo).toBe(false);
 await s.click('Enregistrer le projet (Ctrl+S)');
 expect(parse(b.invoke.mock.calls.find(([c])=>c==='project_save')![1].json).document.annotations[0].thickness).toBe(thickness);
 }finally{await s.dispose();}
});
it('reopens world crop, reorders original via DS keyboard, cancels save without loss, saves and reopens exact workspace',async()=>{
 const f=file();const document={...f.document,crop:{x:-50,y:-30,w:500,h:160},workspace:{version:1 as const,imageOrder:[1,0]},image:{...f.document.image,name:'Original monde',transform:[1,0,0,1,-20,-10] as const}};
 const s=await setup({json:serialize({...f,document}),path:'SYNTH.pshot'});let saved='';try{
 expect(s.report().crop).toEqual(document.crop);expect(s.report().workspace.imageOrder).toEqual([1,0]);
 await act(async()=>s.host.querySelector('[data-image-index="0"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',altKey:true,bubbles:true})));
 expect(s.report().workspace.imageOrder).toEqual([0,1]);
 b.invoke.mockImplementation(async()=>null);await s.click('Enregistrer le projet (Ctrl+S)');expect(s.host.textContent).toContain('modifié');expect(s.report().crop).toEqual(document.crop);
 await s.click('Annuler (Ctrl+Z)');expect(s.report().workspace.imageOrder).toEqual([1,0]);
 b.invoke.mockImplementation(async c=>c==='project_save'?'SYNTH.pshot':null);await s.click('Enregistrer le projet (Ctrl+S)');
 saved=b.invoke.mock.calls.filter(([c])=>c==='project_save').at(-1)![1].json;expect(parse(saved).document).toEqual(document);
 }finally{await s.dispose();}
 const reopened=await setup({json:saved,path:'SYNTH.pshot'});try{expect(reopened.report().crop).toEqual(document.crop);expect(reopened.report().workspace.imageOrder).toEqual([1,0]);expect(reopened.report().image).toEqual(document.image);}finally{await reopened.dispose();}
});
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
 await s.click('Enregistrer le projet (Ctrl+S)');expect(s.host.querySelector('footer [role="alert"]')?.textContent).toContain('disque plein');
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
 await act(async()=>Array.from(s.host.querySelectorAll<HTMLButtonElement>('dialog button')).find(b=>b.textContent==='Enregistrer')!.click());
 expect(b.invoke.mock.calls.some(([c])=>c==='project_save')).toBe(true);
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
it.each(['unexpected','cancel',''])('never closes for non-explicit discard/save confirmation: %s',async choice=>{
 const s=await setup();try{
 await s.click('Rotation 90°');b.invoke.mockImplementation(async c=>c==='project_confirm_close'?choice:null);
 await s.click('Fermer');expect(b.close).not.toHaveBeenCalled();expect(s.host.textContent).toContain('modifié');
 }finally{await s.dispose();}
});
it.each(['cancelled','failed'])('save %s during close preserves the document',async outcome=>{
 const s=await setup();try{
 await s.click('Rotation 90°');b.invoke.mockImplementation(async c=>{if(c==='project_save'&&outcome==='failed')throw new Error('disque plein');return null;});
 await s.click('Fermer');await act(async()=>Array.from(s.host.querySelectorAll<HTMLButtonElement>('dialog button')).find(b=>b.textContent==='Enregistrer')!.click());expect(b.close).not.toHaveBeenCalled();expect(s.host.textContent).toContain('modifié');
 expect(b.invoke.mock.calls.some(([c])=>c==='project_save')).toBe(true);
 }finally{await s.dispose();}
});
it('offers the three DS choices, traps focus and Escape preserves dirty work',async()=>{
 const s=await setup();try{
 await s.click('Rotation 90°');await s.click('Fermer');
 const dialog=s.host.querySelector('[role="dialog"]');expect(dialog).not.toBeNull();
 expect(Array.from(dialog!.querySelectorAll('button')).map(b=>b.textContent)).toEqual(['Enregistrer','Ne pas enregistrer','Annuler']);
 expect(document.activeElement?.textContent).toBe('Annuler');
 await act(async()=>dialog!.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true})));expect(document.activeElement?.textContent).toBe('Enregistrer');
 expect(b.invoke.mock.calls.some(([c])=>c==='project_confirm_close')).toBe(false);
 await act(async()=>dialog!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(s.host.querySelector('[role="dialog"]')).toBeNull();expect(b.close).not.toHaveBeenCalled();expect(s.host.textContent).toContain('modifié');
 }finally{await s.dispose();}
});
it('explicit discard closes without saving the dirty project',async()=>{
 const s=await setup();try{
 await s.click('Rotation 90°');b.invoke.mockImplementation(async c=>c==='project_confirm_close'?'discard':null);
 await s.click('Fermer');await act(async()=>Array.from(s.host.querySelectorAll<HTMLButtonElement>('dialog button')).find(b=>b.textContent==='Ne pas enregistrer')!.click());expect(b.close).toHaveBeenCalledTimes(1);expect(b.invoke.mock.calls.some(([c])=>c==='project_save')).toBe(false);
 }finally{await s.dispose();}
});
it('refuses future versions visibly and cannot save the rejected document',async()=>{
 const s=await setup({json:serialize(file()).replace('"version":1','"version":2'),path:'future.pshot'});try{
 expect(s.host.querySelector('[role="alert"]')?.textContent).toMatch(/version.*2.*future/i);
 expect(s.host.querySelector<HTMLButtonElement>('button[aria-label="Enregistrer le projet (Ctrl+S)"]')?.disabled).toBe(true);
 }finally{await s.dispose();}
});
