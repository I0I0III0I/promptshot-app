// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {LayoutPresets} from './LayoutPresets';
import {createLayoutPresetStore} from './layoutPresetStore';
const b={version:1 as const,padding:17,ratio:'4:3' as const,alignment:'left' as const,fill:{type:'preset' as const,id:'noir' as const}};
it('saves, lists, explicitly applies, renames, restores selection and deletes through real DS controls',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const data=new Map<string,string>();const store=createLayoutPresetStore({getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v);}},async f=>f(),()=> 'layout-ui');
 const host=document.createElement('div');document.body.append(host);let root=createRoot(host);const change=vi.fn();
 const render=()=>root.render(<LayoutPresets value={b} onChange={change} busy={false} store={store}/>);
 const button=(s:string)=>host.querySelector<HTMLButtonElement>(`[aria-label="${s}"]`)??Array.from(host.querySelectorAll('button')).find(el=>el.textContent===s)!;
 const chooser=()=>host.querySelector<HTMLButtonElement>('[data-layout-chooser]')!;
 const type=async(s:string)=>act(async()=>{const input=host.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,s);input.dispatchEvent(new Event('input',{bubbles:true}));});
 try{await act(async()=>render());expect(host.textContent).toContain('Aucun préréglage enregistré');expect(host.querySelector('input')!.value).toBe('');
 await type('Personnel');await act(async()=>button('Enregistrer le préréglage').click());expect(store.read().entries[0].background).toEqual(b);expect(change).not.toHaveBeenCalled();
 await act(async()=>button('Appliquer le préréglage').click());expect(change).toHaveBeenCalledWith(b);
 await type('Renommé');await act(async()=>button('Renommer le préréglage').click());expect(store.read().entries[0].name).toBe('Renommé');
 const other=createLayoutPresetStore({getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v);}},async f=>f(),()=> 'layout-other');await other.save('Autre',b);
 await act(async()=>{window.dispatchEvent(new StorageEvent('storage',{key:'promptshot.preferences.background-layouts.v1'}));});expect(chooser().textContent).toBe('Autre');expect(chooser().getAttribute('aria-label')).toBe('Choisir un préréglage : Autre');
 await act(async()=>chooser().click());expect(host.querySelector('[role=menu]')).not.toBeNull();await act(async()=>button('Renommé').click());expect(store.read().selectedId).toBe('layout-ui');await other.remove('layout-other');
 await act(async()=>root.unmount());root=createRoot(host);await act(async()=>render());expect(chooser().textContent).toBe('Renommé');
 await act(async()=>store.remove('layout-ui'));await act(async()=>button('Appliquer le préréglage').click());expect(host.textContent).toContain('indisponible');expect(change).toHaveBeenCalledTimes(1);
 await act(async()=>button('Actualiser les préréglages').click());await type('Nouveau');await act(async()=>button('Enregistrer le préréglage').click());await act(async()=>button('Supprimer le préréglage').click());expect(store.read().entries).toEqual([]);
 }finally{await act(async()=>root.unmount());host.remove();}
});
