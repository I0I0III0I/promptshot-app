// @vitest-environment jsdom
// Mounted Editor commands with real decode/raster; ONLY the Tauri IO boundary and
// Konva preview are replaced. No desktop, native process, CDP connection or capture.
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {createCanvas,loadImage,type Canvas} from '@napi-rs/canvas';
import {numberInput,setNumber} from './numberField.testSupport';
const b=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({close:vi.fn(),onCloseRequested:async()=>()=>{}})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {Editor} from './Editor';
import {parse} from './model/pshot';
import {defaults} from '../settings/model';
import {exportCall} from '../ipcTestKit';

it('SYNTH mounted import -> PNG -> save/reopen -> margin undo/redo, with decoded receipts',async()=>{
 // Like EditorProject.test, keep Node test IO outside the browser TS type set.
 const {appendFileSync,readFileSync,writeFileSync,mkdtempSync,rmSync}=await vi.importActual<{
  appendFileSync:(p:string,s:string)=>void;readFileSync:(p:string,e:'utf8')=>string;
  writeFileSync:(p:string,s:string|Uint8Array,o:{flag:string})=>void;
  mkdtempSync:(p:string)=>string;rmSync:(p:string,o:{recursive:boolean;force:boolean})=>void;
 }>('node:fs');

 const {join,resolve}=await vi.importActual<{join:(...s:string[])=>string;resolve:(...s:string[])=>string}>('node:path');
 const env=(globalThis as any).process.env;
 const bytes=(base64:string)=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
 const ownedTemp=!env.PROMPTSHOT_OFFLINE_OUTPUT;
 // Dossier temporaire du système (TMPDIR, TEMP ou tmpdir) : le test tourne dans la suite normale.
 const {tmpdir}=await vi.importActual<{tmpdir:()=>string}>('node:os');
 const out=env.PROMPTSHOT_OFFLINE_OUTPUT??mkdtempSync(join(env.TMPDIR??tmpdir(),'promptshot-offline-'));
 const began=performance.now();
 const receipt=(step:string,data:unknown)=>{const row={step,elapsedMs:Math.round(performance.now()-began),...data as object};appendFileSync(join(out,'steps.jsonl'),JSON.stringify(row)+'\n');console.log('RECEIPT '+JSON.stringify(row));};
 const fixture=resolve('tests/fixtures/delivery-ready/dark-true-zero.pshot');
 const original=readFileSync(fixture,'utf8'),file=parse(original);
 const probeSource=readFileSync(resolve('tests/fixtures/editor_probe.mjs'),'utf8').replace('export async function editorProbe','async function editorProbe');
 const probe=new Function(probeSource+';return editorProbe;')() as (e:unknown)=>Promise<any>;
 let host:HTMLDivElement|undefined,root:Root|undefined,assignment={json:original,path:fixture};
 const surfaces=new WeakMap<HTMLCanvasElement,Canvas>();
 const images=new WeakMap<HTMLImageElement,Awaited<ReturnType<typeof loadImage>>>();
 let exports=0,saves=0;
 const oldFonts=Object.getOwnPropertyDescriptor(document,'fonts');
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 try{
  receipt('start',{scope:'offline mounted UI, not native qualification',fixture});
  vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
  vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
  Object.defineProperty(document,'fonts',{configurable:true,value:{ready:Promise.resolve(),load:async()=>[]}});
  const oldDecode=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'decode');
  const oldW=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'naturalWidth');
  const oldH=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'naturalHeight');
  // Restore these descriptors in the same finally as React/resources.
  const restoreImages=()=>{for(const [key,desc] of [['decode',oldDecode],['naturalWidth',oldW],['naturalHeight',oldH]] as const){if(desc)Object.defineProperty(HTMLImageElement.prototype,key,desc);else delete (HTMLImageElement.prototype as any)[key];}};
  (b as any).restoreImages=restoreImages;
  Object.defineProperties(HTMLImageElement.prototype,{
   decode:{configurable:true,value:async function(this:HTMLImageElement){images.set(this,await loadImage(this.src));}},
   naturalWidth:{configurable:true,get(){return images.get(this)?.width??0;}},
   naturalHeight:{configurable:true,get(){return images.get(this)?.height??0;}},
  });
  function surface(el:HTMLCanvasElement){let c=surfaces.get(el);if(!c||c.width!==el.width||c.height!==el.height){c=createCanvas(el.width,el.height);surfaces.set(el,c);}return c;}
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){
   const ctx=surface(this).getContext('2d');
   return new Proxy(ctx,{get(target,key){if(key==='drawImage')return (source:any,...args:any[])=>{const native=source instanceof HTMLCanvasElement?surface(source):source instanceof HTMLImageElement?images.get(source):source;if(!native)throw Error('decoded image absent');return (target.drawImage as any)(native,...args);};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;},set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;
  } as any);
  b.invoke.mockReset();
  b.invoke.mockImplementation(async(command:string,args:any,options?:any)=>{
   if(command==='get_settings')return defaults();
   if(command==='editor_pending')return assignment;
   if(['editor_report','editor_ready','project_accept'].includes(command))return null;
   if(command==='project_save'){
    const saved=parse(args.json);expect(saved.image).toEqual(parse(assignment.json).image);
    const path=join(out,`SYNTH-project-${++saves}.pshot`);writeFileSync(path,args.json,{flag:'wx'});
    expect(parse(readFileSync(path,'utf8'))).toEqual(saved);return path;
   }
   if(command==='editor_export'){
    // Axe 7 : pixels en corps binaire, métadonnées en en-têtes.
    args=exportCall([command,args,options]);
    expect(args.action).toBe('save');const rgba=Uint8Array.from(args.rgba);expect(rgba.length).toBe(args.w*args.h*4);
    const canvas=createCanvas(args.w,args.h),ctx=canvas.getContext('2d'),pixels=ctx.createImageData(args.w,args.h);pixels.data.set(rgba);ctx.putImageData(pixels,0,0);
    const path=join(out,`SYNTH-export-${++exports}.png`);writeFileSync(path,canvas.toBuffer('image/png'),{flag:'wx'});
    const decoded=await loadImage(path),check=createCanvas(decoded.width,decoded.height);check.getContext('2d').drawImage(decoded,0,0);
    expect([decoded.width,decoded.height]).toEqual([args.w,args.h]);expect(Uint8Array.from(check.getContext('2d').getImageData(0,0,args.w,args.h).data)).toEqual(rgba);
    return {status:'saved',path};
   }
   throw Error('Unsupported offline command: '+command);
  });
  vi.stubGlobal('__TAURI_INTERNALS__',{metadata:{currentWindow:{label:'offline-editor-SYNTH'}},invoke:b.invoke});
  // Native ownership/endpoint helpers intentionally cannot run without native.
  // Reuse the existing read-only probe; identity is explicitly a test assignment.
  const observe=()=>probe({label:'offline-editor-SYNTH',imageId:0,path:assignment.path});
  async function until(check:()=>boolean){for(let i=0;i<150;i++){if(check())return;await act(async()=>{await new Promise(r=>setTimeout(r,10));});}throw Error('offline predicate deadline 1500ms');}
  const report=()=>b.invoke.mock.calls.filter(([c])=>c==='editor_report').at(-1)?.[1].data;
  async function mount(){host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root!.render(<Editor id={0} project={assignment}/>));await until(()=>host!.textContent!.includes('Projet ouvert :'));}
  async function unmount(){if(root){await act(async()=>root!.unmount());root=undefined;}host?.remove();host=undefined;}
  async function click(label:string){const buttons=[...host!.querySelectorAll<HTMLButtonElement>('button')].filter(el=>el.getAttribute('aria-label')===label);expect(buttons,label).toHaveLength(1);expect(buttons[0].disabled,label).toBe(false);await act(async()=>buttons[0].click());}
  // Enregistrer le projet : menu DS « Projet » de la barre de titre, puis l'élément de menu.
  async function saveProject(){await click('Projet');const items=[...host!.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].filter(el=>el.textContent?.includes('Enregistrer le projet'));expect(items,'Enregistrer le projet').toHaveLength(1);expect(items[0].disabled).toBe(false);await act(async()=>items[0].click());}
  await mount();
  const before=await observe();expect(before.actualDecodedCanvas).toBe(true);expect(before.document).toEqual(file.document);
  expect([before.w,before.h]).toEqual([160,100]);
  const input=await loadImage(`data:image/png;base64,${file.image.png}`),oracle=createCanvas(160,100);oracle.getContext('2d').drawImage(input,0,0);
  const source=Uint8Array.from(oracle.getContext('2d').getImageData(0,0,160,100).data);expect(bytes(before.rgba)).toEqual(source);
  receipt('import-decoded',{dimensions:[before.w,before.h],assignmentIdentity:'offline only',documentEqual:true});
  await click('Exporter');await until(()=>exports===1&&report()?.outputStatus?.includes('SYNTH-export-1.png'));
  const output=await loadImage(join(out,'SYNTH-export-1.png')),check=createCanvas(160,100);check.getContext('2d').drawImage(output,0,0);expect(Uint8Array.from(check.getContext('2d').getImageData(0,0,160,100).data)).toEqual(source);
  receipt('png-command',{command:'editor_export',action:'save',dimensions:[output.width,output.height],allSourcePixelsEqual:true,io:'test encoder, NOT Rust editor_export/dialog'});
  await saveProject();await until(()=>saves===1&&host!.textContent!.includes('Enregistré'));
  const saved=readFileSync(join(out,'SYNTH-project-1.pshot'),'utf8');expect(parse(saved)).toEqual(file);
  await unmount();assignment={json:saved,path:join(out,'SYNTH-project-1.pshot')};await mount();
  const reopened=await observe();expect(reopened.document).toEqual(before.document);expect(reopened.rgba).toEqual(before.rgba);
  receipt('pshot-roundtrip',{command:'project_save',reopened:true,documentEqual:true,decodedPixelsEqual:true,io:'test filesystem, NOT Rust atomic_write/dialog'});
  await click('Arrière-plan');
  await setNumber(numberInput(host!,'Marge')!,'12');expect((await observe()).document.background.padding).toBe(12);
  const margin=(await observe()).document;
  await click('Exporter');await until(()=>exports===2&&report()?.outputStatus?.includes('SYNTH-export-2.png'));
  const padded=await loadImage(join(out,'SYNTH-export-2.png'));expect([padded.width,padded.height]).toEqual([184,124]);
  const paddedCanvas=createCanvas(184,124),pc=paddedCanvas.getContext('2d');pc.drawImage(padded,0,0);expect(Uint8Array.from(pc.getImageData(12,12,160,100).data)).toEqual(source);expect([...pc.getImageData(0,0,1,1).data]).toEqual([255,0,0,255]);
  await setNumber(numberInput(host!,'Marge')!,'0');expect((await observe()).document.background.padding).toBe(0);
  await click('Annuler');expect((await observe()).document).toEqual(margin);
  await click('Rétablir');expect((await observe()).document).toEqual(before.document);
  await saveProject();await until(()=>saves===2&&host!.textContent!.includes('Enregistré'));
  expect(parse(readFileSync(join(out,'SYNTH-project-2.pshot'),'utf8'))).toEqual(file);
  receipt('margin-undo-redo',{padding:12,dimensions:[184,124],contentPixelsEqual:true,undoRestored12:true,redoRestored0:true,savedRoundtripEqual:true});
  // Second existing fixture: non-empty editable annotations, not only a blank
  // zero-margin document. Compare full exported pixels before/after remount.
  await unmount();
  const curvedPath=resolve('tests/fixtures/delivery-ready/dark-curved.pshot');
  assignment={json:readFileSync(curvedPath,'utf8'),path:curvedPath};
  const curved=parse(assignment.json);expect(curved.document.annotations.length).toBeGreaterThan(0);
  await mount();expect((await observe()).document).toEqual(curved.document);
  await click('Exporter');await until(()=>exports===3&&report()?.outputStatus?.includes('SYNTH-export-3.png'));
  await saveProject();await until(()=>saves===3&&host!.textContent!.includes('Enregistré'));
  const curvedSaved=readFileSync(join(out,'SYNTH-project-3.pshot'),'utf8');expect(parse(curvedSaved)).toEqual(curved);
  await unmount();assignment={json:curvedSaved,path:join(out,'SYNTH-project-3.pshot')};await mount();
  expect((await observe()).document).toEqual(curved.document);
  await click('Exporter');await until(()=>exports===4&&report()?.outputStatus?.includes('SYNTH-export-4.png'));
  const pre=await loadImage(join(out,'SYNTH-export-3.png')),post=await loadImage(join(out,'SYNTH-export-4.png'));
  expect([post.width,post.height]).toEqual([pre.width,pre.height]);
  const rgba=(image:Awaited<ReturnType<typeof loadImage>>)=>{const c=createCanvas(image.width,image.height);c.getContext('2d').drawImage(image,0,0);return c.getContext('2d').getImageData(0,0,image.width,image.height).data;};
  expect(rgba(post)).toEqual(rgba(pre));
  receipt('curved-roundtrip',{annotations:curved.document.annotations.length,documentEqual:true,originalBytesEqual:true,exportPixelsEqual:true,dimensions:[post.width,post.height]});
  expect(b.invoke.mock.calls.some(([c])=>['quick_info','project_original','project_open'].includes(c))).toBe(false);
  receipt('complete',{pngExports:exports,projectSaves:saves,nativeQualified:false,preview:'Konva mocked; no visual/desktop claim'});
 }catch(error){receipt('failed',{error:String(error)});throw error;}
 finally{
  try{if(root)await act(async()=>root!.unmount());}finally{host?.remove();(b as any).restoreImages?.();if(oldFonts)Object.defineProperty(document,'fonts',oldFonts);else delete (document as any).fonts;vi.restoreAllMocks();vi.unstubAllGlobals();receipt('cleanup',{reactUnmounted:true,hostRemoved:!host?.isConnected});if(ownedTemp)rmSync(out,{recursive:true,force:true});}
 }
},20000);
