// @vitest-environment jsdom
import {act} from 'react';import {createRoot} from 'react-dom/client';import {it,expect,vi} from 'vitest';import {Overlay} from './Overlay';
const bus=vi.hoisted(()=>({listeners:new Map<string,Set<(e:any)=>void>>(),invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:bus.invoke}));vi.mock('@tauri-apps/api/event',()=>({listen:async(name:string,fn:any)=>{const set=bus.listeners.get(name)??new Set();set.add(fn);bus.listeners.set(name,set);return()=>set.delete(fn);}}));
// C10 : la barre unique suit l'écran actif (avant : toujours sur le principal). C1 : rien n'est tracé à l'ouverture.
it('keeps one HUD and one rectangle on the last clicked screen, with owner-only scroll IPC',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.stubGlobal('requestAnimationFrame',()=>0);
 const mons=[{index:0,name:'primary',primary:true,x:0,y:0,w:1920,h:1080,scale:1},{index:1,name:'left',primary:false,x:-2400,y:-1200,w:2400,h:1200,scale:1.5}];
 let active=0,revision=0,snapshot:any=null;const emit=(name:string,payload:any)=>bus.listeners.get(name)?.forEach(fn=>fn({payload}));
 // Native/OS boundary double: exact product command authorization tested separately in Rust.
 bus.invoke.mockImplementation(async(cmd,args)=>{
  if(cmd==='overlay_monitor')return mons[args.index];
  if(cmd==='selection_relay'){
   if(args.sessionId!=='501')throw Error('stale');
   if(args.op==='claim'){active=args.index;snapshot=null;}
   if(args.op==='snapshot')snapshot=args.data;
   const msg={sessionId:'501',active,revision:++revision,snapshot};
   if(['claim','snapshot'].includes(args.op))emit('selection-state',msg);
   else if(args.op!=='read')emit('selection-action',{...msg,op:args.op,data:args.data});
   return msg;
  }
 });
 const hosts=mons.map(()=>{const h=document.createElement('div');document.body.append(h);return h;});const roots=hosts.map(h=>createRoot(h));
 try{
  Object.defineProperty(window,'devicePixelRatio',{value:1,configurable:true});
  await act(async()=>roots[0].render(<Overlay index={0}/>));
  Object.defineProperty(window,'devicePixelRatio',{value:1.5,configurable:true});
  await act(async()=>roots[1].render(<Overlay index={1}/>));
  await act(async()=>emit('capture-start',{mode:'area',allInOne:true,active:0,sessionId:'501',showMagnifier:false}));
  expect(document.querySelectorAll('[aria-label="Mode de capture"]')).toHaveLength(1);expect(hosts[0].querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
  expect(document.querySelectorAll('[data-testid="aio-selection"]')).toHaveLength(0);
  Object.defineProperty(window,'devicePixelRatio',{value:1.5,configurable:true});
  const surface=hosts[1].firstElementChild!;const pointer=(type:string,x:number,y:number)=>{const e=new Event(type,{bubbles:true});Object.assign(e,{button:0,pointerId:7,clientX:x,clientY:y});surface.dispatchEvent(e);};
  await act(async()=>pointer('pointerdown',10,10));await act(async()=>pointer('pointerup',110,60));
  expect(hosts[0].querySelector('[data-testid="aio-selection"]')).toBeNull();expect(hosts[1].querySelector('[data-testid="aio-selection"]')).not.toBeNull();
  expect(document.querySelectorAll('[aria-label="Mode de capture"]')).toHaveLength(1);
  expect(hosts[1].querySelector<HTMLInputElement>('.aio-dimension:first-child input')?.value).toBe('150');
  // Transfer while the old owner still holds a drag; its late pointerup is inert.
  await act(async()=>pointer('pointerdown',20,20));
  const primaryPointer=(type:string,x=30,y=30)=>{const e=new Event(type,{bubbles:true});Object.assign(e,{button:0,pointerId:8,clientX:x,clientY:y});hosts[0].firstElementChild!.dispatchEvent(e);};
  await act(async()=>primaryPointer('pointerdown'));
  await act(async()=>pointer('pointerup',800,500));
  expect(hosts[1].querySelector('[data-testid="aio-selection"]')).toBeNull();
  // C1 : le nouvel écran repart vierge ; la zone y apparaît dès qu'on y trace.
  await act(async()=>primaryPointer('pointerup',130,90));
  expect(hosts[0].querySelector('[data-testid="aio-selection"]')).not.toBeNull();
  await act(async()=>pointer('pointerdown',10,10));await act(async()=>pointer('pointerup',110,60));
  await act(async()=>emit('selection-state',{sessionId:'old',active:0,revision:99999,snapshot:null}));
  expect(hosts[0].querySelector('[data-testid="aio-selection"]')).toBeNull();
  const button=(text:string)=>[...document.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!;
  await act(async()=>button('Défilement').click());await act(async()=>button('Capturer').click());
  expect(bus.invoke).toHaveBeenCalledWith('scroll_start',{sessionId:'501',index:1,rect:{x:-2385,y:-1185,w:150,h:75}});
  await act(async()=>emit('scroll-started',{sessionId:'501',initiator:'overlay-1'}));
  expect(hosts[0].textContent).toBe('');
  expect(hosts[1].querySelector('[role="toolbar"]')?.getAttribute('title')).toContain('Défilement vertical');
  // C5 : écoute immédiate (plus de « Commencer »), seule la fenêtre initiatrice la demande.
  expect(hosts[1].textContent).toContain('premier cran');
  expect(bus.invoke.mock.calls.filter(([cmd])=>cmd==='scroll_begin')).toHaveLength(1);
 }finally{await act(async()=>roots.forEach(r=>r.unmount()));hosts.forEach(h=>h.remove());bus.listeners.clear();vi.unstubAllGlobals();}
});
