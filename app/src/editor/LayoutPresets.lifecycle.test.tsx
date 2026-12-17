// @vitest-environment jsdom
import {act,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {LayoutPresets} from './LayoutPresets';
import {createLayoutPresetStore,webviewLayoutPresetStore,LAYOUT_PRESET_KEY} from './layoutPresetStore';
afterEach(()=>vi.unstubAllGlobals());
const b={version:1 as const,padding:1,ratio:'auto' as const,alignment:'center' as const,fill:{type:'solid' as const,color:'#112233' as const}};
async function mount(){
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 let raw=JSON.stringify({version:1,revision:1,selectedId:'layout-a',entries:[{id:'layout-a',name:'A',background:b}]});
 const original=raw,writes=vi.fn((_k:string,v:string)=>{raw=v;});
 const queue:Array<()=>void>=[];
 // Deliberately ignores cancellation: the store must guard the grant as well.
 const store=createLayoutPresetStore({getItem:()=>raw,setItem:writes},f=>new Promise((resolve,reject)=>{queue.push(()=>{Promise.resolve().then(f).then(resolve,reject);});}));
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),change=vi.fn();
 let props={value:b,onChange:change,busy:false,store};
 const render=()=>root.render(<StrictMode><LayoutPresets {...props}/></StrictMode>);
 await act(async()=>render());
 const button=(s:string)=>s==='Choisir un préréglage'?host.querySelector<HTMLButtonElement>('[data-layout-chooser]')!:host.querySelector<HTMLButtonElement>(`[aria-label="${s}"]`)??Array.from(host.querySelectorAll('button')).find(e=>e.textContent===s)!;
 const type=async(s:string)=>act(async()=>{const input=host.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,s);input.dispatchEvent(new Event('input',{bubbles:true}));});
 return {host,root,store,writes,original,change,button,type,release:async()=>act(async()=>queue.shift()!()),rerender:async(p:Partial<typeof props>)=>act(async()=>{props={...props,...p};render();}),cleanup:async()=>{await act(async()=>root.unmount());host.remove();}};
}
it('queued Apply becomes inert after panel close even when the lock ignores abort',async()=>{
 const ui=await mount();await act(async()=>ui.button('Appliquer le préréglage').click());await ui.cleanup();await ui.release();expect(ui.change).not.toHaveBeenCalled();expect(ui.writes).not.toHaveBeenCalled();expect(ui.store.read().revision).toBe(1);
});
it.each(['background','callback','busy'])('queued Apply is invalidated by changed %s intent',async(kind)=>{
 const ui=await mount();try{await act(async()=>ui.button('Appliquer le préréglage').click());await ui.rerender(kind==='background'?{value:{...b,padding:2}}:kind==='callback'?{onChange:vi.fn()}:{busy:true});await ui.release();expect(ui.change).not.toHaveBeenCalled();expect(ui.writes).not.toHaveBeenCalled();expect(ui.host.querySelector('[role=status]')).toBeNull();}finally{await ui.cleanup();}
});
it.each(['Renommer le préréglage','Supprimer le préréglage','Enregistrer le préréglage'])('queued %s cannot mutate storage after close',async(label)=>{
 const ui=await mount();await ui.type('New');await act(async()=>ui.button(label).click());await ui.cleanup();await ui.release();expect(ui.writes).not.toHaveBeenCalled();expect(ui.store.read().revision).toBe(1);
});
it.each(['Enter',' '])('selection via %s activation returns focus to chooser even while lock waits',async(key)=>{
 const ui=await mount();try{
 await act(async()=>ui.button('Choisir un préréglage').click());const item=ui.host.querySelector<HTMLButtonElement>('[role=menuitem]')!;item.focus();
 // jsdom has no browser keyboard default action: emit the native button activation click explicitly.
 await act(async()=>{item.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));item.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true}));item.click();});
 expect(ui.host.querySelector('[role=menu]')).toBeNull();expect(document.activeElement).toBe(ui.button('Choisir un préréglage'));
 await ui.release();expect(document.activeElement).toBe(ui.button('Choisir un préréglage'));expect(ui.change).not.toHaveBeenCalled();
 }finally{await ui.cleanup();}
});
it.each(['success','error'])('late %s reply after an already committed transaction is inert after close (no rollback)',async(kind)=>{
 const ui=await mount();let finish!:()=>void;
 const reply=new Promise<void>((resolve,reject)=>{finish=()=>kind==='success'?resolve():reject(new Error('late synthetic error'));});
 const select=ui.store.select;vi.spyOn(ui.store,'select').mockImplementation(async(id,signal)=>{const next=await select(id,signal);await reply;return next;});
 await act(async()=>ui.button('Appliquer le préréglage').click());await ui.release();expect(ui.store.read().revision).toBe(2);expect(ui.change).not.toHaveBeenCalled();await ui.cleanup();await act(async()=>finish());expect(ui.change).not.toHaveBeenCalled();expect(ui.store.read().revision).toBe(2);expect(ui.writes).toHaveBeenCalledTimes(1);
});
it('an obsolete completion cannot clear the newer operation pending state or draft',async()=>{
 const ui=await mount();try{await act(async()=>ui.button('Appliquer le préréglage').click());await ui.rerender({value:{...b,padding:2}});await ui.type('New');await act(async()=>ui.button('Renommer le préréglage').click());await ui.release();expect(ui.host.querySelector('[role=status]')).not.toBeNull();expect(ui.button('Renommer le préréglage').disabled).toBe(true);expect(ui.host.querySelector('input')!.value).toBe('New');expect(ui.writes).not.toHaveBeenCalled();await ui.release();expect(ui.store.read().entries[0].name).toBe('New');expect(ui.change).not.toHaveBeenCalled();expect(ui.host.querySelector('[role=status]')).toBeNull();}finally{await ui.cleanup();}
});
it.each(['Renommer le préréglage','Supprimer le préréglage'])('queued %s is also invalidated by changed target',async(label)=>{
 const ui=await mount();try{await ui.type('New');await act(async()=>ui.button(label).click());await ui.rerender({value:{...b,padding:2}});await ui.release();expect(ui.writes).not.toHaveBeenCalled();expect(ui.host.querySelector('input')!.value).toBe('New');expect(ui.host.querySelector('[role=alert]')).toBeNull();}finally{await ui.cleanup();}
});
it('Web Locks receives the signal, abort rejects without writing and a later request succeeds',async()=>{
 let raw:string|null=null;const setItem=vi.fn((_k:string,v:string)=>{raw=v;});const requests:LockOptions[]=[];
 vi.stubGlobal('window',{localStorage:{getItem:()=>raw,setItem}});
 vi.stubGlobal('navigator',{locks:{request:vi.fn((_key:string,options:LockOptions,f:()=>unknown)=>{expect(_key).toBe(LAYOUT_PRESET_KEY);requests.push(options);if(options.signal)return new Promise((_resolve,reject)=>options.signal!.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true}));return Promise.resolve().then(f);})}});
 const store=webviewLayoutPresetStore(),intent=new AbortController();const pending=store.save('Cancelled',b,intent.signal);const rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});expect(requests[0]).toEqual({mode:'exclusive',signal:intent.signal});intent.abort();await rejected;expect(setItem).not.toHaveBeenCalled();await store.save('Allowed',b);expect(store.read().entries[0].name).toBe('Allowed');
});
it('Escape dismisses the chooser and restores focus without bubbling to panel close',async()=>{
 const ui=await mount();const parentKey=vi.fn();document.body.addEventListener('keydown',parentKey);try{await act(async()=>ui.button('Choisir un préréglage').click());const item=ui.host.querySelector<HTMLButtonElement>('[role=menuitem]')!;item.focus();await act(async()=>item.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));expect(ui.host.querySelector('[role=menu]')).toBeNull();expect(document.activeElement).toBe(ui.button('Choisir un préréglage'));expect(parentKey).not.toHaveBeenCalled();}finally{document.body.removeEventListener('keydown',parentKey);await ui.cleanup();}
});
