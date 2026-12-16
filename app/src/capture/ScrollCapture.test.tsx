// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native=vi.hoisted(()=>({invoke:vi.fn(),listen:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:native.listen}));
let host:HTMLDivElement,root:Root; const listeners=new Map<string,(e:any)=>void>();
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
it('selects physical content then hands off to an automatic native live HUD, not finish_area',async()=>{
 await act(async()=>button('Défilement').click());
 await act(async()=>button('Capturer').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_start',{sessionId:'42',index:0,rect:{x:-1600,y:-900,w:1280,h:720}});
 expect(native.invoke.mock.calls.some(([c])=>c==='finish_area')).toBe(false);
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 expect(host.querySelector('[role="toolbar"]')?.getAttribute('title')).toContain('automatique');
 expect(host.textContent).toContain('molette');
 expect(button('Acquérir la vue')).toBeUndefined();
 expect(button('Arrêter')).toBeUndefined();
 expect(button('Commencer').disabled).toBe(false);
 expect(native.invoke.mock.calls.some(([c])=>c==='scroll_begin')).toBe(false);
 // One read-only status replay after subscription, never per frame.
 expect(native.invoke.mock.calls.filter(([c])=>c==='scroll_step')).toHaveLength(1);
 await send('scroll-progress',{sessionId:'old',status:'moved'});
 expect(button('Arrêter')).toBeUndefined();
 await act(async()=>button('Commencer').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_begin',{sessionId:'42'});
 expect(host.querySelectorAll('button')).toHaveLength(2);
 expect(button('Arrêter').disabled).toBe(false);
 await send('scroll-progress',{sessionId:'42',status:'no_motion'});
 expect(host.textContent).toContain('fin non certaine');
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 await act(async()=>button('Arrêter').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_stop',{sessionId:'42'});
 await send('scroll-ended',{sessionId:'42'});expect(host.textContent).toBe('');
});
it('can cancel pending acquisition and ignores all late events after retrigger',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 await send('scroll-progress',{sessionId:'42',status:'finishing'});
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
 expect(native.invoke).toHaveBeenCalledWith('scroll_cancel',{sessionId:'42'});
 await send('capture-start',{sessionId:'43',mode:'area',active:0,allInOne:true});
 await send('scroll-ended',{sessionId:'42'});
 await send('scroll-progress',{sessionId:'42',status:'error',error:'obsolete'});
 expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
 expect(host.textContent).not.toContain('obsolete');
});
it('shows native refusal and does not enable publication of an ambiguous prefix',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 await send('scroll-progress',{sessionId:'42',status:'error',error:'Chevauchement ambigu'});
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('ambigu');
 expect(button('Arrêter').disabled).toBe(true);
 expect(button('Annuler').disabled).toBe(false);
});

it('does not re-enable stopping on automatic progress while finishing; cancel stays available',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 await act(async()=>button('Arrêter').click());
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 expect(button('Arrêter').disabled).toBe(true);
 expect(button('Annuler').disabled).toBe(false);
 await act(async()=>button('Annuler').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_cancel',{sessionId:'42'});
});
it('subscribes before replaying native state and preserves an error received from that replay',async()=>{
 native.invoke.mockImplementation(async cmd=>{
   if(cmd==='scroll_step')listeners.get('scroll-progress')?.({payload:{sessionId:'42',status:'error',error:'retained native refusal'}});
   return mon;
 });
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('retained native refusal');
 expect(button('Commencer').disabled).toBe(true);
});
