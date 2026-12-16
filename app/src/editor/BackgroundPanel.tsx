import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button,PanelSection,Segmented,NumberField,GooeyScroll,Toggle,SettingRow} from '../ds/components';
import {BACKGROUND_ALIGNMENTS,BACKGROUND_RATIOS,backgroundWithMargin} from './model/background';
import {parse,snap} from '../ds/lib/numberUtils';
import {BACKGROUND_PRESETS,type BackgroundPresetId} from './model/backgroundPresets';
import type {Background} from './model/types';
import {LayoutPresets} from './LayoutPresets';
import './background.css';
export const DEFAULT_BACKGROUND:Background={version:1,padding:64,ratio:'16:9',alignment:'center',fill:{type:'preset',id:'tide'}};
const names=['Haut gauche','Haut','Haut droite','Gauche','Centre','Droite','Bas gauche','Bas','Bas droite'];
const labels=['Tide','Signal','Ember','Dawn','Lagoon','Iris','Flare','Mint','Graphite','Paper','Noir','Nuit bleue','Nuit rose','Braise','Glacier','Aube','Citron','Océan','Prisme','Halo'];
function swatch(id:BackgroundPresetId):string {
 const d=BACKGROUND_PRESETS[id];
 if(d.kind==='solid')return d.color;
 if(d.kind==='radial')return `radial-gradient(120% 90% at ${d.x*100}% ${d.y*100}%, ${d.color} 0%, transparent 60%), #0C0C0F`;
 return `linear-gradient(135deg, ${d.stops.map((s,i)=>`${s} ${i*100/(d.stops.length-1)}%`).join(', ')})`;
}
/** Controls commit immutable model values; Apply activates the default only if absent.
 * No separate unpersisted appearance state or invented raster options. */
export function BackgroundPanel({value,revision,onChange,onMarginPreview,onClose,onImport,busy,presentationShadow=false,onPresentationShadowChange}:{value:Background|undefined;revision?:unknown;onChange:(value:Background|undefined,shadow?:boolean)=>void;onMarginPreview?:(value:Background|null,shadow?:boolean)=>void;onClose:()=>void;onImport:(file:File)=>Promise<void>;busy:boolean;presentationShadow?:boolean;onPresentationShadowChange?:(value:boolean)=>void}) {
 const panel=useRef<HTMLElement>(null),picker=useRef<HTMLInputElement>(null);
 const [marginDraft,setMarginDraft]=useState<Background|null>(null);
 const [shadowDraft,setShadowDraft]=useState<boolean|undefined>();
 const b=value??DEFAULT_BACKGROUND;
 const shown=marginDraft??b,shadow=shadowDraft??presentationShadow;
 const zeroAuto=shown.padding===0&&shown.ratio==='auto';
 useLayoutEffect(()=>{panel.current?.focus();},[]);
 return <aside ref={panel} tabIndex={-1} aria-label="Arrière-plan" className="ps-panel ed-panel" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}>
 <GooeyScroll className="ed-panel-scroll" ariaLabel="Propriétés de l’arrière-plan"><PanelSection title="Arrière-plan">
 <Button size="sm" variant="ghost" onClick={onClose}>Fermer l’arrière-plan</Button>

 </PanelSection>
 <PanelSection title="Fonds inclus · 20">
 <div className="ed-background-swatches">{(Object.keys(BACKGROUND_PRESETS) as BackgroundPresetId[]).map((id,i)=><button type="button" key={id} data-background-preset={id} aria-label={labels[i]} title={labels[i]} aria-pressed={value?.fill.type==='preset'&&value.fill.id===id} className={`ps-swatch${value?.fill.type==='preset'&&value.fill.id===id?' is-on':''}`} style={{background:swatch(id)}} onClick={()=>onChange({...b,fill:{type:'preset',id}})}/>)}</div>
 <Button size="sm" variant="secondary" disabled={busy} onClick={()=>picker.current?.click()}>Ajouter image personnelle</Button>
 <input ref={picker} hidden type="file" accept="image/png,image/jpeg" aria-label="Image personnelle PNG ou JPG" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void onImport(f);}}/>
 {busy&&<p role="status">Décodage de l’image locale…</p>}

 {b.fill.type==='image'&&<Segmented ariaLabel="Ajustement du fond" value={b.fill.fit} options={[{value:'cover',label:'Remplir'},{value:'contain',label:'Contenir'}]} onChange={fit=>{if(b.fill.type==='image')onChange({...b,fill:{...b.fill,fit}});}}/>}
 </PanelSection>
 <PanelSection title="Format et placement">
 <SettingRow label="Auto Balance" description="Centre la capture entière ; un alignement manuel désactive ce mode."><Toggle label="Auto Balance" checked={b.autoBalance??false} disabled={busy} onChange={autoBalance=>onChange({...b,autoBalance})}/></SettingRow>
 {onPresentationShadowChange&&<SettingRow label="Ombre de présentation" description={zeroAuto?(shadow?'État hérité : l’ombre ajoute de l’espace. Réappliquez 0 px pour retirer le cadre.':'Augmentez la marge pour activer l’ombre'):undefined}><Toggle label="Ombre de présentation" checked={shadow} disabled={busy||(zeroAuto&&!shadow)} onChange={onPresentationShadowChange}/></SettingRow>}
 <Segmented className="ed-background-ratios" ariaLabel="Ratio du fond" value={marginDraft?.ratio??b.ratio} options={BACKGROUND_RATIOS.map(value=>({value,label:value==='auto'?'Auto':value}))} onChange={ratio=>onChange({...b,ratio})}/>
 <MarginSlider value={b} revision={revision} busy={busy} onChange={(next,zero)=>onChange(next,zero?false:undefined)} onPreview={(next,zero)=>{setMarginDraft(next);setShadowDraft(zero?false:undefined);onMarginPreview?.(next,zero?false:undefined);}}/>
 <p className="ps-help" role="status">À 0 px : ratio Auto et ombre désactivée, sans cadre ajouté. Marge, ratio et ombre s’annulent ensemble.</p>
 <Segmented className="ed-background-alignments" ariaLabel="Alignement du fond" value={b.autoBalance?'center':b.alignment} options={BACKGROUND_ALIGNMENTS.map((value,i)=>({value,label:names[i]}))} onChange={alignment=>onChange({...b,alignment,...(b.autoBalance?{autoBalance:false}:{})})}/>
 </PanelSection>
 <LayoutPresets value={b} onChange={onChange} busy={busy}/>
 <PanelSection last><div className="ed-background-actions"><Button variant="ghost" onClick={()=>onChange(undefined)}>Retirer le fond</Button><Button disabled={busy} onClick={()=>{if(!value)onChange(b);onClose();}}>Appliquer</Button></div></PanelSection>
 </GooeyScroll></aside>;
}

