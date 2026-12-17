import {expect,it,vi,afterEach} from 'vitest';
const {writeFileSync,mkdirSync,readFileSync}=await vi.importActual<{
 writeFileSync(path:URL,data:Uint8Array):void;mkdirSync(path:URL,options:{recursive:boolean}):void;readFileSync(path:URL,encoding:'utf8'):string;
}>('node:fs');
import {IDENTITY,type Annotation} from './model/types';
afterEach(()=>vi.unstubAllGlobals());
import {createCanvas,type Canvas} from '@napi-rs/canvas';
const {createRequire}=await vi.importActual<{createRequire(url:string):(name:string)=>any}>('node:module');
import {readQrFinalDocument,decodeQrInWorker} from './qr';
import {decodeQrPixels} from './qr.worker';
import {createDocument} from './model/ops';
const require=createRequire(import.meta.url);
const QRCode=require('qrcode'); // Independent MIT encoder, never the decoder under test.
const colors={light:'#FFFFFF',dark:'#000000'};
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
function fixture(text:string|{data:Uint8Array;mode:'byte'}[]){
 const qr=QRCode.create(text,{errorCorrectionLevel:'M'}),scale=6,size=(qr.modules.size+8)*scale;
 const canvas=createCanvas(size,size),ctx=canvas.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,size,size);ctx.fillStyle='#000000';
 for(let y=0;y<qr.modules.size;y++)for(let x=0;x<qr.modules.size;x++)if(qr.modules.get(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
 return canvas;
}
it('decodes a genuinely encoded accented SYNTH message from final export pixels',async()=>{
 const message='SYNTH été français — déjà Noël',source=fixture(message);save('accented',source);
 const result=await readQrFinalDocument(createDocument({w:source.width,h:source.height,ref:'PRIVATE'}),source as unknown as CanvasImageSource,colors,()=>undefined,{create:factory,execute:async raster=>decodeQrPixels(raster)});
 expect(result).toMatchObject({kind:'text',text:message});
});
function pixels(canvas:Canvas){return {w:canvas.width,h:canvas.height,rgba:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data};}
it('preserves non-UTF8 QR bytes as binary, not misleading empty text',()=>{
 const bytes=Uint8Array.of(0,255,254,128,1,2,3),source=fixture([{data:bytes,mode:'byte'}]);save('binary',source);
 expect(decodeQrPixels(pixels(source))).toEqual({kind:'binary',bytes});
});
it('returns control-bearing UTF8 as binary, never executable/displayable text',()=>{
 const bytes=new TextEncoder().encode('SYNTH\u0000not text');
 expect(decodeQrPixels(pixels(fixture([{data:bytes,mode:'byte'}])))).toEqual({kind:'binary',bytes});
});
const execute=async(raster:Parameters<typeof decodeQrPixels>[0])=>decodeQrPixels(raster);
function save(name:string,canvas:Canvas){const path=new URL('../../tests/out/v2-qr/fixtures/',import.meta.url);mkdirSync(path,{recursive:true});writeFileSync(new URL(name+'.png',path),canvas.toBuffer('image/png'));}
async function read(source:Canvas,changes:Partial<ReturnType<typeof createDocument>>={}){
 return readQrFinalDocument({...createDocument({w:source.width,h:source.height,ref:'PRIVATE ORIGINAL NEVER SENT'}),...changes},source as unknown as CanvasImageSource,colors,()=>undefined,{create:factory,execute});
}
it.each(['SYNTH plain text','https://example.invalid/SYNTH?q=été','javascript:alert("SYNTH")','<script>SYNTH</script>'])('returns inert exact text: %s',async message=>{
 const source=fixture(message);const index=['SYNTH plain text','https://example.invalid/SYNTH?q=été','javascript:alert("SYNTH")','<script>SYNTH</script>'].indexOf(message);save('text-'+index,source);
 expect(await read(source)).toMatchObject({kind:'text',text:message});
});
it.each([0,90,180,270])('decodes real QR after document rotation %s',async degrees=>{
 const source=fixture('SYNTH rotation été'),s=source.width;
 const transform=degrees===0?IDENTITY:degrees===90?[0,1,-1,0,s,0] as const:degrees===180?[-1,0,0,-1,s,s] as const:[0,-1,1,0,0,s] as const;
 expect(await read(source,{image:{w:s,h:s,ref:'PRIVATE',transform}})).toMatchObject({kind:'text',text:'SYNTH rotation été'});
});
it('does not resurrect a QR outside an inward fractional crop',async()=>{
 const source=fixture('SYNTH cropped private');save('crop-original',source);
 expect(await read(source,{crop:{x:0.2,y:0.2,w:18.6,h:18.6}})).toEqual({kind:'absent'});
});
it('decodes retained QR after crop, not excluded neighboring original',async()=>{
 const secret=fixture('SYNTH secret'),allowed=fixture('SYNTH allowed');
 const source=createCanvas(secret.width+allowed.width,Math.max(secret.height,allowed.height)),ctx=source.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,source.width,source.height);ctx.drawImage(secret,0,0);ctx.drawImage(allowed,secret.width,0);save('two-synth-qr',source);
 expect(await read(source,{crop:{x:secret.width,y:0,w:allowed.width,h:allowed.height}})).toMatchObject({kind:'text',text:'SYNTH allowed'});
});
it.each(['blur','pixelate'] as const)('secure %s removes QR and sends only final export pixels',async type=>{
 const source=fixture('SYNTH secret masked'),s=source.width;
 const mask={id:'mask',transform:IDENTITY,color:'#000000' as const,thickness:1,opacity:0.1,x:0,y:0,w:s,h:s};
 const annotation:Annotation=type==='blur'?{...mask,type,radius:12,mode:'secure'}:{...mask,type,blockSize:12,seed:42};
 expect(await read(source)).toMatchObject({kind:'text',text:'SYNTH secret masked'});
 expect(await read(source,{annotations:[annotation]})).toEqual({kind:'absent'});
});
it('returns absent on blank/corrupted QR without fallback',async()=>{
 const blank=createCanvas(240,240);blank.getContext('2d').fillStyle='#FFFFFF';blank.getContext('2d').fillRect(0,0,240,240);save('absent',blank);expect(await read(blank)).toEqual({kind:'absent'});
 const broken=fixture('SYNTH corrupted'),ctx=broken.getContext('2d');ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,broken.width,broken.height*0.75);save('corrupted',broken);expect(await read(broken)).toEqual({kind:'absent'});
});
it('decoder executes with network/URL/IPC APIs forbidden and sources contain no network calls',async()=>{
 const forbidden=vi.fn(()=>{throw new Error('Network forbidden');});for(const name of ['fetch','XMLHttpRequest','WebSocket','EventSource','open'])vi.stubGlobal(name,forbidden);
 expect(await read(fixture('https://example.invalid/SYNTH'))).toMatchObject({kind:'text',text:'https://example.invalid/SYNTH'});expect(forbidden).not.toHaveBeenCalled();
 for(const file of ['qr.ts','qr.worker.ts','qrLimits.ts'])expect(readFileSync(new URL(file,import.meta.url),'utf8')).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|nativeInvoke|invoke|eval)\s*\(|window\.open\s*\(/);
});

