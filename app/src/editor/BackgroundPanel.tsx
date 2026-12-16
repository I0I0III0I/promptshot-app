import {useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react';
import {Button,IconButton,Icon,PanelSection,Segmented,NumberField,GooeyScroll,Toggle,Slider} from '../ds/components';
import {BACKGROUND_ALIGNMENTS,BACKGROUND_RATIOS,backgroundWithMargin} from './model/background';
import {parse,snap} from '../ds/lib/numberUtils';
import {BACKGROUND_PRESETS,type BackgroundPresetId} from './model/backgroundPresets';
import type {Background,PresentationShadowStyle} from './model/types';
import {LEGACY_SHADOW_STYLE} from './presentationShadow';
import {LayoutPresets} from './LayoutPresets';
import './background.css';
export const DEFAULT_BACKGROUND:Background={version:1,padding:64,ratio:'16:9',alignment:'center',fill:{type:'preset',id:'tide'}};
const names=['Haut gauche','Haut','Haut droite','Gauche','Centre','Droite','Bas gauche','Bas','Bas droite'];
/** Display names only: preset ids (model/backgroundPresets) are persisted and never renamed. */
const labels=['Marée','Signal','Tison','Aurore','Lagon','Iris','Éclat','Menthe','Graphite','Papier','Noir','Nuit bleue','Nuit rose','Braise','Glacier','Aube','Citron','Océan','Prisme','Halo'];
function swatch(id:BackgroundPresetId):string {
 const d=BACKGROUND_PRESETS[id];
 if(d.kind==='solid')return d.color;
 if(d.kind==='radial')return `radial-gradient(120% 90% at ${d.x*100}% ${d.y*100}%, ${d.color} 0%, transparent 60%), #0C0C0F`;
 return `linear-gradient(135deg, ${d.stops.map((s,i)=>`${s} ${i*100/(d.stops.length-1)}%`).join(', ')})`;
}
/** 3×3 dot grid: one tab stop, arrows move in two dimensions (radiogroup). */
function AlignmentGrid({value,onChange}:{value:Background['alignment'];onChange:(v:Background['alignment'])=>void}){
 const grid=useRef<HTMLDivElement>(null);
 const idx=Math.max(0,BACKGROUND_ALIGNMENTS.indexOf(value));
 const move=(e:KeyboardEvent<HTMLDivElement>)=>{
  const r=Math.floor(idx/3),c=idx%3;
  const next=e.key==='ArrowLeft'?r*3+Math.max(0,c-1):e.key==='ArrowRight'?r*3+Math.min(2,c+1):e.key==='ArrowUp'?Math.max(0,r-1)*3+c:e.key==='ArrowDown'?Math.min(2,r+1)*3+c:e.key==='Home'?0:e.key==='End'?8:-1;
  if(next<0)return;
  e.preventDefault();
  if(next!==idx)onChange(BACKGROUND_ALIGNMENTS[next]);
  grid.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
 };
 return <div className="ed-bg-align">
  <div ref={grid} className="ed-bg-align__grid" role="radiogroup" aria-label="Alignement du fond" onKeyDown={move}>
   {BACKGROUND_ALIGNMENTS.map((a,i)=><button key={a} type="button" role="radio" aria-checked={i===idx} aria-label={names[i]} data-tip={names[i]} tabIndex={i===idx?0:-1} className={`ed-bg-align__cell${i===idx?' is-on':''}`} onClick={()=>onChange(a)}><span aria-hidden="true"/></button>)}
  </div>
  <span className="t-sm t-2 ed-bg-align__value" aria-hidden="true">{names[idx]}</span>
 </div>;
}
/** Controls commit immutable model values; Apply activates the default only if absent.
 * No separate unpersisted appearance state or invented raster options. */
export function BackgroundPanel({value,revision,onChange,onMarginPreview,onClose,onImport,busy,presentationShadow=false,onPresentationShadowChange,shadowStyle,onShadowStyleChange}:{value:Background|undefined;revision?:unknown;onChange:(value:Background|undefined,shadow?:boolean)=>void;onMarginPreview?:(value:Background|null,shadow?:boolean)=>void;onClose:()=>void;onImport:(file:File)=>Promise<void>;busy:boolean;presentationShadow?:boolean;onPresentationShadowChange?:(value:boolean)=>void;shadowStyle?:PresentationShadowStyle;onShadowStyleChange?:(value:PresentationShadowStyle)=>void}) {
 const panel=useRef<HTMLElement>(null),picker=useRef<HTMLInputElement>(null);
 const [marginDraft,setMarginDraft]=useState<Background|null>(null);
 const [shadowDraft,setShadowDraft]=useState<boolean|undefined>();
 const b=value??DEFAULT_BACKGROUND;
 const shown=marginDraft??b,shadow=shadowDraft??presentationShadow;
 const zeroAuto=shown.padding===0&&shown.ratio==='auto';
 const balanced=b.autoBalance??false;
 const presets=Object.keys(BACKGROUND_PRESETS) as BackgroundPresetId[];
 useLayoutEffect(()=>{panel.current?.focus();},[]);
 return <aside ref={panel} tabIndex={-1} aria-label="Arrière-plan" className="ps-panel ed-panel ed-bg-panel" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}>
 <header className="ed-bg-head"><h2 className="t-h3">Arrière-plan</h2><IconButton icon="close" size="sm" label="Fermer l’arrière-plan" onClick={onClose}/></header>
 <GooeyScroll className="ed-panel-scroll" ariaLabel="Propriétés de l’arrière-plan">
 <LayoutPresets value={b} onChange={onChange} busy={busy}/>
 <PanelSection title={`Arrière-plans · ${presets.length}`} aside={<IconButton icon="image" size="sm" label="Importer une image" disabled={busy} onClick={()=>picker.current?.click()}/>}>
 <div className="ed-bg-swatches">{presets.map((id,i)=>{const on=value?.fill.type==='preset'&&value.fill.id===id;return <button type="button" key={id} data-background-preset={id} aria-label={labels[i]} data-tip={labels[i]} aria-pressed={on} className={`ed-bg-swatch${on?' is-on':''}`} style={{background:swatch(id)}} onClick={()=>onChange({...b,fill:{type:'preset',id}})}/>;})}</div>
 <input ref={picker} hidden type="file" accept="image/png,image/jpeg" aria-label="Image personnelle PNG ou JPG" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void onImport(f);}}/>
 {busy&&<p className="ps-help" role="status">Import de l’image…</p>}
 {b.fill.type==='image'&&<Segmented ariaLabel="Ajustement du fond" value={b.fill.fit} options={[{value:'cover',label:'Remplir'},{value:'contain',label:'Contenir'}]} onChange={fit=>{if(b.fill.type==='image')onChange({...b,fill:{...b.fill,fit}});}}/>}
 <button type="button" role="switch" aria-checked={balanced} disabled={busy} className={`ed-bg-link${balanced?' is-on':''}`} onClick={()=>onChange({...b,autoBalance:!balanced})}><Icon name="wand" size={14}/>Équilibrage auto</button>
 </PanelSection>
 <PanelSection title="Format">
 <Segmented className="ed-bg-ratios" ariaLabel="Ratio du fond" value={marginDraft?.ratio??b.ratio} options={BACKGROUND_RATIOS.map(value=>({value,label:value==='auto'?'Auto':value}))} onChange={ratio=>onChange({...b,ratio})}/>
 <MarginSlider value={b} revision={revision} busy={busy} onChange={(next,zero)=>onChange(next,zero?false:undefined)} onPreview={(next,zero)=>{setMarginDraft(next);setShadowDraft(zero?false:undefined);onMarginPreview?.(next,zero?false:undefined);}}/>
 {onPresentationShadowChange&&<div className="ed-bg-row"><span className="t-body t-2">Ombre</span><Toggle label="Ombre de présentation" checked={shadow} disabled={busy||(zeroAuto&&!shadow)} onChange={onPresentationShadowChange}/></div>}
 {onShadowStyleChange&&shadow&&<GroupedSlider label="Intensité" min={10} max={100} step={5} format={v=>`${v} %`} value={Math.round((shadowStyle??LEGACY_SHADOW_STYLE).opacity*100)} disabled={busy} onCommit={v=>onShadowStyleChange({...(shadowStyle??LEGACY_SHADOW_STYLE),opacity:v/100})}/>}
 {onShadowStyleChange&&shadow&&<GroupedSlider label="Douceur" min={1} max={17} format={v=>String(v)} value={(shadowStyle??LEGACY_SHADOW_STYLE).blur} disabled={busy} onCommit={v=>onShadowStyleChange({...(shadowStyle??LEGACY_SHADOW_STYLE),blur:v})}/>}
 <GroupedSlider label="Coins" min={0} max={64} format={v=>`${v} px`} value={b.radius??0} disabled={busy} onCommit={radius=>onChange({...b,radius})}/>
 {b.fill.type==='preset'&&BACKGROUND_PRESETS[b.fill.id as BackgroundPresetId]?.kind==='linear'&&<GroupedSlider label="Angle" min={0} max={355} step={5} format={v=>`${v}°`} value={b.angle??135} disabled={busy} onCommit={angle=>onChange({...b,angle})}/>}
 {onPresentationShadowChange&&zeroAuto&&<p className="ps-help ed-bg-hint">{shadow?'L’ombre ajoute un peu d’espace autour de la capture.':'Ajoutez une marge pour afficher l’ombre.'}</p>}
 </PanelSection>
 <PanelSection title="Alignement" last>
 <AlignmentGrid value={balanced?'center':b.alignment} onChange={alignment=>onChange({...b,alignment,...(balanced?{autoBalance:false}:{})})}/>
 </PanelSection>
 </GooeyScroll>
 <footer className="ed-bg-foot"><Button variant="ghost" onClick={()=>onChange(undefined)}>Retirer le fond</Button><Button variant="primary" disabled={busy} onClick={()=>{if(!value)onChange(b);onClose();}}>Appliquer</Button></footer>
 </aside>;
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

/** Slider du DS dont le geste entier (glisser, flèches) ne crée qu'une seule entrée d'historique. */
function GroupedSlider({label,value,min,max,step=1,format,disabled,onCommit}:{label:string;value:number;min:number;max:number;step?:number;format:(v:number)=>string;disabled?:boolean;onCommit:(v:number)=>void}){
 const [draft,setDraft]=useState<number|null>(null);
 const pending=useRef<number|null>(null);
 const commit=()=>{const v=pending.current;pending.current=null;setDraft(null);if(v!==null&&v!==value)onCommit(v);};
 return <div className={`ed-bg-grouped${disabled?' is-disabled':''}`} onPointerUp={commit} onKeyUp={commit} onBlur={commit} aria-disabled={disabled||undefined}>
  <Slider label={label} min={min} max={max} step={step} format={format} value={draft??value} onChange={v=>{if(disabled)return;pending.current=v;setDraft(v);}}/>
 </div>;
}
