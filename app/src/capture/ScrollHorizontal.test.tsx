// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native=vi.hoisted(()=>({invoke:vi.fn(),listen:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:native.listen}));
let host:HTMLDivElement,root:Root;
const listeners=new Map<string,(e:any)=>void>();
const mon={index:0,name:'SYNTH',primary:true,x:-1920,y:-1080,w:1920,h:1080,scale:1};
const send=async(name:string,payload:unknown)=>act(async()=>listeners.get(name)?.({payload}));
const button=(text:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!;
beforeEach(async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.stubGlobal('requestAnimationFrame',()=>0);
 native.invoke.mockReset();native.listen.mockReset();listeners.clear();
 native.invoke.mockImplementation(async cmd=>cmd==='overlay_monitor'?mon:undefined);
 native.listen.mockImplementation(async(name,fn)=>{listeners.set(name,fn);return()=>listeners.delete(name);});
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
 await act(async()=>root.render(<Overlay index={0}/>));
 await send('capture-start',{sessionId:'42',mode:'area',active:0,allInOne:true,showMagnifier:false});
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
it('selects horizontal before dispatch and keeps the admitted axis immutable in the live HUD',async()=>{
 await act(async()=>button('Défilement').click());
 expect(host.querySelector('[aria-label="Axe de défilement"]')).not.toBeNull();
 await act(async()=>button('Horizontal').click());
 await act(async()=>button('Capturer').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_start',{sessionId:'42',index:0,rect:{x:-1600,y:-900,w:1280,h:720},axis:'horizontal'});
 // The native event, not a late start reply/local draft, is authoritative.
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0',axis:'horizontal'});
 expect(host.querySelector('[role="toolbar"]')?.getAttribute('title')).toContain('Défilement horizontal');
 expect(host.querySelector('[role="toolbar"]')?.getAttribute('title')).toContain('vers la droite');
 expect(host.querySelector('[aria-label="Axe de défilement"]')).toBeNull();
 await act(async()=>button('Commencer').click());
 await send('scroll-progress',{sessionId:'42',status:'first'});
 expect(host.textContent).toContain('vers la droite');
 await send('scroll-progress',{sessionId:'42',status:'no_motion'});
 expect(host.textContent).toContain('fin non certaine');
 expect(button('Arrêter').disabled).toBe(false);
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 await act(async()=>button('Arrêter').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_stop',{sessionId:'42'});
 expect(native.invoke.mock.calls.some(([c])=>c==='finish_area')).toBe(false);
});
it('uses an explicit vertical default without changing the legacy vertical wire payload',async()=>{
 await act(async()=>button('Défilement').click());
 expect(button('Vertical').getAttribute('aria-checked')).toBe('true');
 await act(async()=>button('Capturer').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_start',{sessionId:'42',index:0,rect:{x:-1600,y:-900,w:1280,h:720}});
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0',axis:'vertical'});
 expect(host.querySelector('[role="toolbar"]')?.getAttribute('title')).toContain('Défilement vertical');
 expect(host.querySelector('[role="toolbar"]')?.getAttribute('title')).toContain('vers le bas');
});
it('cancels horizontal acquisition and ignores stale axis/terminal/progress events after retrigger',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0',axis:'horizontal'});
 await send('scroll-progress',{sessionId:'42',status:'finishing'});
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
 expect(native.invoke).toHaveBeenCalledWith('scroll_cancel',{sessionId:'42'});
 await send('capture-start',{sessionId:'43',mode:'area',active:0,allInOne:true});
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0',axis:'horizontal'});
 await send('scroll-ended',{sessionId:'42'});
 await send('scroll-progress',{sessionId:'42',status:'error',error:'obsolete'});
 expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
 expect(host.textContent).not.toContain('obsolete');
 await act(async()=>button('Défilement').click());
 expect(button('Vertical').getAttribute('aria-checked')).toBe('true');
});
