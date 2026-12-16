import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button,Input,Menu,PanelSection} from '../ds/components';
import type {Background} from './model/types';
import {LAYOUT_PRESET_KEY,webviewLayoutPresetStore,type LayoutPreferences,type LayoutPresetStore} from './layoutPresetStore';
export function LayoutPresets({value,onChange,busy,store:provided}:{value:Background;onChange:(b:Background)=>void;busy:boolean;store?:LayoutPresetStore}) {
 const [store]=useState(()=>provided??webviewLayoutPresetStore());
 const [state,setState]=useState<LayoutPreferences|null>(null),[error,setError]=useState(''),[draft,setDraft]=useState(''),[pending,setPending]=useState(false),[list,setList]=useState(false);
 const refresh=()=>{try{setState(store.read());setError('');}catch(e){setState(null);setError(String(e instanceof Error?e.message:e));}};
 useEffect(()=>{refresh();const changed=(e:StorageEvent)=>{if(e.key===LAYOUT_PRESET_KEY||e.key===null)refresh();};window.addEventListener('storage',changed);return ()=>window.removeEventListener('storage',changed);},[store]);
 const active=useRef<AbortController|null>(null),chooser=useRef<HTMLButtonElement>(null),returnFocus=useRef(false);
 // A changed target/callback or busy transition supersedes any queued user intent.
 // Layout cleanup also runs synchronously on panel removal (and StrictMode restart).
 useLayoutEffect(()=>{setPending(false);return ()=>{active.current?.abort();active.current=null;};},[value,onChange,busy]);
 const selected=state?.entries.find(e=>e.id===state.selectedId);
 const run=async(operation:(signal:AbortSignal)=>Promise<LayoutPreferences>,apply=false)=>{active.current?.abort();const intent=new AbortController();active.current=intent;setPending(true);setError('');try{const next=await operation(intent.signal);if(intent.signal.aborted)return;setState(next);if(apply){const p=next.entries.find(e=>e.id===next.selectedId);if(!p)throw new Error('Préréglage indisponible.');onChange(structuredClone(p.background));}setDraft('');}catch(e){if(!intent.signal.aborted)setError(String(e instanceof Error?e.message:e));}finally{if(active.current===intent){active.current=null;setPending(false);}}};
 const disabled=busy||pending||!state;
 useLayoutEffect(()=>{if(!list&&returnFocus.current){returnFocus.current=false;chooser.current?.focus();}},[list]);
 const dismiss=()=>{returnFocus.current=true;setList(false);};
 return <PanelSection title="Préréglages personnels">
 <p className="t-sm t-3">{selected?`Sélection : ${selected.name}`:'Aucun préréglage sélectionné'}</p>
 <Button ref={chooser} size="sm" variant="secondary" disabled={busy||!state} aria-expanded={list} onClick={()=>setList(!list)}>Choisir un préréglage</Button>
 {state?.entries.length===0&&<p className="t-sm t-3">Aucun préréglage enregistré.</p>}
 {list&&state&&<div onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();}}}><Menu ariaLabel="Préréglages enregistrés" items={state.entries.map(p=>({label:p.name,disabled:busy||pending,onSelect:()=>{void run(signal=>store.select(p.id,signal));dismiss();}}))}/></div>}
 <Input aria-label="Nom du préréglage" placeholder="Nom du préréglage" maxLength={64} value={draft} disabled={disabled} onChange={e=>setDraft(e.target.value)}/>
 <div className="ed-background-actions">
 <Button size="sm" disabled={disabled} onClick={()=>void run(signal=>store.save(draft,value,signal))}>Enregistrer le préréglage</Button>
 <Button size="sm" variant="secondary" disabled={disabled||!selected} onClick={()=>void run(signal=>store.select(selected!.id,signal),true)}>Appliquer le préréglage</Button>
 <Button size="sm" variant="ghost" disabled={disabled||!selected} onClick={()=>void run(signal=>store.rename(selected!.id,draft,signal))}>Renommer le préréglage</Button>
 <Button size="sm" variant="ghost" disabled={disabled||!selected} onClick={()=>void run(signal=>store.remove(selected!.id,signal))}>Supprimer le préréglage</Button>
 <Button size="sm" variant="ghost" disabled={pending} onClick={refresh}>Actualiser les préréglages</Button>
 </div>
 {value.fill.type==='image'&&<p role="status">Image personnelle non enregistrable en préréglage : budget de préférences limité. Conservez-la dans le projet privé.</p>}
 {pending&&<p role="status">Enregistrement des préférences…</p>}{error&&<p role="alert">{error}</p>}
 </PanelSection>;
}
