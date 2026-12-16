// @vitest-environment jsdom
import {act,StrictMode} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData,type Canvas} from '@napi-rs/canvas';
const native=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
import {RecognitionPanel,type RecognitionSnapshot} from './RecognitionPanel';
import {createDocument} from './model/ops';
import {exportRaster} from './exportRaster';
import {IDENTITY,type Annotation} from './model/types';
import {decodeQrPixels,readQrFinalDocument} from './qr';
const {createRequire}=await vi.importActual<{createRequire(url:string):(name:string)=>any}>('node:module');
const QRCode=createRequire(import.meta.url)('qrcode');
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}

let host:HTMLDivElement,root:Root;
let snapshot:RecognitionSnapshot;
const close=vi.fn();
const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!;
async function click(text:string){await act(async()=>button(text).click());}
async function mount(){await act(async()=>root.render(<RecognitionPanel snapshot={snapshot} onClose={close}/>));}
beforeEach(()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 native.invoke.mockReset();close.mockReset();
 native.invoke.mockImplementation(async command=>command==='editor_ocr_capabilities'?{available_languages:['en-US','fr-FR'],max_dimension:4096,max_pixels:16000000}: {language:'en-US',text:'SYNTH English',lines:['SYNTH English']});
 const backing=new WeakMap<HTMLCanvasElement,Canvas>();
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement){let canvas=backing.get(this);if(!canvas||canvas.width!==this.width||canvas.height!==this.height){canvas=createCanvas(this.width,this.height);backing.set(this,canvas);} const ctx=canvas.getContext('2d');
 // napi owns Node-realm buffers; the browser's ImageData uses this WebView realm.
 const read=ctx.getImageData.bind(ctx),put=ctx.putImageData.bind(ctx);
 return new Proxy(ctx,{get(target,key){if(key==='drawImage')return (image:any,...args:any[])=>(ctx.drawImage as any)(image instanceof HTMLCanvasElement?backing.get(image):image,...args);if(key==='getImageData')return (...args:Parameters<typeof read>)=>{const pixels=read(...args);return {width:pixels.width,height:pixels.height,data:new Uint8ClampedArray(pixels.data)};};if(key==='putImageData')return (pixels:any,x:number,y:number)=>put(new ImageData(pixels.data,pixels.width,pixels.height),x,y);const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;},set(target,key,value){return Reflect.set(target,key,value,target);}}) as any;});
 const source=createCanvas(100,40);source.getContext('2d').fillStyle='#FFFFFF';source.getContext('2d').fillRect(0,0,100,40);
 snapshot={doc:createDocument({w:100,h:40,ref:'PRIVATE ORIGINAL'}),source:source as unknown as CanvasImageSource,colors:{light:'#FFFFFF',dark:'#000000'},sources:new Map()};
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
it('discovers real local capabilities, recognizes only on request and displays exact inert text',async()=>{
 await mount();expect(native.invoke.mock.calls.map(c=>c[0])).toEqual(['editor_ocr_capabilities']);
 expect(host.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Langue OCR');
 expect(button('Anglais · en-US').getAttribute('aria-checked')).toBe('true');
 await click('Reconnaître le texte');
 expect(native.invoke.mock.calls[1][0]).toBe('editor_ocr');
 expect(native.invoke.mock.calls[1][1].request.language).toBe('en-US');
 expect(host.querySelector('[aria-label="Texte reconnu"]')?.textContent).toBe('SYNTH English');
});
it('shows pending capabilities and unavailable language without silently changing choice',async()=>{
 const caps=deferred<any>();native.invoke.mockReturnValueOnce(caps.promise);
 await mount();expect(host.textContent).toContain('Vérification des langues locales…');expect(button('Reconnaître le texte').disabled).toBe(true);
 await act(async()=>caps.resolve({available_languages:['fr-FR'],max_dimension:2000,max_pixels:16000000}));
 expect(host.textContent).toContain('Langue indisponible');expect(button('Reconnaître le texte').disabled).toBe(true);
 await click('Français · fr-FR');expect(button('Reconnaître le texte').disabled).toBe(false);
});
it('bounds repeated requests and ignores old results on language switch, document edit and unmount',async()=>{
 await mount();const job=deferred<any>();native.invoke.mockReturnValueOnce(job.promise);
 await click('Reconnaître le texte');expect(button('Reconnaître le texte').disabled).toBe(true);expect(host.textContent).toContain('Reconnaissance en cours');
 await click('Français · fr-FR');await act(async()=>job.resolve({text:'STALE SECRET',language:'en-US',lines:[]}));
 expect(host.textContent).not.toContain('STALE SECRET');
 const edited=deferred<any>();native.invoke.mockReturnValueOnce(edited.promise);await click('Reconnaître le texte');
 snapshot={...snapshot,doc:{...snapshot.doc,crop:{x:0,y:0,w:20,h:20}}};await mount();
 await act(async()=>edited.resolve({text:'OLD CROP',language:'fr-FR',lines:[]}));expect(host.textContent).not.toContain('OLD CROP');
 native.invoke.mockResolvedValueOnce({text:'CURRENT',language:'fr-FR',lines:['CURRENT']});await click('Reconnaître le texte');expect(host.textContent).toContain('CURRENT');
 snapshot={...snapshot,doc:{...snapshot.doc}};await mount();expect(host.textContent).not.toContain('CURRENT');
 const late=deferred<any>();native.invoke.mockReturnValueOnce(late.promise);await click('Reconnaître le texte');
 await act(async()=>root.render(null));await act(async()=>late.reject(new Error('PRIVATE late error')));expect(host.textContent).toBe('');
});
it.each(['busy','language_unavailable','ocr_failed'])('renders safe native %s error without leaking arbitrary errors or retrying',async code=>{
 await mount();native.invoke.mockRejectedValueOnce({code,message:'PRIVATE RAW IPC'});await click('Reconnaître le texte');
 expect(host.querySelector('[role="alert"]')).not.toBeNull();expect(host.textContent).not.toContain('PRIVATE');expect(native.invoke).toHaveBeenCalledTimes(2);
});
it('does not send transparent final pixels or fall back to the original',async()=>{
 (snapshot.source as unknown as Canvas).getContext('2d').clearRect(0,0,1,1);
 await mount();await click('Reconnaître le texte');expect(host.textContent).toContain('opaque');expect(native.invoke).toHaveBeenCalledTimes(1);
});
it('invalidates available OCR after refresh failure and retries actual capabilities explicitly',async()=>{
 await mount();expect(button('Reconnaître le texte').disabled).toBe(false);
 const refresh=deferred<any>();native.invoke.mockReturnValueOnce(refresh.promise);
 await click('Vérifier les langues');expect(button('Reconnaître le texte').disabled).toBe(true);
 await click('Reconnaître le texte');expect(native.invoke.mock.calls.map(c=>c[0])).toEqual(['editor_ocr_capabilities','editor_ocr_capabilities']);
 await act(async()=>refresh.reject({code:'busy',message:'PRIVATE'}));
 expect(host.textContent).toContain('occupée');expect(button('Reconnaître le texte').disabled).toBe(true);
 await click('Reconnaître le texte');expect(native.invoke).toHaveBeenCalledTimes(2);
 native.invoke.mockResolvedValueOnce({available_languages:['fr-FR'],max_dimension:4096,max_pixels:16000000});
 await click('Vérifier les langues');expect(native.invoke.mock.calls.map(c=>c[0])).toEqual(Array(3).fill('editor_ocr_capabilities'));
 expect(button('Reconnaître le texte').disabled).toBe(true);await click('Français · fr-FR');expect(button('Reconnaître le texte').disabled).toBe(false);
 await click('Reconnaître le texte');expect(native.invoke.mock.calls.at(-1)![0]).toBe('editor_ocr');
});
it.each(['success','failure'] as const)('ignores stale capability %s across StrictMode effect restart',async stale=>{
 const old=deferred<any>(),latest=deferred<any>();native.invoke.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
 await act(async()=>root.render(<StrictMode><RecognitionPanel snapshot={snapshot} onClose={close}/></StrictMode>));
 expect(native.invoke.mock.calls.map(c=>c[0])).toEqual(['editor_ocr_capabilities','editor_ocr_capabilities']);
 await act(async()=>{if(stale==='success')old.resolve({available_languages:['en-US'],max_dimension:4096,max_pixels:16000000});else old.reject({code:'busy'});});
 expect(host.textContent).toContain('Vérification des langues locales');expect(button('Reconnaître le texte').disabled).toBe(true);expect(button('Vérifier les langues').disabled).toBe(true);
 await act(async()=>latest.resolve({available_languages:['fr-FR'],max_dimension:4096,max_pixels:16000000}));
 expect(host.querySelector('[role="alert"]')).toBeNull();expect(button('Reconnaître le texte').disabled).toBe(true);
 await click('Français · fr-FR');expect(button('Reconnaître le texte').disabled).toBe(false);
});
it('cannot resurrect capabilities when an obsolete success arrives after the current discovery fails',async()=>{
 const old=deferred<any>(),latest=deferred<any>();native.invoke.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
 await act(async()=>root.render(<StrictMode><RecognitionPanel snapshot={snapshot} onClose={close}/></StrictMode>));
 expect(native.invoke).toHaveBeenCalledTimes(2);
 await act(async()=>latest.reject({code:'busy'}));expect(button('Reconnaître le texte').disabled).toBe(true);
 await act(async()=>old.resolve({available_languages:['en-US'],max_dimension:4096,max_pixels:16000000}));
 expect(host.textContent).toContain('occupée');expect(button('Reconnaître le texte').disabled).toBe(true);
 await click('Reconnaître le texte');expect(native.invoke).toHaveBeenCalledTimes(2);
 await click('Vérifier les langues');expect(native.invoke).toHaveBeenCalledTimes(3);expect(button('Reconnaître le texte').disabled).toBe(false);
});
it.each(['success','failure'] as const)('ignores capability %s delivered after unmount',async result=>{
 const caps=deferred<any>();native.invoke.mockReturnValueOnce(caps.promise);await mount();
 await act(async()=>root.render(null));
 await act(async()=>{if(result==='success')caps.resolve({available_languages:['en-US'],max_dimension:4096,max_pixels:16000000});else caps.reject({code:'busy'});});
 expect(host.textContent).toBe('');expect(native.invoke).toHaveBeenCalledTimes(1);
});
it('retries capability failure explicitly and closes with Escape from focused controls',async()=>{
 native.invoke.mockRejectedValueOnce({code:'busy',message:'PRIVATE'});await mount();
 expect(host.textContent).toContain('occupée');expect(host.textContent).not.toContain('PRIVATE');
 await click('Vérifier les langues');expect(button('Reconnaître le texte').disabled).toBe(false);
 expect(host.contains(document.activeElement)).toBe(true);
 await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(close).toHaveBeenCalledTimes(1);expect(host.textContent).toContain('ne stoppe pas');
});
it('writes exact OCR text only on explicit click and honors line-break preference',async()=>{
 const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 await mount();expect(button('Copier le texte').disabled).toBe(true);
 native.invoke.mockResolvedValueOnce({language:'en-US',text:'SYNTH été\nfrançais',lines:['SYNTH été','français']});await click('Reconnaître le texte');
 expect(writeText).not.toHaveBeenCalled();await click('Copier le texte');expect(writeText).toHaveBeenLastCalledWith('SYNTH été\nfrançais');expect(host.textContent).toContain('Texte copié');
 await act(async()=>host.querySelector<HTMLButtonElement>('[role="switch"]')!.click());await click('Copier le texte');expect(writeText).toHaveBeenLastCalledWith('SYNTH été français');
 await click('Français · fr-FR');expect(button('Copier le texte').disabled).toBe(true);expect(host.textContent).not.toContain('Texte copié');
});
it.each([true,false])('clipboard failure/unavailable (%s) is honest and never logs raw payloads',async available=>{
 const writeText=vi.fn().mockRejectedValue(new Error('PRIVATE clipboard'));
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:available?{writeText}:undefined});
 await mount();await click('Reconnaître le texte');await click('Copier le texte');
 expect(host.textContent).toContain('Copie impossible');expect(host.textContent).not.toContain('PRIVATE');expect(host.textContent).not.toContain('Texte copié');
});
it('ignores a late clipboard completion after the document changes',async()=>{
 const copied=deferred<void>();Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>copied.promise}});
 await mount();await click('Reconnaître le texte');await click('Copier le texte');
 snapshot={...snapshot,doc:{...snapshot.doc}};await mount();await act(async()=>copied.resolve());expect(host.textContent).not.toContain('Texte copié');
});
function qrFixture(payload:any){
 const qr=QRCode.create(payload,{errorCorrectionLevel:'M'}),scale=6,size=(qr.modules.size+8)*scale;
 const canvas=createCanvas(size,size),ctx=canvas.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,size,size);ctx.fillStyle='#000000';
 for(let y=0;y<qr.modules.size;y++)for(let x=0;x<qr.modules.size;x++)if(qr.modules.get(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
 snapshot={...snapshot,doc:createDocument({w:size,h:size,ref:'PRIVATE QR'}),source:canvas as unknown as CanvasImageSource};
}
function decoderWorker(){
 class LocalWorker {onmessage:any;onerror:any;terminate=vi.fn();postMessage(raster:any){queueMicrotask(()=>this.onmessage({data:{ok:true,result:decodeQrPixels(raster)}}));}}
 vi.stubGlobal('Worker',LocalWorker);
}
it.each(['https://example.invalid/SYNTH','javascript:alert("SYNTH")','<script>SYNTH</script>'])('renders QR payload inert and copies explicitly: %s',async payload=>{
 qrFixture(payload);decoderWorker();const open=vi.fn(),writeText=vi.fn().mockResolvedValue(undefined);vi.stubGlobal('open',open);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 await mount();await click('Lire le QR code');expect(host.querySelector('[aria-label="Contenu QR"]')?.textContent).toBe(payload);
 expect(host.querySelector('a,script')).toBeNull();expect(open).not.toHaveBeenCalled();expect(writeText).not.toHaveBeenCalled();
 await click('Copier le contenu QR');expect(writeText).toHaveBeenCalledWith(payload);expect(native.invoke).toHaveBeenCalledTimes(1);
});
it('shows actual binary bytes in hex with explicit hex-only copy, not fake text',async()=>{
 qrFixture([{data:Uint8Array.of(0,255,128),mode:'byte'}]);decoderWorker();const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 await mount();await click('Lire le QR code');expect(host.textContent).toContain('QR binaire · 3 octets');expect(host.querySelector('[aria-label="Contenu QR"]')?.textContent).toBe('00 ff 80');
 await click('Copier les octets QR (hex)');expect(writeText).toHaveBeenCalledWith('00 ff 80');
});
it('shows absent QR, worker unavailable and opaque refusal without fallback',async()=>{
 decoderWorker();await readQrFinalDocument(snapshot.doc,snapshot.source,snapshot.colors,()=>undefined);await mount();await click('Lire le QR code');expect(host.textContent).toContain('Aucun QR code détecté');
 vi.stubGlobal('Worker',undefined);await click('Lire le QR code');expect(host.textContent).toContain('Worker QR indisponible');
 (snapshot.source as unknown as Canvas).getContext('2d').clearRect(0,0,1,1);await click('Lire le QR code');expect(host.textContent).toContain('opaque');expect(native.invoke).toHaveBeenCalledTimes(1);
});
it('ignores stale QR replies on document/language changes and keeps busy until worker finishes',async()=>{
 let worker:any;class HeldWorker {onmessage:any;postMessage(){}terminate(){}constructor(){worker=this;}}vi.stubGlobal('Worker',HeldWorker);
 await mount();await click('Lire le QR code');expect(button('Lire le QR code').disabled).toBe(true);
 await click('Français · fr-FR');snapshot={...snapshot,doc:{...snapshot.doc}};await mount();
 await act(async()=>worker.onmessage({data:{ok:true,result:{kind:'text',text:'PRIVATE stale',bytes:new Uint8Array()}}}));
 expect(host.textContent).not.toContain('PRIVATE stale');expect(button('Lire le QR code').disabled).toBe(false);
});
it.each(['blur','pixelate'] as const)('panel IPC carries final fractional crop after secure %s, never original identifiers',async type=>{
 const ctx=(snapshot.source as unknown as Canvas).getContext('2d');ctx.fillStyle='#000000';ctx.fillText('SYNTH PRIVATE',0,20);
 const base={id:'mask',transform:IDENTITY,color:'#000000' as const,thickness:1,opacity:1,x:0,y:0,w:80,h:40};
 const annotation:Annotation=type==='blur'?{...base,type,radius:12,mode:'secure'}:{...base,type,blockSize:8,seed:42};
 snapshot={...snapshot,doc:{...snapshot.doc,annotations:[annotation],crop:{x:1.2,y:0,w:70.6,h:40}}};
 const expected=exportRaster(snapshot.doc,snapshot.source,snapshot.colors,()=>undefined);
 await mount();await click('Reconnaître le texte');const request=native.invoke.mock.calls[1][1].request;
 expect([request.w,request.h]).toEqual([69,40]);expect(Object.keys(request).sort()).toEqual(['h','language','rgba','w']);
 expect(Uint8Array.from(atob(request.rgba),c=>c.charCodeAt(0))).toEqual(new Uint8Array(expected.rgba));expect(JSON.stringify(request)).not.toContain('PRIVATE');
});
it('late font readiness cannot dispatch recognition after document replacement',async()=>{
 const fonts=deferred<void>();Object.defineProperty(document,'fonts',{configurable:true,value:{ready:fonts.promise}});
 try{await mount();await click('Reconnaître le texte');snapshot={...snapshot,doc:{...snapshot.doc}};await mount();await act(async()=>fonts.resolve());expect(native.invoke).toHaveBeenCalledTimes(1);}
 finally{Object.defineProperty(document,'fonts',{configurable:true,value:undefined});}
});
