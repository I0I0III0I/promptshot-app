// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {Overlay} from './Overlay';
const bus=vi.hoisted(()=>({listeners:new Map<string,Set<(e:any)=>void>>(),invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:bus.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:async(name:string,fn:any)=>{const set=bus.listeners.get(name)??new Set();set.add(fn);bus.listeners.set(name,set);return()=>set.delete(fn);}}));
// C10 : avant, la barre restait sur l'écran principal ; elle suit désormais l'écran actif (dernier cliqué), toujours unique.
it('direct Area and AIO → Window keep a single bar on the active screen and owner-only target across transfer/retrigger',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.stubGlobal('requestAnimationFrame',()=>0);
 const mons=[{index:0,name:'primary',primary:true,x:0,y:0,w:1920,h:1080,scale:1},{index:1,name:'left',primary:false,x:-2400,y:-1200,w:2400,h:1200,scale:1.5}];
 const windows=[{hwnd:11,x:0,y:0,w:500,h:500,title:'right'},{hwnd:22,x:-2400,y:-1200,w:500,h:500,title:'left'}];
 let active=0,revision=0,snapshot:any=null,id='601',admit=false;
 const emit=(name:string,payload:any)=>bus.listeners.get(name)?.forEach(fn=>fn({payload}));
 const start=(mode:string,allInOne=false)=>{snapshot=null;emit('capture-start',{mode,allInOne,active,sessionId:id,windows,showMagnifier:false});};
 bus.invoke.mockImplementation(async(cmd,args)=>{
  if(cmd==='overlay_monitor')return mons[args.index];
  if(cmd==='selection_relay'){
   if(args.sessionId!==id)throw Error('stale');
   if(args.op==='claim'){active=args.index;snapshot=null;}
   if(args.op==='snapshot')snapshot=args.data;
   const msg={sessionId:id,active,revision:++revision,snapshot};
   if(['claim','snapshot'].includes(args.op))emit('selection-state',msg);
   else if(args.op!=='read')emit('selection-action',{...msg,op:args.op,data:args.data});
   return msg;
  }
  if(cmd==='all_in_one_choose'){id='602';active=args.index;start('window');}
  // Pre-admission refusal leaves the selection usable without consuming any HUD.
  if(cmd==='reserve_window_transparent'){if(admit)return 888;throw Error('synthetic refusal');}
  if(cmd==='finish_window_transparent')emit('window-transparent-started',{sessionId:id,requestId:888,initiator:`overlay-${active}`});
  if(cmd==='cancel_capture')emit('capture-selection-cancelled',{sessionId:args.sessionId});
 });
 const hosts=mons.map(()=>{const h=document.createElement('div');document.body.append(h);return h;});const roots=hosts.map(h=>createRoot(h));
 const button=(text:string)=>[...document.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!;
 const pointer=(i:number,type:string,x:number,y:number)=>{const e=new Event(type,{bubbles:true});Object.assign(e,{button:0,pointerId:7,clientX:x,clientY:y});hosts[i].firstElementChild!.dispatchEvent(e);};
 try{
  await act(async()=>roots.forEach((r,i)=>r.render(<Overlay index={i}/>)));
  Object.defineProperty(window,'devicePixelRatio',{value:1.5,configurable:true});
  await act(async()=>start('area'));
  expect(document.querySelectorAll('[aria-label="Mode de capture"]')).toHaveLength(1);
  expect(hosts[0].querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
  Object.defineProperty(window,'devicePixelRatio',{value:1.5,configurable:true});
  await act(async()=>pointer(1,'pointerdown',10,10));await act(async()=>pointer(1,'pointerup',110,60));
  expect(document.querySelectorAll('[data-testid="aio-selection"]')).toHaveLength(1);
  expect(hosts[0].querySelector('[data-testid="aio-selection"]')).toBeNull();
  expect(document.querySelectorAll('[aria-label="Mode de capture"]')).toHaveLength(1);
  expect(hosts[1].querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
  await act(async()=>button('Capturer').click());
  // C14 : bords semi-ouverts (150 × 75 ; avant 151 × 76).
  expect(bus.invoke).toHaveBeenCalledWith('finish_area',{index:1,rect:{x:-2385,y:-1185,w:150,h:75}});
  // Real AIO choice command is doubled only at the native boundary, new generation.
  id='603';active=1;await act(async()=>start('area',true));
  await act(async()=>button('Fenêtre').click()); // C7 : bascule immédiate
  expect(bus.invoke).toHaveBeenCalledWith('all_in_one_choose',{mode:'window',index:1});
  expect(document.querySelectorAll('[aria-label="Capture de fenêtre"]')).toHaveLength(1);
  expect(hosts[1].querySelector('[aria-label="Capture de fenêtre"]')).not.toBeNull();
  await act(async()=>button('Transparente').click());
  const shadow=document.querySelector<HTMLButtonElement>('[role="switch"]')!;
  await act(async()=>shadow.click());
  await act(async()=>pointer(1,'pointermove',20,20));
  expect(document.querySelectorAll('[data-testid="window-hit"]')).toHaveLength(1);
  await act(async()=>pointer(1,'pointerdown',20,20));
  expect(bus.invoke).toHaveBeenCalledWith('reserve_window_transparent',{hwnd:22,sessionId:'602'});
  Object.defineProperty(window,'devicePixelRatio',{value:1,configurable:true});
  await act(async()=>pointer(0,'pointerdown',20,20));
  expect(document.querySelectorAll('[data-testid="window-hit"]')).toHaveLength(1);
  expect(hosts[1].querySelector('[data-testid="window-hit"]')).toBeNull();
  expect(bus.invoke).toHaveBeenCalledWith('reserve_window_transparent',{hwnd:11,sessionId:'602'});
  expect(document.querySelectorAll('[aria-label="Capture de fenêtre"]')).toHaveLength(1);
  expect(hosts[0].querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false');
  await act(async()=>emit('selection-state',{sessionId:'old',active:1,revision:99999,snapshot:null}));
  expect(hosts[0].querySelector('[data-testid="window-hit"]')).not.toBeNull();
  await act(async()=>button('Fermer').click());expect(hosts.every(h=>!h.textContent)).toBe(true);
  id='604';active=1;await act(async()=>start('window'));
  expect(document.querySelectorAll('[aria-label="Capture de fenêtre"]')).toHaveLength(1);
  expect(hosts[1].querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true');
  await act(async()=>emit('capture-selection-cancelled',{sessionId:'602'}));
  expect(document.querySelectorAll('[aria-label="Capture de fenêtre"]')).toHaveLength(1);
  // Existing terminal contract: after admission only the initiating HUD survives,
  // including when the selection owner is not the primary monitor.
  admit=true;await act(async()=>button('Transparente').click());
  await act(async()=>pointer(1,'pointerdown',20,20));
  expect(hosts[0].textContent).toBe('');
  expect(hosts[1].querySelector('[role="status"]')).not.toBeNull();
  await act(async()=>emit('window-transparent-error',{requestId:888,error:'synthetic terminal'}));
  expect(hosts[1].querySelector('[role="alert"]')?.textContent).toContain('transparence');
  await act(async()=>[...hosts[1].querySelectorAll('button')].find(b=>b.textContent?.includes('Fermer'))!.click());
  expect(bus.invoke).toHaveBeenCalledWith('cancel_window_transparent',{requestId:888,dismiss:true});
  expect(hosts.every(h=>!h.textContent)).toBe(true);
 }finally{await act(async()=>roots.forEach(r=>r.unmount()));hosts.forEach(h=>h.remove());bus.listeners.clear();vi.unstubAllGlobals();}
});
