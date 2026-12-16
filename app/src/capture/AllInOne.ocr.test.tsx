// @vitest-environment jsdom
// Real Overlay/AIO/RecognitionPanel/DS; only the native IPC/OS boundary is doubled.
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const native=vi.hoisted(()=>({invoke:vi.fn(),listen:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:native.listen}));
import {Overlay} from './Overlay';
import {drawDefault,surface as aioSurface} from './aioTestKit';
let host:HTMLDivElement,root:Root,start:(e:{payload:unknown})=>void;
const mon={index:1,name:'SYNTH OCR',primary:true,x:-2560,y:-1440,w:2560,h:1440,scale:1.5};
const clipboard=vi.fn();
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!;
async function click(text:string){await act(async()=>button(text).click());}
/** E15 language choice: DS Segmented « Langue de reconnaissance » (Français / Anglais), never a free-form fallback. */
async function chooseLanguage(label:'Français'|'Anglais'){const radio=Array.from(host.querySelectorAll<HTMLButtonElement>('[aria-label="Langue de reconnaissance"] [role="radio"]')).find(b=>b.textContent===label)!;expect(radio,label).toBeDefined();await act(async()=>radio.click());}
const ocrCalls=()=>native.invoke.mock.calls.filter(([cmd])=>cmd==='all_in_one_ocr');
async function escape(){await act(async()=>{(host.querySelector<HTMLElement>('[aria-label="Reconnaissance locale"]')??window).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});}
// C1 : écran vierge à l'ouverture ; on trace l'ancienne zone par défaut (1280 × 720 centrée).
async function open(){await act(async()=>root.render(<Overlay index={1}/>));await retrigger();await drawDefault(host,mon);}
async function retrigger(id='101'){await act(async()=>start({payload:{sessionId:id,mode:'area',active:1,allInOne:true,showMagnifier:false,showCrosshair:false}}));}
beforeEach(()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});Object.defineProperty(window,'devicePixelRatio',{value:1.5,configurable:true});vi.stubGlobal('requestAnimationFrame',()=>0);
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:clipboard}});clipboard.mockReset();clipboard.mockResolvedValue(undefined);
 native.invoke.mockReset();native.listen.mockReset();
 native.listen.mockImplementation(async(event,fn)=>{if(event==='capture-start')start=fn;return ()=>{};});
 native.invoke.mockImplementation(async(cmd,args)=>cmd==='overlay_monitor'?mon:cmd==='all_in_one_ocr_capabilities'?{available_languages:['en-US','fr-FR'],max_dimension:4096,max_pixels:16000000}:cmd==='all_in_one_ocr'?{sessionId:args.sessionId,language:args.language,text:'SYNTH English',lines:['SYNTH English']}:undefined);
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
it('blocks duplicate confirmation while capabilities are pending and exposes unavailable languages without fallback',async()=>{
 const caps=deferred<any>();native.invoke.mockImplementation(async cmd=>cmd==='overlay_monitor'?mon:cmd==='all_in_one_ocr_capabilities'?caps.promise:undefined);
 await open();await click('Texte');await act(async()=>{button('Reconnaître le texte').click();window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));});
 expect(native.invoke.mock.calls.filter(([cmd])=>cmd==='all_in_one_ocr_capabilities')).toHaveLength(1);
 // E15: capability discovery is shown as the loading skeleton, no OCR before it ends.
 expect(host.querySelector('[aria-label="Reconnaissance locale"] [role="status"]')?.textContent).toBe('Reconnaissance…');expect(ocrCalls()).toHaveLength(0);
 native.invoke.mockImplementation(async(cmd,args)=>cmd==='all_in_one_ocr'?{sessionId:args.sessionId,language:args.language,text:'Français éèàç œ',lines:[]}:mon);
 // Only French installed: recognized automatically in French (first preferred language).
 await act(async()=>caps.resolve({available_languages:['fr-FR'],max_dimension:4096,max_pixels:16000000}));
 expect(ocrCalls()).toHaveLength(1);expect(ocrCalls()[0][1]).toMatchObject({sessionId:'101',language:'fr-FR'});
 expect(host.querySelector('[aria-label="Texte reconnu"]')?.textContent).toBe('Français éèàç œ');expect(clipboard).not.toHaveBeenCalled();
 // Explicit English choice is not installed: told so, previous text hidden, no fallback request.
 await chooseLanguage('Anglais');
 expect(host.textContent).toContain('Anglais n’est pas installé sur cette machine.');expect(host.querySelector('[aria-label="Texte reconnu"]')).toBeNull();
 expect(ocrCalls()).toHaveLength(1);expect(button('Copier le texte').disabled).toBe(true);expect(clipboard).not.toHaveBeenCalled();
});
it('blocks repeated OCR and discards old language results before explicit English retry',async()=>{
 const job=deferred<any>();const original=native.invoke.getMockImplementation()!;native.invoke.mockImplementation((cmd,args)=>cmd==='all_in_one_ocr'?job.promise:original(cmd,args));
 await open();await click('Texte');await click('Reconnaître le texte');
 // Automatic French recognition is in flight; repeated confirmation (Enter) cannot start another job.
 expect(host.querySelector('[aria-label="Reconnaissance locale"] [role="status"]')?.textContent).toBe('Reconnaissance…');
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'})));
 expect(ocrCalls()).toHaveLength(1);expect(ocrCalls()[0][1]).toMatchObject({language:'fr-FR'});
 // Switching language while the French job runs: no parallel job, the late French reply is discarded.
 await chooseLanguage('Anglais');expect(ocrCalls()).toHaveLength(1);
 native.invoke.mockImplementation(async(cmd,args)=>({sessionId:args.sessionId,language:args.language,text:'English retry',lines:[]}));
 await act(async()=>job.resolve({sessionId:'101',language:'fr-FR',text:'STALE FRENCH',lines:[]}));
 expect(host.textContent).not.toContain('STALE FRENCH');
 // The lock released, recognition relaunches by itself in the chosen language.
 expect(ocrCalls()).toHaveLength(2);expect(ocrCalls()[1][1]).toMatchObject({sessionId:'101',language:'en-US'});
 expect(host.querySelector('[aria-label="Texte reconnu"]')?.textContent).toBe('English retry');expect(clipboard).not.toHaveBeenCalled();
});
it.each(['busy','language_unavailable','ocr_failed','invalid_pixels'])('shows safe %s failure with explicit retry and no clipboard or image fallback',async code=>{
 const original=native.invoke.getMockImplementation()!;native.invoke.mockImplementation((cmd,args)=>cmd==='all_in_one_ocr'?Promise.reject({code,message:'PRIVATE RAW ERROR'}):original(cmd,args));
 await open();await click('Texte');await click('Reconnaître le texte');
 expect(host.querySelector('[role="alert"]')).not.toBeNull();expect(host.textContent).not.toContain('PRIVATE RAW');expect(button('Copier le texte').disabled).toBe(true);
 expect(native.invoke.mock.calls.filter(([cmd])=>cmd==='all_in_one_ocr')).toHaveLength(1);expect(clipboard).not.toHaveBeenCalled();
});
it.each(['resolve','reject'] as const)('ignores late %s after Escape returns to editable AIO selection and after retrigger',async outcome=>{
 const job=deferred<any>();const original=native.invoke.getMockImplementation()!;native.invoke.mockImplementation((cmd,args)=>cmd==='all_in_one_ocr'?job.promise:original(cmd,args));
 await open();await click('Texte');await click('Reconnaître le texte');await escape();
 expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();expect(native.invoke.mock.calls.some(([cmd])=>cmd==='cancel_capture')).toBe(false);
 await retrigger('102');await act(async()=>outcome==='resolve'?job.resolve({sessionId:'101',language:'en-US',text:'LATE PRIVATE',lines:[]}):job.reject({code:'ocr_failed'}));
 expect(host.textContent).not.toContain('LATE PRIVATE');expect(host.querySelector('[role="alert"]')).toBeNull();
});
it.each([{sessionId:'999',language:'fr-FR'},{sessionId:'101',language:'en-US'}])('rejects foreign result metadata %j',async meta=>{
 const original=native.invoke.getMockImplementation()!;native.invoke.mockImplementation((cmd,args)=>cmd==='all_in_one_ocr'?Promise.resolve({...meta,text:'FOREIGN PRIVATE',lines:[]}):original(cmd,args));
 await open();await click('Texte');await click('Reconnaître le texte');expect(ocrCalls()).toHaveLength(1);expect(ocrCalls()[0][1]).toMatchObject({sessionId:'101',language:'fr-FR'});expect(host.textContent).not.toContain('FOREIGN PRIVATE');expect(host.querySelector('[role="alert"]')).not.toBeNull();expect(clipboard).not.toHaveBeenCalled();
});
it('does not start OCR without the exact native generation',async()=>{
 await open();await act(async()=>start({payload:{mode:'area',active:1,allInOne:true}}));await drawDefault(host,mon);await click('Texte');await click('Reconnaître le texte');
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('n’est plus active');expect(native.invoke.mock.calls.some(([cmd])=>cmd==='all_in_one_ocr')).toBe(false);
});
it.each([1,1.25,1.5,2])('selects exact half-open (C14) OCR physical pixels from real pointerup at DPR %s on a negative monitor',async dpr=>{
 Object.defineProperty(window,'devicePixelRatio',{value:dpr,configurable:true});
 await open();await click('Texte');
 const surface=aioSurface(host);
 const pointer=(type:string,x:number,y:number)=>{const event=new Event(type,{bubbles:true});Object.assign(event,{pointerId:7,button:0,clientX:x/dpr,clientY:y/dpr});surface.dispatchEvent(event);};
 await act(async()=>pointer('pointerdown',20,30));await act(async()=>pointer('pointerup',84,66));
 expect(host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!.value).toBe('64');expect(host.querySelector<HTMLInputElement>('.aio-dimension:nth-of-type(2) input')!.value).toBe('36');
 await click('Reconnaître le texte');expect(native.invoke).toHaveBeenCalledWith('all_in_one_ocr',{sessionId:'101',index:1,rect:{x:-2540,y:-1410,w:64,h:36},language:'fr-FR'});
});
it('selects Texte with physical ratio geometry and recognizes into the existing bilingual panel without image delivery or autocopy',async()=>{
 await open();expect(button('Texte')).toBeDefined();await click('Texte');await click('16:9');
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'})));
 await click('Reconnaître le texte');
 expect(native.invoke).toHaveBeenCalledWith('all_in_one_ocr',{sessionId:'101',index:1,rect:{x:-1921,y:-1080,w:1280,h:720},language:'fr-FR'});
 expect(host.querySelector('[data-testid="aio-selection"]')).not.toBeNull();
 expect(host.querySelector('[data-handle]')).toBeNull();
 expect(host.querySelector('[aria-label="Reconnaissance locale"]')?.getAttribute('style')).toContain('right: 0');
 expect(host.querySelector('[aria-label="Texte reconnu"]')?.textContent).toBe('SYNTH English');
 expect(host.querySelector('[aria-label="Langue de reconnaissance"]')).not.toBeNull();expect(clipboard).not.toHaveBeenCalled();
 expect(native.invoke.mock.calls.some(([cmd])=>['finish_area','editor_ocr','all_in_one_choose','timer_fire'].includes(cmd))).toBe(false);
 await click('Copier le texte');expect(clipboard).toHaveBeenCalledWith('SYNTH English');
 await escape();expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
 expect(native.invoke.mock.calls.some(([cmd])=>cmd==='cancel_capture')).toBe(false);
 await escape();expect(native.invoke).toHaveBeenCalledWith('cancel_capture',{sessionId:'101'});
});
