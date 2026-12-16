import {BACKGROUND_PRESETS} from './model/backgroundPresets';
import {validateBackground} from './model/background';
import type {Background} from './model/types';
export const LAYOUT_PRESET_KEY='promptshot.preferences.background-layouts.v1';
export const MAX_LAYOUT_PRESETS=24,MAX_LAYOUT_BYTES=32768;
export interface LayoutPreset {id:string;name:string;background:Background}
export interface LayoutPreferences {version:1;revision:number;selectedId:string|null;entries:LayoutPreset[]}
type StoragePort=Pick<Storage,'getItem'|'setItem'>;
type Lock=<T>(operation:()=>T|Promise<T>,signal?:AbortSignal)=>Promise<T>;
const checkIntent=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Intention de préréglage annulée.','AbortError');};
const invalid=():never=>{throw new Error('Préréglages invalides ou version incompatible : données conservées.');};
function fields(value:unknown,keys:string[]):asserts value is Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))invalid();
}
function name(value:unknown):asserts value is string {if(typeof value!=='string'||value!==value.trim()||!value||value.length>64||/[\u0000-\u001f\u007f]/.test(value))throw new Error('Nom requis, 64 caractères maximum, sans caractères de contrôle.');}
function background(value:unknown):asserts value is Background {
 // Personal images deliberately have no preference budget: keep them only in private projects.
 if(value&&typeof value==='object'&&'fill' in value&&(value as Background).fill?.type==='image')throw new Error('Image personnelle non enregistrable en préréglage : budget de préférences limité. Conservez-la dans le projet privé.');
 if(value&&typeof value==='object'&&'fill' in value){const fill=(value as Background).fill;if(fill?.type==='preset'&&!Object.hasOwn(BACKGROUND_PRESETS,fill.id))throw new Error('Fond inclus indisponible : préréglages conservés sans modification.');}
 validateBackground(value);
}
function validate(value:unknown):asserts value is LayoutPreferences {
 fields(value,['version','revision','selectedId','entries']);
 if(value.version!==1||!Number.isSafeInteger(value.revision)||(value.revision as number)<0||!Array.isArray(value.entries)||value.entries.length>MAX_LAYOUT_PRESETS)invalid();
 const entries=value.entries as unknown[];
 const ids=new Set<string>(),names=new Set<string>();
 for(const entry of entries){fields(entry,['id','name','background']);if(typeof entry.id!=='string'||!/^layout-[a-zA-Z0-9-]{1,80}$/.test(entry.id)||ids.has(entry.id))invalid();name(entry.name);const normalized=entry.name.normalize('NFC').toLowerCase();if(names.has(normalized))throw new Error('Un préréglage porte déjà ce nom.');background(entry.background);ids.add(entry.id as string);names.add(normalized);}
 if(value.selectedId!==null&&(typeof value.selectedId!=='string'||!ids.has(value.selectedId)))invalid();
}
function bounded(raw:string){if(raw.length*2>MAX_LAYOUT_BYTES)throw new Error('Budget des préréglages dépassé (32 Kio UTF-16). Données conservées.');}
export function createLayoutPresetStore(storage:StoragePort,lock:Lock,newId:()=>string=()=>`layout-${crypto.randomUUID()}`){
 const read=():LayoutPreferences=>{const raw=storage.getItem(LAYOUT_PRESET_KEY);if(raw===null)return {version:1,revision:0,selectedId:null,entries:[]};bounded(raw);let value:unknown;try{value=JSON.parse(raw);}catch{invalid();}validate(value);return value;};
 const update=(change:(state:LayoutPreferences)=>void,signal?:AbortSignal)=>lock(()=>{
 checkIntent(signal);
 const state=read();change(state);state.revision++;validate(state);const raw=JSON.stringify(state);bounded(raw);
 try{storage.setItem(LAYOUT_PRESET_KEY,raw);}catch{throw new Error('Enregistrement refusé : quota ou stockage indisponible. Préréglages précédents conservés.');}
 if(storage.getItem(LAYOUT_PRESET_KEY)!==raw)throw new Error('Relecture des préréglages différente ; rechargez la liste.');return read();
 },signal);
 const find=(s:LayoutPreferences,id:string)=>{const entry=s.entries.find(p=>p.id===id);if(!entry)throw new Error('Préréglage indisponible ou supprimé dans une autre fenêtre.');return entry;};
 return {read,save:(label:string,b:Background,signal?:AbortSignal)=>update(s=>{name(label);background(b);if(s.entries.length>=MAX_LAYOUT_PRESETS)throw new Error('Limite de 24 préréglages atteinte.');const id=newId();if(s.entries.some(p=>p.id===id))throw new Error('Collision d’identifiant : réessayez.');s.entries.push({id,name:label,background:structuredClone(b)});s.selectedId=id;},signal),rename:(id:string,label:string,signal?:AbortSignal)=>update(s=>{name(label);find(s,id).name=label;},signal),remove:(id:string,signal?:AbortSignal)=>update(s=>{find(s,id);s.entries=s.entries.filter(p=>p.id!==id);if(s.selectedId===id)s.selectedId=null;},signal),select:(id:string,signal?:AbortSignal)=>update(s=>{find(s,id);s.selectedId=id;},signal)};
}
export type LayoutPresetStore=ReturnType<typeof createLayoutPresetStore>;
/** Lazy access: importing this module never reads the user's storage. No lock, no writes. */
export function webviewLayoutPresetStore():LayoutPresetStore {
 const storage:StoragePort={getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)};
 const lock:Lock=async (operation,signal)=>{if(!navigator.locks)throw new Error('Enregistrement indisponible : verrou multi-fenêtres non pris en charge.');return navigator.locks.request(LAYOUT_PRESET_KEY,{mode:'exclusive',...(signal?{signal}:{})},operation);};
 return createLayoutPresetStore(storage,lock);
}
