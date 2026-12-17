// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
const b=vi.hoisted(()=>({invoke:vi.fn(),receive:null as any,pending:null as any,raf:[] as FrameRequestCallback[]}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async(_c,cb)=>{b.receive=cb;return ()=>{};})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:b.invoke}));
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>({})}));
vi.mock('react-konva',async()=>{const {forwardRef,useImperativeHandle}=await import('react');const Node=forwardRef<any,any>((p,r)=>{useImperativeHandle(r,()=>({nodes:()=>{},getLayer:()=>null,findOne:()=>null}));return <>{p.children}</>;});return Object.fromEntries(['Stage','Layer','Group','Line','Circle','Text','Image','Rect','Shape','Transformer'].map(k=>[k,Node]));});
import {EditorWindow,Editor} from './Editor';
import {createOpeningTrace} from './openingTrace';
import {defaults} from '../settings/model';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();b.raf=[];});
it.each([true,false])('keeps the first assignment and RAF2 readiness with diagnostic=%s',async(diagnostic)=>{
 b.invoke.mockClear();
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 let pending!:(x:any)=>void;
 b.invoke.mockImplementation(async(c)=>c==='get_settings'?defaults():c==='editor_pending'?new Promise(r=>{pending=r;}):c==='quick_info'?{id:7,w:200,h:100}:null);
 vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{b.raf.push(cb);return b.raf.length;});
 vi.stubGlobal('ResizeObserver',class{constructor(private cb:()=>void){}observe(){this.cb();}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(800);vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(600);
 Object.defineProperties(HTMLImageElement.prototype,{decode:{configurable:true,value:async()=>{}},naturalWidth:{configurable:true,get:()=>200},naturalHeight:{configurable:true,get:()=>100}});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(new Proxy({} as any,{get:(o,k)=>o[k]??(()=>{})}));
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<EditorWindow/>));
  await act(async()=>b.receive({payload:diagnostic?{id:7,opening_trace_id:'editor-1:7'}:7}));
  await act(async()=>b.receive({payload:diagnostic?{id:9,opening_trace_id:'editor-3:9'}:9}));
  await act(async()=>pending({id:8,opening_trace_id:'editor-2:8'}));
  const ready=()=>b.invoke.mock.calls.filter(([c])=>c==='editor_ready');
  expect(ready()).toHaveLength(0);
  await act(async()=>b.raf.shift()!(0));expect(ready()).toHaveLength(0);
  await act(async()=>b.raf.shift()!(0));expect(ready()).toHaveLength(1);
  const trace=ready()[0][1].openingTrace;
  if(!diagnostic){expect(trace).toBeUndefined();return;}
  expect(trace.correlation_id).toBe('editor-1:7');expect(trace.capture_id).toBe(7);
  const names=['assignment_received','editor_render','initial_layout_commit','load_effect','image_src_assigned','decode_called','decode_resolved','source_canvas_begin','source_canvas_done','source_layout_commit','ready_effect','raf_1','raf_2'];
  for(const name of names)expect(trace.marks_ms[name],name).toBeTypeOf('number');
  for(let i=1;i<names.length;i++)expect(trace.marks_ms[names[i]]).toBeGreaterThanOrEqual(trace.marks_ms[names[i-1]]);
  // Reuse the component seam with a held decode, then change document identity.
  let decoded!:()=>void;
  Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:()=>new Promise<void>(r=>{decoded=r;})});
  const clock=vi.fn(()=>performance.now());const retained=createOpeningTrace('editor-4:7',7,clock)!;
  await act(async()=>root.render(<Editor key="replacement" id={7} openingTrace={retained}/>));
  const oldDecode=decoded;
  await act(async()=>root.render(<Editor key="replacement" id={8} openingTrace={retained}/>));
  const calls=clock.mock.calls.length;
  await act(async()=>oldDecode());
  expect(retained.snapshot(7)).toBeUndefined();expect(clock).toHaveBeenCalledTimes(calls);
 }finally{await act(async()=>root.unmount());host.remove();}
});