it.each([0,0.5,NaN,Infinity,4097,-1,Number.MAX_SAFE_INTEGER])('rejects bad dimensions %s BEFORE any compositor allocation',async w=>{
 const allocate=vi.fn(factory),source=fixture('SYNTH');
 await expect(readQrFinalDocument({...createDocument({w:1,h:1,ref:'PRIVATE'}),w},source as unknown as CanvasImageSource,colors,()=>undefined,{create:allocate,execute})).rejects.toThrow(/dimensions/i);
 expect(allocate).not.toHaveBeenCalled();
});
it('rejects excessive FULL raster even when the requested crop is tiny',async()=>{
 const allocate=vi.fn(factory),source=fixture('SYNTH');
 const doc={...createDocument({w:4096,h:4096,ref:'PRIVATE'}),crop:{x:0,y:0,w:100,h:100}};
 await expect(readQrFinalDocument(doc,source as unknown as CanvasImageSource,colors,()=>undefined,{create:allocate,execute})).rejects.toThrow(/dimensions/i);
 expect(allocate).not.toHaveBeenCalled();
});
it.each([0,128,254])('rejects alpha %s before decoding, same fail-closed policy as OCR',async alpha=>{
 const rgba=new Uint8ClampedArray([255,0,255,alpha]);
 expect(()=>decodeQrPixels({w:1,h:1,rgba})).toThrow(/opaque/i);
 const source=createCanvas(1,1),spy=vi.fn(execute);
 source.getContext('2d').putImageData(new (require('@napi-rs/canvas').ImageData)(rgba,1,1),0,0);
 await expect(readQrFinalDocument(createDocument({w:1,h:1,ref:'PRIVATE'}),source as unknown as CanvasImageSource,colors,()=>undefined,{create:factory,execute:spy})).rejects.toThrow(/opaque/i);
 expect(spy).not.toHaveBeenCalled();
});
it('validates pixel shape/length before decoder allocation',()=>{
 expect(()=>decodeQrPixels({w:2,h:2,rgba:new Uint8ClampedArray(4)})).toThrow(/pixels/i);
 expect(()=>decodeQrPixels({w:NaN,h:1,rgba:new Uint8ClampedArray(4)})).toThrow(/dimensions/i);
});
it('fails closed if workers are unavailable instead of decoding on UI',async()=>{
 vi.stubGlobal('Worker',undefined);
 await expect(decodeQrInWorker(pixels(fixture('SYNTH')))).rejects.toThrow(/worker/i);
});
it('transfers only pixels and always terminates the worker on a reply',async()=>{
 let owned:any;
 class FakeWorker {onmessage:any;onerror:any;onmessageerror:any;terminate=vi.fn();postMessage=vi.fn((raster,transfer)=>{
  expect(Object.keys(raster).sort()).toEqual(['h','rgba','w']);expect(transfer).toEqual([raster.rgba.buffer]);
  queueMicrotask(()=>this.onmessage({data:{ok:true,result:decodeQrPixels(raster)}}));
 });constructor(){owned=this;}}
 vi.stubGlobal('Worker',FakeWorker);
 expect(await decodeQrInWorker(pixels(fixture('SYNTH worker')))).toMatchObject({kind:'text',text:'SYNTH worker'});
 expect(owned.terminate).toHaveBeenCalledTimes(1);
});
it('runs the exact production worker in a real isolated thread with network forbidden',async()=>{
 const esbuild=require('esbuild'),threads=require('node:worker_threads');
 const bundle=esbuild.buildSync({entryPoints:[new URL('qr.worker.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],bundle:true,write:false,format:'iife',platform:'browser'}).outputFiles[0].text;
 const bootstrap=`const {parentPort}=require('node:worker_threads');globalThis.self=globalThis;globalThis.importScripts=()=>{};globalThis.postMessage=message=>parentPort.postMessage(message);for(const key of ['fetch','XMLHttpRequest','WebSocket','EventSource','open'])globalThis[key]=()=>{throw new Error('network forbidden')};${bundle};parentPort.on('message',data=>self.onmessage({data}));`;
 let worker:any,terminated=false;
 class ThreadWorker {
  onmessage:any;onerror:any;onmessageerror:any;
  constructor(){worker=new threads.Worker(bootstrap,{eval:true});worker.on('message',(data:any)=>this.onmessage?.({data}));worker.on('error',(error:any)=>this.onerror?.(error));}
  postMessage(data:unknown,_transfer:unknown){
   // napi canvas external ArrayBuffers are non-transferable in Node; browser ImageData is transferable.
   const input=data as {w:number;h:number;rgba:Uint8ClampedArray};const rgba=new Uint8ClampedArray(input.rgba);
   worker.postMessage({...input,rgba},[rgba.buffer]);
  }
  terminate(){terminated=true;return worker.terminate();}
 }
 vi.stubGlobal('Worker',ThreadWorker);
 const source=fixture('SYNTH thread été https://example.invalid'),s=source.width;
 const result=await readQrFinalDocument(createDocument({w:s,h:s,ref:'NEVER SERIALIZED'}),source as unknown as CanvasImageSource,colors,()=>undefined,{create:factory});
 expect(result).toMatchObject({kind:'text',text:'SYNTH thread été https://example.invalid'});expect(terminated).toBe(true);
});
it.each(['error','messageerror','throw','construct','negative'] as const)('releases worker slot after %s, without fallback',async failure=>{
 let terminations=0;
 class BrokenWorker {
  onmessage:any;onerror:any;onmessageerror:any;
  constructor(){if(failure==='construct')throw new Error('SYNTH');}
  postMessage(){if(failure==='throw')throw new Error('SYNTH');queueMicrotask(()=>failure==='error'?this.onerror({}):failure==='messageerror'?this.onmessageerror({}):this.onmessage({data:{ok:false}}));}
  terminate(){terminations++;}
 }
 vi.stubGlobal('Worker',BrokenWorker);
 await expect(decodeQrInWorker(pixels(fixture('SYNTH')))).rejects.toThrow(/QR/);
 await expect(decodeQrInWorker(pixels(fixture('SYNTH')))).rejects.not.toThrow(/occupé/);
 expect(terminations).toBe(failure==='construct'?0:2);
});
it('ignores duplicate late worker replies after settlement',async()=>{
 let owned:any;
 class DuplicateWorker {onmessage:any;onerror:any;onmessageerror:any;terminate=vi.fn();constructor(){owned=this;}postMessage(){queueMicrotask(()=>{this.onmessage({data:{ok:true,result:{kind:'absent'}}});this.onmessage({data:{ok:true,result:{kind:'absent'}}});});}}
 vi.stubGlobal('Worker',DuplicateWorker);expect(await decodeQrInWorker(pixels(fixture('SYNTH')))).toEqual({kind:'absent'});expect(owned.terminate).toHaveBeenCalledTimes(1);
});
it('bounds concurrent workers before rendering another document',async()=>{
 class PendingWorker {postMessage(){} terminate(){} }
 vi.stubGlobal('Worker',PendingWorker);vi.useFakeTimers();
 try {
  const first=decodeQrInWorker(pixels(fixture('SYNTH')));const firstError=expect(first).rejects.toThrow(/délai/i);
  const source=fixture('SYNTH'),allocate=vi.fn(factory);
  await expect(readQrFinalDocument(createDocument({w:source.width,h:source.height,ref:'PRIVATE'}),source as unknown as CanvasImageSource,colors,()=>undefined,{create:allocate})).rejects.toThrow(/occupé/i);
  expect(allocate).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(10_001);await firstError;
 } finally {vi.useRealTimers();}
});