/** Keep DS range feedback immediate; one immutable history entry per gesture. */
function MarginSlider({value,revision,busy,onChange,onPreview}:{value:Background;revision?:unknown;busy:boolean;onChange:(b:Background,zero?:boolean)=>void;onPreview?: (b:Background|null,zero?:boolean)=>void}){
 const [padding,setPadding]=useState(value.padding);
 const [epoch,setEpoch]=useState(0);
 const generation=useRef(0);
 const active=useRef<{base:Background;next:Background;zero:boolean;kind:'pointer'|'key'|'text'|'wheel'}|null>(null);
 const wheel=useRef<ReturnType<typeof setTimeout>>();
 const blocked=useRef(false);
 const latest=useRef({onChange,onPreview});latest.current={onChange,onPreview};
 const clearWheel=()=>{if(wheel.current)clearTimeout(wheel.current);wheel.current=undefined;};
 const begin=(kind:NonNullable<typeof active.current>['kind'])=>{if(!busy&&!active.current)active.current={base:value,next:value,zero:false,kind};};
 const finish=(cancel=false)=>{clearWheel();const g=active.current;active.current=null;latest.current.onPreview?.(null);if(g&&!cancel&&(g.zero||g.next.padding!==g.base.padding||g.next.ratio!==g.base.ratio))latest.current.onChange(g.next,g.zero);setPadding(value.padding);if(cancel){generation.current++;setEpoch(generation.current);}};
 const finishRef=useRef(finish);finishRef.current=finish;
 useEffect(()=>{clearWheel();active.current=null;setPadding(value.padding);latest.current.onPreview?.(null);},[value,revision]);
 useEffect(()=>{const up=()=>{blocked.current=false;if(active.current?.kind==='pointer')finishRef.current();},cancel=()=>{blocked.current=true;finishRef.current(true);};window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);return()=>{clearWheel();window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',cancel);latest.current.onPreview?.(null);};},[]);
 const update=(n:number,display=true)=>{if(busy||blocked.current)return;if(display)setPadding(n);const next=backgroundWithMargin(active.current?.next??value,n);if(active.current){active.current.next=next;active.current.zero ||= n===0;latest.current.onPreview?.(next,active.current.zero);}else latest.current.onChange(next,n===0);};
 const keys=['ArrowUp','ArrowDown','Home','End','PageUp','PageDown'];
 return <div onPointerDownCapture={()=>{blocked.current=false;begin('pointer');}} onInput={e=>{if(!(e.target instanceof HTMLInputElement))return;blocked.current=false;begin('text');const n=parse(e.target.value,'px');if(n!==null)update(snap(n,{min:0,max:16384,step:1,decimals:0}),false);else if(active.current){active.current.next=active.current.base;active.current.zero=false;setPadding(value.padding);latest.current.onPreview?.(null);}}} onWheelCapture={e=>{if(e.target!==document.activeElement||busy)return;blocked.current=false;begin('wheel');clearWheel();wheel.current=setTimeout(()=>finishRef.current(),200);}} onKeyDownCapture={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();blocked.current=true;finish(true);}else if(keys.includes(e.key)){blocked.current=false;begin('key');if(e.key==='Home')update(0);}}} onKeyDown={e=>{if(e.key==='Enter'&&active.current?.kind==='text')finish();}} onKeyUp={e=>{if(keys.includes(e.key)&&active.current?.kind==='key')finish();}} onBlur={()=>{if(!blocked.current)finish();}}>
 <NumberField key={epoch} label="Marge" value={padding} min={0} max={16384} step={1} unit="px" disabled={busy} onChange={n=>{if(epoch===generation.current)update(n);}}/>
 </div>;
}
