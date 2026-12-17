import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button,Icon,IconButton,Input,Menu,PanelSection} from '../ds/components';
import type {Background} from './model/types';
/** Store errors stay precise for diagnostics; the panel shows short, human wording. */
const HUMAN:Array<[string,string]>=[
 ['Préréglages invalides','Préréglages illisibles. Vos données sont conservées.'],
 ['Image personnelle','Les images personnelles ne peuvent pas être enregistrées dans un préréglage.'],
 ['Fond inclus indisponible','Ce préréglage utilise un fond indisponible.'],
 ['Budget des préréglages','Plus de place pour un nouveau préréglage. Supprimez-en un.'],
 ['Enregistrement refusé','Enregistrement impossible. Vos préréglages sont conservés.'],
 ['Relecture des préréglages','Les préréglages ont changé. Actualisez la liste.'],
 ['Préréglage indisponible','Ce préréglage est indisponible.'],
 ['Enregistrement indisponible','Enregistrement indisponible sur cet appareil.'],
 ['Collision','Enregistrement impossible. Réessayez.'],
 ['Nom requis','Donnez un nom de 64 caractères au plus.'],
];
const human=(e:unknown)=>{const m=e instanceof Error?e.message:typeof e==='string'?e:'';const known=HUMAN.find(([k])=>m.startsWith(k))?.[1];if(!known)console.debug('[PromptShot] préréglages',e);return known??'Action impossible sur les préréglages. Réessayez.';};
import {LAYOUT_PRESET_KEY,webviewLayoutPresetStore,type LayoutPreferences,type LayoutPresetStore} from './layoutPresetStore';
export function LayoutPresets({value,onChange,busy,store:provided}:{value:Background;onChange:(b:Background)=>void;busy:boolean;store?:LayoutPresetStore}) {
 const [store]=useState(()=>provided??webviewLayoutPresetStore());
 const [state,setState]=useState<LayoutPreferences|null>(null),[error,setError]=useState(''),[draft,setDraft]=useState(''),[pending,setPending]=useState(false),[list,setList]=useState(false);
 const refresh=()=>{try{setState(store.read());setError('');}catch(e){setState(null);setError(human(e));}};
 useEffect(()=>{refresh();const changed=(e:StorageEvent)=>{if(e.key===LAYOUT_PRESET_KEY||e.key===null)refresh();};window.addEventListener('storage',changed);return ()=>window.removeEventListener('storage',changed);},[store]);
 const active=useRef<AbortController|null>(null),chooser=useRef<HTMLButtonElement>(null),returnFocus=useRef(false);
 // A changed target/callback or busy transition supersedes any queued user intent.
 // Layout cleanup also runs synchronously on panel removal (and StrictMode restart).
 useLayoutEffect(()=>{setPending(false);return ()=>{active.current?.abort();active.current=null;};},[value,onChange,busy]);
 const selected=state?.entries.find(e=>e.id===state.selectedId);
 const run=async(operation:(signal:AbortSignal)=>Promise<LayoutPreferences>,apply=false)=>{active.current?.abort();const intent=new AbortController();active.current=intent;setPending(true);setError('');try{const next=await operation(intent.signal);if(intent.signal.aborted)return;setState(next);if(apply){const p=next.entries.find(e=>e.id===next.selectedId);if(!p)throw new Error('Préréglage indisponible.');onChange(structuredClone(p.background));}setDraft('');}catch(e){if(!intent.signal.aborted)setError(human(e));}finally{if(active.current===intent){active.current=null;setPending(false);}}};
 const disabled=busy||pending||!state;
 useLayoutEffect(()=>{if(!list&&returnFocus.current){returnFocus.current=false;chooser.current?.focus();}},[list]);
 const dismiss=()=>{returnFocus.current=true;setList(false);};
 const image=value.fill.type==='image';
 const current=selected?.name??(state?.entries.length===0?'Aucun préréglage enregistré':'Aucun préréglage sélectionné');
 return <PanelSection title="Préréglage">
 <div className="ed-bg-presets">
 <div className="ed-bg-presets__row">
 <Button ref={chooser} size="sm" variant="secondary" className="ed-bg-chooser" data-layout-chooser="" aria-label={`Choisir un préréglage : ${current}`} aria-haspopup="menu" disabled={busy||!state||state.entries.length===0} aria-expanded={list} onClick={()=>setList(!list)}><span className="t-trunc">{current}</span><Icon name="chevron" size={14}/></Button>
 <IconButton size="sm" icon="check" label="Appliquer le préréglage" disabled={disabled||!selected} onClick={()=>void run(signal=>store.select(selected!.id,signal),true)}/>
 </div>
 {list&&state&&<div className="ed-bg-presets__menu" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();}}}><Menu ariaLabel="Préréglages enregistrés" items={state.entries.map(p=>({label:p.name,icon:p.id===state.selectedId?'check' as const:undefined,disabled:busy||pending,onSelect:()=>{void run(signal=>store.select(p.id,signal));dismiss();}}))}/></div>}
 <div className="ed-bg-presets__row">
 <Input className="ed-bg-presets__name" size="sm" aria-label="Nom du préréglage" placeholder="Nom du préréglage" maxLength={64} value={draft} disabled={disabled} onChange={e=>setDraft(e.target.value)}/>
 <IconButton size="sm" icon="save" label="Enregistrer le préréglage" disabled={disabled||image} onClick={()=>void run(signal=>store.save(draft,value,signal))}/>
 <IconButton size="sm" icon="pencil" label="Renommer le préréglage" disabled={disabled||!selected} onClick={()=>void run(signal=>store.rename(selected!.id,draft,signal))}/>
 <IconButton size="sm" icon="trash" label="Supprimer le préréglage" disabled={disabled||!selected} onClick={()=>void run(signal=>store.remove(selected!.id,signal))}/>
 </div>
 </div>
 {image&&<p className="ps-help">Les images personnelles ne peuvent pas être enregistrées dans un préréglage.</p>}
 {pending&&<p className="ps-help" role="status">Enregistrement…</p>}
 {error&&<div className="ed-bg-presets__error"><p className="ps-help is-error" role="alert">{error}</p><Button size="sm" variant="ghost" disabled={pending} onClick={refresh}>Actualiser les préréglages</Button></div>}
 </PanelSection>;
}
