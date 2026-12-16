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
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Auto Balance"]')!.click());
  expect(history.present.background?.autoBalance).toBe(true);expect(history.present.background?.alignment).toBe('bottom-right');
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Ombre de présentation"]')!.click());
  expect(history.present.presentationShadow).toBe(true);
  await act(async()=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Haut gauche')!.click());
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
 expect(host.querySelectorAll('[aria-label="Alignement du fond"] button')).toHaveLength(9);
 await act(async()=>host.querySelector<HTMLButtonElement>('[data-background-preset="halo"]')!.click());
 expect(change).toHaveBeenLastCalledWith({...DEFAULT_BACKGROUND,fill:{type:'preset',id:'halo'}});
 const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!;
 await act(async()=>button('9:16').click());expect(change.mock.lastCall![0].ratio).toBe('9:16');
 await act(async()=>button('Bas droite').click());expect(change.mock.lastCall![0].alignment).toBe('bottom-right');
 await act(async()=>button('Appliquer').click());expect(change).toHaveBeenLastCalledWith(DEFAULT_BACKGROUND);expect(close).toHaveBeenCalled();
 await act(async()=>button('Retirer le fond').click());expect(change).toHaveBeenLastCalledWith(undefined);
 expect(host.textContent).toContain('Auto Balance');expect(host.querySelector('input[type=file]')?.getAttribute('accept')).toBe('image/png,image/jpeg');
 expect(button('Ajouter image personnelle')).toBeTruthy();
 expect((host.querySelector('input[type=file]') as HTMLInputElement).hidden).toBe(true);
 expect(host.textContent).not.toMatch(/Préférences locales|Contenu conservé à 1:1/);
 expect(host.textContent!.indexOf('Préréglages personnels')).toBeGreaterThan(host.textContent!.indexOf('Format et placement'));
 }finally{await act(async()=>root.unmount());host.remove();}
});
