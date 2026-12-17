// @vitest-environment jsdom
import {act,StrictMode} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData,type Canvas} from '@napi-rs/canvas';
const native=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
import {RecognitionPanel,type FrozenRecognitionSnapshot,type RecognitionSnapshot} from './RecognitionPanel';
import {createDocument} from './model/ops';
import {exportRaster} from './exportRaster';
import {IDENTITY,type Annotation} from './model/types';
import {decodeQrPixels} from './qr.worker';
import type {OcrLanguage} from './ocr';
const {createRequire}=await vi.importActual<{createRequire(url:string):(name:string)=>any}>('node:module');
const QRCode=createRequire(import.meta.url)('qrcode');
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}

let host:HTMLDivElement,root:Root;
let snapshot:RecognitionSnapshot|FrozenRecognitionSnapshot;
const close=vi.fn();
const caps=(...available_languages:OcrLanguage[])=>({available_languages,max_dimension:4096,max_pixels:16000000});
const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!;
const maybe=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text);
const commands=()=>native.invoke.mock.calls.map(c=>c[0]);
const ocrCalls=()=>native.invoke.mock.calls.filter(c=>c[0]==='editor_ocr');
const recognized=()=>host.querySelector('[aria-label="Texte reconnu"]')?.textContent;
async function click(text:string){await act(async()=>button(text).click());}
async function mount(){await act(async()=>root.render(<RecognitionPanel snapshot={snapshot} onClose={close}/>));}
function decoderWorker(){
 const created:string[]=[];
 class LocalWorker {onmessage:any;onerror:any;terminate=vi.fn();constructor(){created.push(`worker after ${ocrCalls().length} OCR`);}postMessage(raster:any){queueMicrotask(()=>this.onmessage({data:{ok:true,result:decodeQrPixels(raster)}}));}}
 vi.stubGlobal('Worker',LocalWorker);return created;
}
beforeEach(()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 native.invoke.mockReset();close.mockReset();
 // Native echo: the real command always answers in the requested language.
 native.invoke.mockImplementation(async(command,args)=>command==='editor_ocr_capabilities'?caps('en-US','fr-FR'):{language:args.request.language,text:`SYNTH ${args.request.language}`,lines:[`SYNTH ${args.request.language}`]});
 const backing=new WeakMap<HTMLCanvasElement,Canvas>();
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){let canvas=backing.get(this);if(!canvas||canvas.width!==this.width||canvas.height!==this.height){canvas=createCanvas(this.width,this.height);backing.set(this,canvas);} const ctx=canvas.getContext('2d');
 // napi owns Node-realm buffers; the browser's ImageData uses this WebView realm.
 const read=ctx.getImageData.bind(ctx),put=ctx.putImageData.bind(ctx);
 return new Proxy(ctx,{get(target,key){if(key==='drawImage')return (image:any,...args:any[])=>(ctx.drawImage as any)(image instanceof HTMLCanvasElement?backing.get(image):image,...args);if(key==='getImageData')return (...args:Parameters<typeof read>)=>{const pixels=read(...args);return {width:pixels.width,height:pixels.height,data:new Uint8ClampedArray(pixels.data)};};if(key==='putImageData')return (pixels:any,x:number,y:number)=>put(new ImageData(pixels.data,pixels.width,pixels.height),x,y);const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;},set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;});
 const source=createCanvas(100,40);source.getContext('2d').fillStyle='#FFFFFF';source.getContext('2d').fillRect(0,0,100,40);
 snapshot={doc:createDocument({w:100,h:40,ref:'PRIVATE ORIGINAL'}),source:source as unknown as CanvasImageSource,colors:{light:'#FFFFFF',dark:'#000000'},sources:new Map()};
 decoderWorker();
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
const editorSnapshot=()=>snapshot as RecognitionSnapshot;

it('recognizes automatically in French when installed, with the reference layout and no manual steps',async()=>{
 await mount();
 expect(commands()).toEqual(['editor_ocr_capabilities','editor_ocr']);
 expect(ocrCalls()[0][1].request.language).toBe('fr-FR');
 expect(recognized()).toBe('SYNTH fr-FR');
 expect(host.querySelector('.ed-recognition-head')?.textContent).toBe('Texte reconnuFrançais100 % local');
 expect(host.querySelector('[aria-label="Fermer la reconnaissance"]')).not.toBeNull();
 expect(host.textContent).toContain('Texte · 1 ligne');
 expect(button('Français').getAttribute('aria-checked')).toBe('true');
 expect(host.querySelectorAll('.ps-btn--primary')).toHaveLength(1);expect(button('Copier le texte').className).toContain('ps-btn--primary');
 for(const gone of ['Reconnaître le texte','Vérifier les langues','Lire le QR code','Réessayer'])expect(maybe(gone)).toBeUndefined();
 for(const jargon of ['px','worker','Worker','obsolètes','ne stoppe pas'])expect(host.textContent).not.toContain(jargon);
 expect(host.textContent).toContain('Reconnaissance locale sur cette machine. Aucun envoi réseau.');
 expect(host.contains(document.activeElement)).toBe(true);
});
it('falls back to English when French is not installed',async()=>{
 native.invoke.mockImplementation(async(command,args)=>command==='editor_ocr_capabilities'?caps('en-US'):{language:args.request.language,text:'SYNTH English',lines:['SYNTH English']});
 await mount();
 expect(ocrCalls()).toHaveLength(1);expect(ocrCalls()[0][1].request.language).toBe('en-US');
 expect(recognized()).toBe('SYNTH English');expect(host.querySelector('.ed-recognition-head')?.textContent).toContain('Anglais');
});
it('explains clearly when no recognition language is installed and only retries on request',async()=>{
 native.invoke.mockResolvedValueOnce(caps());
 await mount();
 expect(host.textContent).toContain('Aucune langue de reconnaissance n’est installée sur cette machine.');expect(commands()).toEqual(['editor_ocr_capabilities']);
 expect(button('Copier le texte').disabled).toBe(true);
 await click('Réessayer');expect(commands()).toEqual(['editor_ocr_capabilities','editor_ocr_capabilities','editor_ocr']);expect(recognized()).toBe('SYNTH fr-FR');
});
it('shows a short status and skeletons while working, never warning paragraphs',async()=>{
 const pending=deferred<any>();native.invoke.mockReturnValueOnce(pending.promise);
 await mount();
 expect(host.querySelector('[role="status"]')?.textContent).toBe('Reconnaissance…');expect(host.querySelectorAll('.ps-skel').length).toBeGreaterThan(0);
 expect(button('Copier le texte').disabled).toBe(true);
 await act(async()=>pending.resolve(caps('fr-FR')));
 expect(host.querySelectorAll('.ps-skel')).toHaveLength(0);expect(recognized()).toBe('SYNTH fr-FR');
});
it('Réglages > Reconnaissance de texte : la langue par défaut choisie est reconnue d’emblée',async()=>{
 await act(async()=>root.render(<RecognitionPanel snapshot={snapshot} onClose={close} preferredLanguage="en-US"/>));
 expect(ocrCalls()).toHaveLength(1);expect(ocrCalls()[0][1].request.language).toBe('en-US');
 expect(recognized()).toBe('SYNTH en-US');expect(button('Anglais').getAttribute('aria-checked')).toBe('true');
 await click('Français');expect(ocrCalls().map(c=>c[1].request.language)).toEqual(['en-US','fr-FR']);
});
it('une langue par défaut non installée le dit, sans bascule silencieuse',async()=>{
 native.invoke.mockImplementation(async(command,args)=>command==='editor_ocr_capabilities'?caps('en-US'):{language:args.request.language,text:'SYNTH',lines:['SYNTH']});
 await act(async()=>root.render(<RecognitionPanel snapshot={snapshot} onClose={close} preferredLanguage="fr-FR"/>));
 expect(ocrCalls()).toHaveLength(0);expect(host.textContent).toContain('Français n’est pas installé sur cette machine.');
 await click('Anglais');expect(ocrCalls()).toHaveLength(1);expect(recognized()).toBe('SYNTH');
});
it('switching language relaunches recognition automatically',async()=>{
 await mount();expect(recognized()).toBe('SYNTH fr-FR');
 await click('Anglais');
 expect(ocrCalls().map(c=>c[1].request.language)).toEqual(['fr-FR','en-US']);expect(recognized()).toBe('SYNTH en-US');
 expect(host.querySelector('.ed-recognition-head')?.textContent).toContain('Anglais');
});
it('an explicitly chosen language that is not installed says so without silently switching back',async()=>{
 native.invoke.mockImplementation(async(command,args)=>command==='editor_ocr_capabilities'?caps('fr-FR'):{language:args.request.language,text:'SYNTH',lines:['SYNTH']});
 await mount();await click('Anglais');
 expect(host.textContent).toContain('Anglais n’est pas installé sur cette machine.');expect(ocrCalls()).toHaveLength(1);
 expect(button('Copier le texte').disabled).toBe(true);
 await click('Français');expect(ocrCalls()).toHaveLength(2);expect(recognized()).toBe('SYNTH');
});
it('runs one job at a time and ignores stale results on language switch, then relaunches for the new language',async()=>{
 const job=deferred<any>();native.invoke.mockImplementationOnce(async()=>caps('en-US','fr-FR')).mockReturnValueOnce(job.promise);
 await mount();expect(ocrCalls()).toHaveLength(1);
 await click('Anglais');expect(ocrCalls()).toHaveLength(1);
 await act(async()=>job.resolve({text:'STALE SECRET',language:'fr-FR',lines:[]}));
 expect(host.textContent).not.toContain('STALE SECRET');
 expect(ocrCalls().map(c=>c[1].request.language)).toEqual(['fr-FR','en-US']);expect(recognized()).toBe('SYNTH en-US');
});
it('ignores old results on document edit, Undo-like identity change and unmount',async()=>{
 const first=deferred<any>();native.invoke.mockImplementationOnce(async()=>caps('en-US','fr-FR')).mockReturnValueOnce(first.promise);
 await mount();
 snapshot={...editorSnapshot(),doc:{...editorSnapshot().doc,crop:{x:0,y:0,w:20,h:20}}};await mount();
 native.invoke.mockResolvedValueOnce({text:'CURRENT',language:'fr-FR',lines:['CURRENT']});
 await act(async()=>first.resolve({text:'OLD CROP',language:'fr-FR',lines:[]}));
 expect(host.textContent).not.toContain('OLD CROP');expect(recognized()).toBe('CURRENT');
 expect(ocrCalls().at(-1)![1].request).toMatchObject({w:20,h:20});
 const late=deferred<any>();native.invoke.mockReturnValueOnce(late.promise);
 snapshot={...editorSnapshot(),doc:{...editorSnapshot().doc}};await mount();expect(host.textContent).not.toContain('CURRENT');
 await act(async()=>root.render(null));await act(async()=>late.reject(new Error('PRIVATE late error')));expect(host.textContent).toBe('');
});
it.each(['busy','language_unavailable','ocr_failed'])('renders a short native %s error and only retries on explicit Réessayer',async code=>{
 native.invoke.mockImplementationOnce(async()=>caps('en-US','fr-FR')).mockRejectedValueOnce({code,message:'PRIVATE RAW IPC'});
 await mount();
 expect(host.querySelector('[role="alert"]')).not.toBeNull();expect(host.textContent).not.toContain('PRIVATE');expect(ocrCalls()).toHaveLength(1);
 await click('Réessayer');expect(ocrCalls()).toHaveLength(2);expect(recognized()).toBe('SYNTH fr-FR');expect(maybe('Réessayer')).toBeUndefined();
});
it('does not send transparent final pixels or fall back to the original',async()=>{
 (editorSnapshot().source as unknown as Canvas).getContext('2d').clearRect(0,0,1,1);
 await mount();expect(host.textContent).toContain('opaque');expect(commands()).toEqual(['editor_ocr_capabilities']);
});
it.each(['success','failure'] as const)('ignores stale capability %s across StrictMode effect restart',async stale=>{
 const old=deferred<any>(),latest=deferred<any>();native.invoke.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
 await act(async()=>root.render(<StrictMode><RecognitionPanel snapshot={snapshot} onClose={close}/></StrictMode>));
 expect(commands()).toEqual(['editor_ocr_capabilities','editor_ocr_capabilities']);
 await act(async()=>{if(stale==='success')old.resolve(caps('en-US'));else old.reject({code:'busy'});});
 expect(host.textContent).toContain('Reconnaissance…');expect(ocrCalls()).toHaveLength(0);
 await act(async()=>latest.resolve(caps('fr-FR')));
 expect(host.querySelector('[role="alert"]')).toBeNull();expect(ocrCalls().map(c=>c[1].request.language)).toEqual(['fr-FR']);
});
it('cannot resurrect capabilities when an obsolete success arrives after the current discovery fails',async()=>{
 const old=deferred<any>(),latest=deferred<any>();native.invoke.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
 await act(async()=>root.render(<StrictMode><RecognitionPanel snapshot={snapshot} onClose={close}/></StrictMode>));
 await act(async()=>latest.reject({code:'busy'}));
 await act(async()=>old.resolve(caps('en-US')));
 expect(host.textContent).toContain('occupée');expect(ocrCalls()).toHaveLength(0);
 await click('Réessayer');expect(ocrCalls()).toHaveLength(1);
});
it.each(['success','failure'] as const)('ignores capability %s delivered after unmount',async result=>{
 const pending=deferred<any>();native.invoke.mockReturnValueOnce(pending.promise);await mount();
 await act(async()=>root.render(null));
 await act(async()=>{if(result==='success')pending.resolve(caps('en-US'));else pending.reject({code:'busy'});});
 expect(host.textContent).toBe('');expect(native.invoke).toHaveBeenCalledTimes(1);
});
it('retries capability failure explicitly and closes with Escape or the close button',async()=>{
 native.invoke.mockRejectedValueOnce({code:'busy',message:'PRIVATE'});await mount();
 expect(host.textContent).toContain('occupée');expect(host.textContent).not.toContain('PRIVATE');expect(ocrCalls()).toHaveLength(0);
 await click('Réessayer');expect(recognized()).toBe('SYNTH fr-FR');
 expect(host.contains(document.activeElement)).toBe(true);
 await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(close).toHaveBeenCalledTimes(1);
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Fermer la reconnaissance"]')!.click());expect(close).toHaveBeenCalledTimes(2);
});
it('writes exact OCR text only on explicit click, confirms briefly and honors line-break preference',async()=>{
 const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 native.invoke.mockImplementationOnce(async()=>caps('en-US','fr-FR')).mockResolvedValueOnce({language:'fr-FR',text:'SYNTH été\nfrançais',lines:['SYNTH été','français']});
 await mount();expect(host.textContent).toContain('Texte · 2 lignes');
 expect(writeText).not.toHaveBeenCalled();await click('Copier le texte');expect(writeText).toHaveBeenLastCalledWith('SYNTH été\nfrançais');expect(host.textContent).toContain('Texte copié');
 await act(async()=>host.querySelector<HTMLButtonElement>('[role="switch"]')!.click());await click('Copier le texte');expect(writeText).toHaveBeenLastCalledWith('SYNTH été français');
 const relaunch=deferred<any>();native.invoke.mockReturnValueOnce(relaunch.promise);
 await click('Anglais');expect(button('Copier le texte').disabled).toBe(true);expect(host.textContent).not.toContain('Texte copié');
 await act(async()=>relaunch.resolve({language:'en-US',text:'x',lines:['x']}));
});
it('clears the copy confirmation after a short delay',async()=>{
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn().mockResolvedValue(undefined)}});
 await mount();vi.useFakeTimers();
 try{await click('Copier le texte');expect(host.textContent).toContain('Texte copié');await act(async()=>{vi.advanceTimersByTime(2500);});expect(host.textContent).not.toContain('Texte copié');}
 finally{vi.useRealTimers();}
});
it.each([true,false])('clipboard failure/unavailable (%s) is honest and never logs raw payloads',async available=>{
 const writeText=vi.fn().mockRejectedValue(new Error('PRIVATE clipboard'));
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:available?{writeText}:undefined});
 await mount();await click('Copier le texte');
 expect(host.textContent).toContain('Copie impossible');expect(host.textContent).not.toContain('PRIVATE');expect(host.textContent).not.toContain('Texte copié');
});
it('ignores a late clipboard completion after the document changes',async()=>{
 const copied=deferred<void>();Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>copied.promise}});
 await mount();await click('Copier le texte');
 snapshot={...editorSnapshot(),doc:{...editorSnapshot().doc}};await mount();await act(async()=>copied.resolve());expect(host.textContent).not.toContain('Texte copié');
});
function qrFixture(payload:any){
 const qr=QRCode.create(payload,{errorCorrectionLevel:'M'}),scale=6,size=(qr.modules.size+8)*scale;
 const canvas=createCanvas(size,size),ctx=canvas.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,size,size);ctx.fillStyle='#000000';
 for(let y=0;y<qr.modules.size;y++)for(let x=0;x<qr.modules.size;x++)if(qr.modules.get(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
 snapshot={...editorSnapshot(),doc:createDocument({w:size,h:size,ref:'PRIVATE QR'}),source:canvas as unknown as CanvasImageSource};
}
it.each([
 ['https://example.invalid/SYNTH','Copier le lien'],
 ['javascript:alert("SYNTH")','Copier le contenu'],
 ['<script>SYNTH</script>','Copier le contenu'],
])('reads the QR code automatically after OCR, renders it inert and copies explicitly: %s',async(payload,label)=>{
 qrFixture(payload);const created=decoderWorker();const open=vi.fn(),writeText=vi.fn().mockResolvedValue(undefined);vi.stubGlobal('open',open);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 await mount();
 expect(created).toEqual(['worker after 1 OCR']);
 expect(host.querySelector('[aria-label="Contenu QR"]')?.textContent).toBe(payload);expect(host.textContent).toContain('QR code');expect(host.textContent).not.toContain('Aucun QR code');
 expect(host.querySelector('a,script')).toBeNull();expect(open).not.toHaveBeenCalled();expect(writeText).not.toHaveBeenCalled();
 await click(label);expect(writeText).toHaveBeenCalledWith(payload);expect(commands()).toEqual(['editor_ocr_capabilities','editor_ocr']);
});
it('shows actual binary bytes in hex with explicit hex-only copy, not fake text',async()=>{
 qrFixture([{data:Uint8Array.of(0,255,128),mode:'byte'}]);const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 await mount();expect(host.textContent).toContain('Binaire · 3 octets');expect(host.querySelector('[aria-label="Contenu QR"]')?.textContent).toBe('00 ff 80');
 await click('Copier les octets (hex)');expect(writeText).toHaveBeenCalledWith('00 ff 80');
});
it('hides the QR section without a QR code, with one discreet line',async()=>{
 await mount();
 expect(host.querySelector('[aria-label="Contenu QR"]')).toBeNull();
 expect(Array.from(host.querySelectorAll('.t-cap'),n=>n.textContent)).not.toContain('QR code');
 expect(host.textContent).toContain('Aucun QR code');
});
it('waits for OCR to finish before reading the QR code (never in parallel)',async()=>{
 const created=decoderWorker();const job=deferred<any>();native.invoke.mockImplementationOnce(async()=>caps('en-US','fr-FR')).mockReturnValueOnce(job.promise);
 await mount();expect(created).toEqual([]);
 await act(async()=>job.resolve({language:'fr-FR',text:'OK',lines:['OK']}));
 expect(created).toEqual(['worker after 1 OCR']);expect(host.textContent).toContain('Aucun QR code');
});
it('reports QR failure without jargon and retries only on request',async()=>{
 vi.stubGlobal('Worker',undefined);
 await mount();expect(recognized()).toBe('SYNTH fr-FR');
 expect(host.textContent).toContain('Lecture du QR code impossible.');expect(host.textContent).not.toContain('Worker');
 decoderWorker();await click('Réessayer');expect(host.textContent).not.toContain('Lecture du QR code impossible.');expect(host.textContent).toContain('Aucun QR code');
 expect(ocrCalls()).toHaveLength(1);
});
it('ignores stale QR replies on language/document changes and resumes once the worker finishes',async()=>{
 let worker:any;class HeldWorker {onmessage:any;postMessage(){}terminate(){}constructor(){worker=this;}}vi.stubGlobal('Worker',HeldWorker);
 await mount();expect(worker).toBeDefined();
 await click('Anglais');snapshot={...editorSnapshot(),doc:{...editorSnapshot().doc}};await mount();
 expect(ocrCalls()).toHaveLength(1);
 decoderWorker();
 await act(async()=>worker.onmessage({data:{ok:true,result:{kind:'text',text:'PRIVATE stale',bytes:new Uint8Array()}}}));
 expect(host.textContent).not.toContain('PRIVATE stale');
 expect(ocrCalls().map(c=>c[1].request.language)).toEqual(['fr-FR','en-US']);expect(recognized()).toBe('SYNTH en-US');expect(host.textContent).toContain('Aucun QR code');
});
it.each(['blur','pixelate'] as const)('panel IPC carries final fractional crop after secure %s, never original identifiers',async type=>{
 const ctx=(editorSnapshot().source as unknown as Canvas).getContext('2d');ctx.fillStyle='#000000';ctx.fillText('SYNTH PRIVATE',0,20);
 const base={id:'mask',transform:IDENTITY,color:'#000000' as const,thickness:1,opacity:1,x:0,y:0,w:80,h:40};
 const annotation:Annotation=type==='blur'?{...base,type,radius:12,mode:'secure'}:{...base,type,blockSize:8,seed:42};
 snapshot={...editorSnapshot(),doc:{...editorSnapshot().doc,annotations:[annotation],crop:{x:1.2,y:0,w:70.6,h:40}}};
 const s=editorSnapshot(),expected=exportRaster(s.doc,s.source,s.colors,()=>undefined);
 await mount();const request=ocrCalls()[0][1].request;
 expect([request.w,request.h]).toEqual([69,40]);expect(Object.keys(request).sort()).toEqual(['h','language','rgba','w']);
 expect(Uint8Array.from(atob(request.rgba),c=>c.charCodeAt(0))).toEqual(new Uint8Array(expected.rgba));expect(JSON.stringify(request)).not.toContain('PRIVATE');
});
it('late font readiness cannot dispatch recognition of a replaced document',async()=>{
 const fonts=deferred<void>();Object.defineProperty(document,'fonts',{configurable:true,value:{ready:fonts.promise}});
 try{
  await mount();expect(ocrCalls()).toHaveLength(0);
  snapshot={...editorSnapshot(),doc:{...editorSnapshot().doc,crop:{x:0,y:0,w:20,h:20}}};await mount();
  await act(async()=>fonts.resolve());
  expect(ocrCalls()).toHaveLength(1);expect(ocrCalls()[0][1].request).toMatchObject({w:20,h:20});
 }finally{Object.defineProperty(document,'fonts',{configurable:true,value:undefined});}
});
it('frozen text-capture snapshot starts by itself in the preferred language, relaunches on switch and never reads QR',async()=>{
 const created=decoderWorker();
 const recognize=vi.fn(async(language:OcrLanguage)=>({language,text:`FROZEN ${language}`,lines:[`FROZEN ${language}`]}));
 snapshot={capabilities:async()=>caps('en-US','fr-FR'),recognize};
 await mount();
 expect(recognize.mock.calls).toEqual([['fr-FR']]);expect(recognized()).toBe('FROZEN fr-FR');
 await click('Anglais');expect(recognize.mock.calls).toEqual([['fr-FR'],['en-US']]);expect(recognized()).toBe('FROZEN en-US');
 expect(created).toEqual([]);expect(host.textContent).not.toContain('QR');expect(native.invoke).not.toHaveBeenCalled();
 expect(host.querySelector('[aria-label="Reconnaissance locale"]')?.getAttribute('style')).toContain('right: 0');
});
