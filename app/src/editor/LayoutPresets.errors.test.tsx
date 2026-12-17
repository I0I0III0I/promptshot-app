// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {LayoutPresets} from './LayoutPresets';
import {createLayoutPresetStore,LAYOUT_PRESET_KEY} from './layoutPresetStore';
import type {Background} from './model/types';
const b:Background={version:1,padding:1,ratio:'auto',alignment:'center',fill:{type:'preset',id:'noir'}};
it.each(['corrupt','future','unavailable'])('blocks unsafe library writes in the real component: %s',async kind=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const raw=kind==='corrupt'?'{':JSON.stringify({version:kind==='future'?2:1,revision:1,selectedId:'layout-lost',entries:[{id:'layout-lost',name:'Lost',background:{...b,fill:{type:'preset',id:'missing'}}}]});
 const set=vi.fn();const store=createLayoutPresetStore({getItem:()=>raw,setItem:set},async f=>f());const host=document.createElement('div');const root=createRoot(host);
 try{await act(async()=>root.render(<LayoutPresets value={b} onChange={vi.fn()} busy={false} store={store}/>));expect(host.querySelector('[role=alert]')?.textContent).toContain(kind==='unavailable'?'indisponible':'conservées');expect(host.querySelector<HTMLButtonElement>('[aria-label="Enregistrer le préréglage"]')!.disabled).toBe(true);expect(set).not.toHaveBeenCalled();}finally{await act(async()=>root.unmount());}
});
it('explains personal image refusal without writing preference assets or changing the document',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;const set=vi.fn(),change=vi.fn();const store=createLayoutPresetStore({getItem:()=>null,setItem:set},async f=>f());const host=document.createElement('div');const root=createRoot(host);
 try{await act(async()=>root.render(<LayoutPresets value={{...b,fill:{type:'image',w:1,h:1,ref:'data:image/png;base64,AAAA',fit:'contain'}}} onChange={change} busy={false} store={store}/>));expect(host.textContent).toContain('Les images personnelles ne peuvent pas être enregistrées dans un préréglage.');expect(host.textContent).not.toMatch(/budget|Conservez-la/);await act(async()=>{const input=host.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'PNG privé');input.dispatchEvent(new Event('input',{bubbles:true}));});const save=host.querySelector<HTMLButtonElement>('[aria-label="Enregistrer le préréglage"]')!;expect(save.disabled).toBe(true);await act(async()=>save.click());expect(host.querySelector('[role=alert]')).toBeNull();expect(set).not.toHaveBeenCalled();expect(change).not.toHaveBeenCalled();}finally{await act(async()=>root.unmount());}
});
