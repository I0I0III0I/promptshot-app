// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let roots: Root[], hosts: HTMLDivElement[], events: Map<string, Set<(e: {payload: any}) => void>>;
let finish: () => Promise<void>, id: number;
const emit = (name: string, payload: unknown) => { for (const fn of [...events.get(name) ?? []]) fn({payload}); };
const start = (sessionId = '11') => emit('capture-start', {sessionId, mode:'window', active:0, windows:[{hwnd:73,title:'SYNTH',x:0,y:0,w:400,h:300}]});
const button = (i: number, text: string) => [...hosts[i].querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
const usable = () => { expect(hosts[0].querySelector('fieldset')?.disabled).toBe(false); expect(hosts[1].querySelector('fieldset')).toBeNull(); expect(hosts[1].firstElementChild).not.toBeNull(); };
async function pick() {
 await act(async()=>button(0,'Transparente').click());
 await act(async()=>{const e=new Event('pointerdown',{bubbles:true});Object.assign(e,{button:0,clientX:30,clientY:30});hosts[0].querySelector('[aria-label="Capture de fenêtre"]')!.parentElement!.parentElement!.dispatchEvent(e);});
}
beforeEach(async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.stubGlobal('requestAnimationFrame',()=>0);
 roots=[];hosts=[];events=new Map();id=100;finish=async()=>{throw new Error('InvalidTarget');};
 native.invoke.mockReset();native.listen.mockReset();
 native.listen.mockImplementation(async(name,fn)=>{const s=events.get(name)??new Set();events.set(name,s);s.add(fn);return()=>s.delete(fn);});
 native.invoke.mockImplementation(async(cmd,args)=>{
  if(cmd==='selection_relay')return{sessionId:args.sessionId,active:0,revision:1,snapshot:null};
  if(cmd==='overlay_monitor')return{index:args.index,primary:args.index===0,x:0,y:0,w:800,h:600,scale:1};
  if(cmd==='reserve_window_transparent')return ++id;
  if(cmd==='finish_window_transparent')return finish();
  if(cmd==='cancel_capture' && args?.sessionId==='11') emit('capture-selection-cancelled',{sessionId:'11'});
 });
 for(let i=0;i<2;i++){const h=document.createElement('div');document.body.append(h);hosts.push(h);const r=createRoot(h);roots.push(r);await act(async()=>r.render(<Overlay index={i}/>));}
 await act(async()=>start());
});
afterEach(async()=>{await act(async()=>roots.forEach(r=>r.unmount()));hosts.forEach(h=>h.remove());vi.unstubAllGlobals();});
it('refusal before acceptance preserves both real selections and admits a fresh retry',async()=>{
 await pick();usable();expect(hosts[0].textContent).toContain('n’a pas pu être capturée');
 finish=async()=>{emit('window-transparent-started',{sessionId:'11',requestId:102,initiator:'overlay-0'});};
 await pick();expect(native.invoke).toHaveBeenCalledWith('finish_window_transparent',{requestId:102,sessionId:'11',presentationShadow:true});
 expect(hosts[1].textContent).toBe('');expect(hosts[0].querySelector('fieldset')?.disabled).toBe(true);
});
it('Fermer after refusal closes the same frozen selection on both renderers, with generation-scoped native cancellation',async()=>{
 await pick();await act(async()=>button(0,'Fermer').click());
 expect(native.invoke).toHaveBeenCalledWith('cancel_capture',{sessionId:'11'});expect(hosts.map(h=>h.textContent)).toEqual(['','']);
 expect(native.invoke.mock.calls.some(([cmd,args])=>cmd==='cancel_window_transparent'&&args.dismiss)).toBe(false);
});
it('accepted started before rejected IPC remains consumed and dismisses only its HUD',async()=>{
 finish=async()=>{emit('window-transparent-started',{sessionId:'11',requestId:101,initiator:'overlay-0'});throw new Error('accepted worker failure');};
 await pick();expect(hosts[1].textContent).toBe('');expect(hosts[0].querySelector('fieldset')?.disabled).toBe(true);
 await act(async()=>button(0,'Fermer').click());expect(native.invoke).toHaveBeenCalledWith('cancel_window_transparent',{requestId:101,dismiss:true});
 expect(native.invoke.mock.calls.some(([cmd])=>cmd==='cancel_capture')).toBe(false);
});
it.each(['capture-done','window-transparent-cancelled'])('duplicate terminal %s and late scoped errors cannot restore UI',async name=>{
 finish=async()=>{emit('window-transparent-started',{sessionId:'11',requestId:101,initiator:'overlay-0'});};
 await pick();await act(async()=>{emit(name,{requestId:101,mode:'window',transparent:true});emit('window-transparent-error',{requestId:101,error:'late'});emit(name,{requestId:101,mode:'window',transparent:true});});
 expect(hosts.map(h=>h.textContent)).toEqual(['','']);
});
it('keeps selection UI mounted if scoped native close refuses',async()=>{
 await pick();const original=native.invoke.getMockImplementation()!;
 native.invoke.mockImplementation(async(cmd,args)=>{if(cmd==='cancel_capture')throw new Error('SYNTH busy foreign job');return original(cmd,args);});
 await act(async()=>button(0,'Fermer').click());expect(hosts[0].textContent).toContain('Une autre capture est en cours');usable();
});
it('keeps consumed HUD mounted if native dismissal is still pending',async()=>{
 finish=async()=>{emit('window-transparent-started',{sessionId:'11',requestId:101,initiator:'overlay-0'});};await pick();
 await act(async()=>emit('window-transparent-error',{requestId:101,error:'SYNTH terminal'}));
 const original=native.invoke.getMockImplementation()!;
 native.invoke.mockImplementation(async(cmd,args)=>{if(cmd==='cancel_window_transparent'&&args.dismiss)throw new Error('SYNTH retirement pending');return original(cmd,args);});
 await act(async()=>button(0,'Fermer').click());expect(hosts[0].textContent).toContain('Fermeture impossible');expect(hosts[1].textContent).toBe('');
});
it('old scoped close reply cannot unmount replacement generation',async()=>{
 await pick();let done!:()=>void;const original=native.invoke.getMockImplementation()!;
 native.invoke.mockImplementation(async(cmd,args)=>cmd==='cancel_capture'?new Promise<void>(yes=>{done=yes;}):original(cmd,args));
 await act(async()=>button(0,'Fermer').click());await act(async()=>start('12'));await act(async()=>done());usable();
});
it.each(['resolve','reject'])('late accepted IPC %s cannot overwrite authoritative success',async outcome=>{
 let yes!:()=>void,no!:(e:Error)=>void;finish=()=>new Promise<void>((resolve,reject)=>{yes=resolve;no=reject;});await pick();
 await act(async()=>{emit('window-transparent-started',{sessionId:'11',requestId:101,initiator:'overlay-0'});emit('capture-done',{requestId:101,mode:'window',transparent:true});});
 await act(async()=>outcome==='resolve'?yes():no(new Error('stale')));expect(hosts.map(h=>h.textContent)).toEqual(['','']);
});
it('ignores old generation selection-close broadcasts',async()=>{
 await act(async()=>{start('12');emit('capture-selection-cancelled',{sessionId:'11'});});usable();
});
it('cancel before dispatch refusal keeps selection retryable rather than waiting forever',async()=>{
 let reject!:(e:Error)=>void;finish=()=>new Promise((_,no)=>{reject=no;});await pick();
 await act(async()=>button(0,'Annuler').click());await act(async()=>reject(new Error('InvalidTarget')));usable();
});
