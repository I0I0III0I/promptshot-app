import {expect,it,vi} from 'vitest';
import {createLayoutPresetStore,LAYOUT_PRESET_KEY,MAX_LAYOUT_BYTES,webviewLayoutPresetStore} from './layoutPresetStore';
const background={version:1 as const,padding:42,ratio:'9:16' as const,alignment:'bottom-right' as const,fill:{type:'preset' as const,id:'halo' as const}};
export function memory(){const data=new Map<string,string>();return {data,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};}
export function serial(){let tail=Promise.resolve();return async<T>(f:()=>T|Promise<T>):Promise<T>=>{const next=tail.then(f);tail=next.then(()=>{},()=>{});return next;};}
it('saves real geometry, restores selected stable ID, renames and deletes across instances',async()=>{
 const storage=memory(),lock=serial();const a=createLayoutPresetStore(storage,lock,()=> 'layout-a');
 const saved=await a.save('Mon partage',background);expect(saved.selectedId).toBe('layout-a');
 const b=createLayoutPresetStore(storage,lock,()=> 'layout-b');expect(b.read()).toEqual(saved);
 expect((await b.rename('layout-a','Portrait')).entries[0]).toEqual({id:'layout-a',name:'Portrait',background});
 expect((await a.remove('layout-a')).selectedId).toBeNull();expect(b.read().entries).toEqual([]);
 expect(storage.data.has(LAYOUT_PRESET_KEY)).toBe(true);
});
it.each(['{',JSON.stringify({version:2,revision:0,selectedId:null,entries:[]}), ' '.repeat(MAX_LAYOUT_BYTES),JSON.stringify({version:1,revision:0,selectedId:'missing',entries:[]})])('preserves rejected stored bytes',async raw=>{
 const storage=memory();storage.data.set(LAYOUT_PRESET_KEY,raw);const store=createLayoutPresetStore(storage,serial());expect(()=>store.read()).toThrow();await expect(store.save('New',background)).rejects.toThrow();expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(raw);
});
it('rejects unknown assets, external images, invalid geometry and extra fields without writes',async()=>{
 const storage=memory(),store=createLayoutPresetStore(storage,serial());
 for(const b of [{...background,padding:NaN},{...background,padding:1.5},{...background,padding:16385},{...background,alignment:'elsewhere'},{...background,ratio:'3:2'},{...background,extra:true},{...background,fill:{type:'preset',id:'removed'}},{...background,fill:{type:'image',ref:'C:/private.png',w:1,h:1,fit:'cover'}}])await expect(store.save('Invalid',b as any)).rejects.toThrow();
 expect(storage.data.size).toBe(0);
});
it('rejects collisions, duplicate names and capacity without replacing bytes',async()=>{
 const storage=memory();let n=0;const store=createLayoutPresetStore(storage,serial(),()=>`layout-${n++}`);await store.save('First',background);let before=storage.getItem(LAYOUT_PRESET_KEY);
 await expect(store.save('first',background)).rejects.toThrow('déjà');await expect(store.save(' ',background)).rejects.toThrow('Nom');await expect(store.save('a'.repeat(65),background)).rejects.toThrow('Nom');expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(before);
 const collision=createLayoutPresetStore(storage,serial(),()=> 'layout-0');await expect(collision.save('Other',background)).rejects.toThrow('Collision');
 for(let i=1;i<24;i++)await store.save(`Name ${i}`,background);before=storage.getItem(LAYOUT_PRESET_KEY);await expect(store.save('Overflow',background)).rejects.toThrow('24');expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(before);
 await expect(store.rename('layout-0','NAME 1')).rejects.toThrow('déjà');expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(before);
});
it('serializes multiple windows against latest state and rejects deleted selections',async()=>{
 const storage=memory(),lock=serial();let n=0;const a=createLayoutPresetStore(storage,lock,()=>`layout-${n++}`),b=createLayoutPresetStore(storage,lock,()=>`layout-${n++}`);
 await Promise.all([a.save('A',background),b.save('B',background)]);expect(a.read().entries.map(p=>p.name)).toEqual(['A','B']);await Promise.all([a.rename('layout-0','AA'),b.remove('layout-1')]);expect(b.read().entries.map(p=>p.name)).toEqual(['AA']);await expect(a.select('layout-1')).rejects.toThrow('indisponible');
});
it('rejects Unicode-equivalent name collisions without overwriting the original',async()=>{
 const storage=memory();let n=0;const store=createLayoutPresetStore(storage,serial(),()=>`layout-${n++}`);await store.save('Café',background);const raw=storage.getItem(LAYOUT_PRESET_KEY);await expect(store.save('Cafe\u0301',background)).rejects.toThrow('déjà');expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(raw);
});
it('reports unavailable built-in assets and preserves the library',async()=>{
 const storage=memory();const raw=JSON.stringify({version:1,revision:1,selectedId:'layout-lost',entries:[{id:'layout-lost',name:'Lost',background:{...background,fill:{type:'preset',id:'unavailable'}}}]});storage.data.set(LAYOUT_PRESET_KEY,raw);const store=createLayoutPresetStore(storage,serial());expect(()=>store.read()).toThrow('Fond inclus indisponible');await expect(store.remove('layout-lost')).rejects.toThrow('indisponible');expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(raw);
});
it('requires a shared Web Lock and reads back actual stored bytes with only synthetic ports',async()=>{
 const storage=memory();vi.stubGlobal('window',{localStorage:storage});vi.stubGlobal('navigator',{});
 try{const store=webviewLayoutPresetStore();await expect(store.save('No lock',background)).rejects.toThrow('verrou');expect(storage.data.size).toBe(0);
 const request=vi.fn(async(_key:string,_options:unknown,f:()=>unknown)=>f());vi.stubGlobal('navigator',{locks:{request}});await store.save('Locked',background);expect(request.mock.calls[0][0]).toBe(LAYOUT_PRESET_KEY);expect(store.read().entries[0].name).toBe('Locked');
 }finally{vi.unstubAllGlobals();}
});
it('refuses quota failures atomically and propagates inaccessible reads',async()=>{
 const storage=memory();const store=createLayoutPresetStore(storage,serial(),()=> 'layout-quota');await store.save('Kept',background);const raw=storage.getItem(LAYOUT_PRESET_KEY);
 const refused=createLayoutPresetStore({...storage,setItem:()=>{throw new Error('QuotaExceededError');}},serial());await expect(refused.remove('layout-quota')).rejects.toThrow('quota');expect(storage.getItem(LAYOUT_PRESET_KEY)).toBe(raw);
 expect(()=>createLayoutPresetStore({...storage,getItem:()=>{throw new Error('SecurityError');}},serial()).read()).toThrow('SecurityError');
});
