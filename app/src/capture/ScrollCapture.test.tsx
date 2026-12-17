// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
import { drawDefault } from './aioTestKit';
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
// C5 : plus de bouton « Commencer » : l'écoute démarre seule, la capture part au premier cran de molette.
// Avant : Commencer/Arrêter et aucun scroll_begin automatique. Désormais : Terminer (↵) + Annuler, aperçu et taille cumulée.
it('selects physical content then hands off to an automatic native live HUD, not finish_area',async()=>{
 await drawDefault(host,mon,1);
 await act(async()=>button('Défilante').click());
 await act(async()=>button('Capturer').click());
 expect(native.invoke).toHaveBeenCalledWith('scroll_start',{sessionId:'42',index:0,rect:{x:-1600,y:-900,w:1280,h:720}});
 expect(native.invoke.mock.calls.some(([c])=>c==='finish_area')).toBe(false);
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 expect(host.querySelector('[role="toolbar"]')?.getAttribute('data-tip')).toContain('automatique');
 expect(button('Commencer')).toBeUndefined();
 expect(button('Arrêter')).toBeUndefined();
 // One read-only status replay after subscription, then immediate listening (no per-frame IPC).
 expect(native.invoke.mock.calls.filter(([c])=>c==='scroll_step')).toHaveLength(1);
 expect(native.invoke).toHaveBeenCalledWith('scroll_begin',{sessionId:'42'});
 expect(native.invoke.mock.calls.filter(([c])=>c==='scroll_begin')).toHaveLength(1);
 expect(host.textContent).toContain('premier cran');
 expect(button('Terminer').disabled).toBe(true); // rien d'acquis : rien à terminer
 await send('scroll-progress',{sessionId:'old',status:'moved'});
 expect(button('Terminer').disabled).toBe(true);
 await send('scroll-progress',{sessionId:'42',status:'moved',view:{extent:[1280,2160],preview:{src:'data:image/png;base64,AAAA',w:176,h:297}}});
 expect(button('Terminer').disabled).toBe(false);
 expect(host.querySelector('[data-testid="scroll-size"]')?.textContent).toBe(`${(1280).toLocaleString('fr-FR')} × ${(2160).toLocaleString('fr-FR')} px`);
 expect(host.querySelector<HTMLImageElement>('[data-testid="scroll-preview"] img')?.getAttribute('src')).toContain('data:image/png');
 await send('scroll-progress',{sessionId:'42',status:'no_motion'});
 expect(host.textContent).toContain('Aucun défilement détecté');
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'})));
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
 // X1 : phrase actionnable au lieu du message natif.
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('plus lentement');
 expect(button('Terminer').disabled).toBe(true);
 expect(button('Annuler').disabled).toBe(false);
});

it('does not re-enable stopping on automatic progress while finishing; cancel stays available',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 await act(async()=>button('Terminer').click());
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 expect(button('Terminer').disabled).toBe(true);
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
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('a échoué');
 expect(button('Terminer').disabled).toBe(true);
});
// C5 : barre compacte (72 px) : le message d'erreur s'affiche en entier, Terminer (sans effet) lui cède la place.
it('compact bar shows the whole, short error with every instruction and no native tooltip',async()=>{
 const tall=window.innerHeight;
 Object.defineProperty(window,'innerHeight',{value:72,configurable:true});
 try{
  await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
  await send('scroll-progress',{sessionId:'42',status:'moved'});
  await send('scroll-progress',{sessionId:'42',status:'error',error:'Chevauchement ambigu'});
  expect(host.querySelector('.ps-scroll-hud')?.classList.contains('is-panel')).toBe(false);
  const alert=host.querySelector('[role="alert"]')!;
  expect(alert.textContent).toBe('Assemblage impossible : défilez plus lentement, sans animation à l’écran, puis recommencez.');
  expect(alert.getAttribute('title')).toBeNull();
  expect(button('Terminer')).toBeUndefined();
  expect(button('Annuler').disabled).toBe(false);
 }finally{Object.defineProperty(window,'innerHeight',{value:tall,configurable:true});}
});
// Taille maximale atteinte : l'image est gardée et publiée, sans message d'erreur.
it('keeps the image at max size: explains it, no error, Terminer no longer needed',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 await send('scroll-progress',{sessionId:'42',status:'full'});
 expect(host.querySelector('[role="status"]')?.textContent).toContain('Taille maximale atteinte');
 expect(host.querySelector('[role="alert"]')).toBeNull();
 expect(button('Terminer').disabled).toBe(true);
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'})));
 expect(native.invoke.mock.calls.some(([c])=>c==='scroll_stop')).toBe(false);
});
// Raccord perdu (défilement trop rapide, retour arrière) : récupérable, Terminer bloqué tant qu'il manque.
it('explains a lost overlap, blocks Terminer until the native core recovers, then re-enables it',async()=>{
 await send('scroll-started',{sessionId:'42',initiator:'overlay-0'});
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 expect(button('Terminer').disabled).toBe(false);
 await send('scroll-progress',{sessionId:'42',status:'lost'});
 expect(host.querySelector('[role="status"]')?.textContent).toContain('Raccord perdu : remontez un peu');
 expect(host.querySelector('[role="alert"]')).toBeNull();
 expect(button('Terminer').disabled).toBe(true);
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'})));
 expect(native.invoke.mock.calls.some(([c])=>c==='scroll_stop')).toBe(false);
 await send('scroll-progress',{sessionId:'42',status:'moved'});
 expect(host.textContent).not.toContain('Raccord perdu');
 expect(button('Terminer').disabled).toBe(false);
 expect(button('Annuler').disabled).toBe(false);
});
