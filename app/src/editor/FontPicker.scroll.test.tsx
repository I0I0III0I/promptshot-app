// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {FontPicker} from './FontPicker';
it('uses the official vertical GooeyScroll while keeping font selection and Escape focus',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const change=vi.fn();
 try{
 await act(async()=>root.render(<FontPicker value="a" choices={[{family:'a',label:'Alpha'},{family:'b',label:'Beta'}]} onChange={change} onImport={()=>{}} busy={false}/>));
 const trigger=host.querySelector<HTMLButtonElement>('[aria-label="Police de texte"]')!;
 await act(async()=>trigger.click());
 expect(host.querySelector('.ed-font-picker__scroll.ps-lscroll')).not.toBeNull();
 expect(host.querySelector('.ed-font-picker__scroll .ps-lscroll__vp [role="menu"]')).not.toBeNull();
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(b=>b.textContent==='Beta')!.click());
 expect(change).toHaveBeenCalledWith('b');expect(document.activeElement).toBe(trigger);
 await act(async()=>trigger.click());
 await act(async()=>host.querySelector('[role="menuitem"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(host.querySelector('[role="menu"]')).toBeNull();expect(document.activeElement).toBe(trigger);
 }finally{await act(async()=>root.unmount());host.remove();}
});
