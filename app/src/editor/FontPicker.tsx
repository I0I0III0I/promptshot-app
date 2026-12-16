import {useEffect,useRef,useState} from 'react';
import {Button,GooeyScroll,Menu} from '../ds/components';
import './fontPicker.css';
import type {LocalFont} from './localFonts';
export function FontPicker({value,choices,onChange,onImport,busy}:{value:string;choices:readonly LocalFont[];onChange:(family:string)=>void;onImport:(file:File)=>void;busy:boolean}){
 const [open,setOpen]=useState(false);const ref=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();const outside=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false);};window.addEventListener('pointerdown',outside);return ()=>window.removeEventListener('pointerdown',outside);},[open]);
 const label=choices.find(c=>c.family===value)?.label??(value.startsWith('PSLocal_')?'Police locale manquante':value);
 return <div ref={ref} className="ed-font-picker" onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus();}}}>
 <Button ref={trigger} aria-label="Police de texte" aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={()=>setOpen(!open)}>{label}</Button>
 {open&&<GooeyScroll className="ed-font-picker__scroll" ariaLabel="Défilement des polices"><Menu ariaLabel="Polices de texte" items={choices.map(c=>({label:c.label,onSelect:()=>{onChange(c.family);setOpen(false);trigger.current?.focus();}}))}/></GooeyScroll>}
 <label className="ps-btn ps-btn--ghost ps-btn--sm" data-tip="Importer une police locale (.ttf, .otf, .woff)">Importer…<input aria-label="Importer une police locale" type="file" accept=".ttf,.otf,.woff,.woff2" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)onImport(f);}}/></label>
 </div>;
}
