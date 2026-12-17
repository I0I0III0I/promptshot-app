// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
vi.mock('./layoutPresetStore',async importOriginal=>{const actual=await importOriginal<typeof import('./layoutPresetStore')>();const data=new Map<string,string>();const store=actual.createLayoutPresetStore({getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v);}},async f=>f(),()=> 'layout-integration');return {...actual,webviewLayoutPresetStore:()=>store};});
import {BackgroundPanel,DEFAULT_BACKGROUND} from './BackgroundPanel';
import {createDocument} from './model/ops';
import {createHistory,push,undo,redo} from './model/history';
it('commits balanced/manual placement and independent shadow through existing undo/redo callbacks',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 let history=createHistory<import('./model/types').EditorDocument>({...createDocument({w:5,h:3,ref:'SYNTH'}),background:{...DEFAULT_BACKGROUND,alignment:'bottom-right' as const}});
 const render=()=>root.render(<BackgroundPanel value={history.present.background} presentationShadow={history.present.presentationShadow} onChange={background=>{history=push(history,{...history.present,background});render();}} onPresentationShadowChange={presentationShadow=>{history=push(history,{...history.present,presentationShadow});render();}} onClose={()=>{}} onImport={async()=>{}} busy={false}/>);
 try{
  await act(async()=>render());
  await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('[role=switch]')).find(b=>b.textContent==='Équilibrage auto')!.click());
  expect(history.present.background?.autoBalance).toBe(true);expect(history.present.background?.alignment).toBe('bottom-right');
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Ombre de présentation"]')!.click());
  expect(history.present.presentationShadow).toBe(true);
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Haut gauche"]')!.click());
  expect(history.present.background?.autoBalance).toBe(false);expect(history.present.presentationShadow).toBe(true);
  history=undo(history);expect(history.present.background?.autoBalance).toBe(true);
  history=redo(history);expect(history.present.background?.alignment).toBe('top-left');
  history=undo(undo(history));expect(history.present.presentationShadow).toBeUndefined();
  history=undo(history);expect(history.present.background?.autoBalance).toBeUndefined();
 }finally{await act(async()=>root.unmount());host.remove();}
});
it('uses reference presets, ratios and nine alignments with real background values and apply/clear',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const change=vi.fn(),close=vi.fn();
 try{
 await act(async()=>root.render(<BackgroundPanel value={undefined} onChange={change} onClose={close} onImport={async()=>{}} busy={false}/>));
 expect(host.querySelectorAll('[data-background-preset]')).toHaveLength(20);
 // Sans fond : aucun format, aucune marge ni alignement affichés comme choisis (finition 12).
 expect(host.querySelector('[aria-label="Ratio du fond"]')).toBeNull();
 expect(host.querySelector('[aria-label="Alignement du fond"]')).toBeNull();
 expect(host.querySelector('.ed-bg-swatch.is-on')).toBeNull();
 expect(host.textContent).toContain('Aucun fond : choisissez un arrière-plan ou une marge');
 await act(async()=>host.querySelector<HTMLButtonElement>('[data-background-preset="halo"]')!.click());
 expect(change).toHaveBeenLastCalledWith({...DEFAULT_BACKGROUND,fill:{type:'preset',id:'halo'}});
 const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!;
 await act(async()=>button('Appliquer').click());expect(change).toHaveBeenLastCalledWith(DEFAULT_BACKGROUND);expect(close).toHaveBeenCalled();
 await act(async()=>root.render(<BackgroundPanel value={DEFAULT_BACKGROUND} onChange={change} onClose={close} onImport={async()=>{}} busy={false}/>));
 expect(host.querySelectorAll('[aria-label="Alignement du fond"] button')).toHaveLength(9);
 await act(async()=>button('9:16').click());expect(change.mock.lastCall![0].ratio).toBe('9:16');
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Bas droite"]')!.click());expect(change.mock.lastCall![0].alignment).toBe('bottom-right');
 await act(async()=>button('Retirer le fond').click());expect(change).toHaveBeenLastCalledWith(undefined);
 expect(host.textContent).toContain('Équilibrage auto');expect(host.querySelector('input[type=file]')?.getAttribute('accept')).toBe('image/png,image/jpeg');
 expect(host.querySelector('[aria-label="Importer une image"]')).toBeTruthy();
 expect((host.querySelector('input[type=file]') as HTMLInputElement).hidden).toBe(true);
 expect(host.textContent).not.toMatch(/Préférences locales|Contenu conservé à 1:1/);
 const text=host.textContent!;expect(text.indexOf('Préréglage')).toBeLessThan(text.indexOf('Arrière-plans · 20'));expect(text.indexOf('Format')).toBeLessThan(text.indexOf('Alignement'));
 }finally{await act(async()=>root.unmount());host.remove();}
});
it('renders the redesigned panel: icon close, French swatch names, one primary, no technical note',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const change=vi.fn(),close=vi.fn();
 try{
 await act(async()=>root.render(<BackgroundPanel value={{...DEFAULT_BACKGROUND,padding:0,ratio:'auto'}} onChange={change} onClose={close} onImport={async()=>{}} busy={false} presentationShadow={false} onPresentationShadowChange={()=>{}}/>));
 const closeButton=host.querySelector<HTMLButtonElement>('.ed-bg-head [aria-label="Fermer l’arrière-plan"]')!;expect(closeButton.textContent).toBe('');
 await act(async()=>closeButton.click());expect(close).toHaveBeenCalledTimes(1);
 expect(host.querySelectorAll('.ps-btn--primary')).toHaveLength(1);expect(host.querySelector('.ed-bg-foot .ps-btn--primary')?.textContent).toBe('Appliquer');
 expect(host.querySelector('[data-background-preset="tide"]')?.getAttribute('aria-label')).toBe('Marée');
 expect(host.querySelector('[data-background-preset="paper"]')?.getAttribute('aria-label')).toBe('Papier');
 expect(host.querySelectorAll('.ed-bg-swatches [data-background-preset]')).toHaveLength(20);
 expect(host.textContent).not.toMatch(/À 0 px|s’annulent|Auto Balance|Tide|Ember|budget|Décodage/);
 expect(host.textContent).toContain('Ajoutez une marge pour afficher l’ombre.');
 }finally{await act(async()=>root.unmount());host.remove();}
});
it('alignment grid is a single-tab radiogroup driven by click and arrow keys',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 let value={...DEFAULT_BACKGROUND,alignment:'center' as import('./model/types').Background['alignment']};
 const change=vi.fn((next?:import('./model/types').Background)=>{value=next!;render();});
 const render=()=>root.render(<BackgroundPanel value={value} onChange={change} onClose={()=>{}} onImport={async()=>{}} busy={false}/>);
 try{
 await act(async()=>render());
 const group=host.querySelector<HTMLElement>('[role=radiogroup][aria-label="Alignement du fond"]')!;
 const cells=()=>Array.from(group.querySelectorAll<HTMLButtonElement>('[role=radio]'));
 expect(cells().map(c=>c.getAttribute('aria-label'))).toEqual(['Haut gauche','Haut','Haut droite','Gauche','Centre','Droite','Bas gauche','Bas','Bas droite']);
 expect(cells().filter(c=>c.tabIndex===0).map(c=>c.getAttribute('aria-label'))).toEqual(['Centre']);
 expect(host.querySelector('.ed-bg-align__value')?.textContent).toBe('Centre');
 await act(async()=>cells()[2].click());expect(value.alignment).toBe('top-right');
 expect(cells()[2].getAttribute('aria-checked')).toBe('true');expect(host.querySelector('.ed-bg-align__value')?.textContent).toBe('Haut droite');
 const key=async(k:string)=>act(async()=>{(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));});
 cells()[2].focus();
 await key('ArrowDown');expect(value.alignment).toBe('right');expect(document.activeElement).toBe(cells()[5]);
 await key('ArrowLeft');expect(value.alignment).toBe('center');
 await key('ArrowDown');expect(value.alignment).toBe('bottom');
 const calls=change.mock.calls.length;await key('ArrowDown');expect(change.mock.calls.length).toBe(calls);expect(value.alignment).toBe('bottom');
 await key('ArrowUp');await key('ArrowUp');await key('ArrowLeft');expect(value.alignment).toBe('top-left');expect(document.activeElement).toBe(cells()[0]);
 expect(cells().filter(c=>c.tabIndex===0)).toEqual([cells()[0]]);
 }finally{await act(async()=>root.unmount());host.remove();}
});
