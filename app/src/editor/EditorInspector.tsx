import { useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { Button, GooeyScroll, Icon, IconButton, Input, Kbd, PanelSection, Segmented, Slider, Toggle } from '../ds/components';
import { flip, reorderAnnotation, resize, rotate, updateAnnotation } from './model/ops';
import { TEXT_STYLES, type Annotation, type EditorDocument, type HexColor, type Rect, type TextStyle } from './model/types';
import { imageDimensions, imageLayers, resizeImage } from './imageLayers';
import { createWorkspace, reorderWorkspaceImage, workspaceDocumentForSave } from './workspace';
import { COLORLESS, selectionControls, type StyleControl, type StyleValue } from './inspector';
import { TOOLS, annotationIcon, annotationName, type ToolId } from './tools';
import { friendlyError } from './editorGestures';
import { fitTextBox } from './TextEditor';
import { Palette } from './Palette';
import { FontPicker } from './FontPicker';
import { missingLocalFonts, type FONT_CHOICES } from './localFonts';
import type { GestureSession } from './useEditorDocument';

/** Surligneur : épaisseur manuelle (sinon taille automatique, déduite du texte sous le trait). */
const HIGHLIGHTER_SIZE: StyleControl = { id: 'highlighterSize', kind: 'slider', label: 'Épaisseur', types: ['highlighter'], min: 4, max: 64, fallback: 20,
  format: v => `${Math.round(v)} px`, read: a => a.thickness, write: (a, v) => a.type === 'highlighter' ? { ...a, thickness: Number(v), autoSize: false } : a };
const TEXT_STYLE_NAMES: Record<TextStyle, string> = { plain: 'Sans effet', filled: 'Fond plein', outlined: 'Contour', shadow: 'Ombre portée', banner: 'Bannière', speech: 'Bulle', mono: 'Monospace' };
/** Aide contextuelle de l'inspecteur quand rien n'est sélectionné. */
const TOOL_HINTS: Partial<Record<ToolId, string>> = {
  select: 'Glissez pour sélectionner plusieurs annotations',
  text: 'Cliquez sur l’image pour écrire, ou tracez un cadre',
  rect: 'Maj : carré', ellipse: 'Maj : cercle', rectFill: 'Maj : carré',
  arrow: 'Maj : angles de 45°', line: 'Maj : angles de 45°',
  counter: 'Cliquez pour numéroter', crop: 'Entrée pour valider',
};

/**
 * État de l'inspecteur qui survit à son masquage (panneaux Arrière-plan / Reconnaissance,
 * tiroir refermé) : dimensions en cours de saisie, proportions, renommage et glisser des calques.
 */
export function useInspectorState(doc: EditorDocument | null, selectedImage: number | null) {
  const [resizeW, setResizeW] = useState('');
  const [resizeH, setResizeH] = useState('');
  const [keepImageRatio, setKeepImageRatio] = useState(true);
  useEffect(() => { setResizeW(''); setResizeH(''); }, [doc, selectedImage]);
  const layerDrag = useRef<{ id: string; base: EditorDocument } | null>(null);
  const [layerDrop, setLayerDrop] = useState<{ id: string; front: boolean } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; value: string; base: EditorDocument } | null>(null);
  const renameActive = useRef(false);
  return { resizeW, setResizeW, resizeH, setResizeH, keepImageRatio, setKeepImageRatio, layerDrag, layerDrop, setLayerDrop, renaming, setRenaming, renameActive };
}

export interface EditorInspectorProps {
  doc: EditorDocument;
  state: ReturnType<typeof useInspectorState>;
  tool: ToolId;
  selection: readonly string[];
  setSelection: Dispatch<SetStateAction<readonly string[]>>;
  setSelected: (id: string | null) => void;
  selected: string | null;
  selectedImage: number | null;
  sel: Annotation | null;
  commit: (d: EditorDocument) => void;
  latestDoc: MutableRefObject<EditorDocument | null>;
  color: HexColor;
  setChosenColor: (color: HexColor) => void;
  styleDefaults: Record<string, StyleValue>;
  styleDraft: GestureSession['styleDraft'];
  setStyleDraft: Dispatch<SetStateAction<GestureSession['styleDraft']>>;
  applyStyle: (control: StyleControl, value: StyleValue) => void;
  commitStyleDraft: () => void;
  highlighterThickness: number | null;
  setHighlighterThickness: (value: number | null) => void;
  textStyle: TextStyle;
  setTextStyle: (style: TextStyle) => void;
  textFontFamily: string;
  setTextFontFamily: (family: string) => void;
  fontChoices: typeof FONT_CHOICES;
  fontBusy: boolean;
  onImportFont: (file: File) => void;
  /** Polices importées pour cette session (une police manquante bloque l'export). */
  localFontFamilies: readonly string[] | undefined;
  cropRatio: number | null;
  setCropRatio: (ratio: number | null) => void;
  pendingCrop: Rect | null;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
  z: number;
  setZoom: (zoom: number | null) => void;
  setImageError: (message: string) => void;
  importBusy: boolean;
  onSelectImageLayer: (index: number) => void;
  onDeleteLayer: (a: Annotation) => void;
}

/** Inspecteur : réglages de la sélection ou de l'outil, texte, recadrage, couleur, image et calques. */
export function EditorInspector(p: EditorInspectorProps) {
  const { doc, state, tool, selection, setSelection, setSelected, selected, selectedImage, sel, commit, latestDoc, color, styleDefaults, styleDraft, textStyle, z } = p;
  const { resizeW, setResizeW, resizeH, setResizeH, keepImageRatio, setKeepImageRatio, layerDrag, layerDrop, setLayerDrop, renaming, setRenaming, renameActive } = state;
  const isSelected = (id: string) => selection.includes(id);
  const selAnns = doc.annotations.filter(a => selection.includes(a.id));
  const multi = selAnns.length > 1;
  const cur = TOOLS.find((t) => t.id === (sel?.type ?? (multi ? 'select' : tool))) ?? TOOLS[0];
  const styledType: string = sel?.type ?? (multi ? 'select' : tool);
  const styleTypes = selAnns.length ? [...new Set(selAnns.map(a => a.type))] : [tool];
  const controls = selectionControls(styleTypes);
  const controlValue = (c: StyleControl) => { const a = selAnns.find(x => (c.types as readonly string[]).includes(x.type)); return a ? c.read(a) : styleDefaults[c.id] ?? c.fallback; };
  const showPalette = !styleTypes.some(t => COLORLESS.has(t)) && !(tool === 'select' && !selAnns.length) && selectedImage === null;
  const missingFonts = missingLocalFonts(doc.annotations, new Set(p.localFontFamilies)).length > 0;
  const layers = useMemo(() => [...doc.annotations].reverse(), [doc]);

  // Renommage d'un calque (double-clic ou F2) : validé à Entrée ou en quittant le champ.
  const beginRename=(id:string,value:string)=>{renameActive.current=true;setRenaming({id,value,base:doc});};
  const finishRename=(accept:boolean)=>{
    if(!renameActive.current||!renaming)return;renameActive.current=false;setRenaming(null);
    const name=renaming.value.trim();
    // eslint-disable-next-line no-control-regex -- caractères de contrôle refusés dans un nom
    if(!accept||doc!==renaming.base||!name||name.length>128||/[\u0000-\u001f\u007f]/.test(name))return;
    if(renaming.id.startsWith('image:')){const i=Number(renaming.id.slice(6)),source=imageLayers(doc)[i];if(!source||source.name===name)return;commit(i===0?{...doc,image:{...source,name}}:{...doc,sources:doc.sources!.map((s,n)=>n===i-1?{...s,name}:s)});}
    else {const a=doc.annotations.find(a=>a.id===renaming.id);if(a&&a.name!==name)commit(updateAnnotation(doc,a.id,{...a,name}));}
  };
  const renameInput=(id:string)=><Input key={id} autoFocus aria-label="Nom du calque" maxLength={128} value={renaming!.value} onChange={e=>setRenaming(r=>r?{...r,value:e.target.value}:r)} onBlur={()=>finishRename(true)} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();finishRename(true);}if(e.key==='Escape'){e.preventDefault();finishRename(false);}}}/>;
  const reorderImage=(ordinal:number,index:number)=>{commit(workspaceDocumentForSave(reorderWorkspaceImage(createWorkspace(doc),ordinal,index)));};
  const dropImage=(ordinal:number,front:boolean)=>{
    const drag=layerDrag.current;layerDrag.current=null;setLayerDrop(null);
    if(drag?.base!==doc||!drag.id.startsWith('image:'))return;
    const from=Number(drag.id.slice(6)),order=createWorkspace(doc).imageOrder,remaining=order.filter(i=>i!==from);
    const target=remaining.indexOf(ordinal);if(target>=0)reorderImage(from,target+(front?1:0));
  };
  const dropLayer=(target:string,front:boolean)=>{
    const active=layerDrag.current;layerDrag.current=null;setLayerDrop(null);
    const d=latestDoc.current;
    if(!active||d!==active.base||active.id===target||active.id.startsWith('image:'))return;
    const remaining=d.annotations.filter(a=>a.id!==active.id);
    const at=remaining.findIndex(a=>a.id===target);if(at<0)return;
    const index=at+(front?1:0);
    if(d.annotations.findIndex(a=>a.id===active.id)!==index)commit(reorderAnnotation(d,active.id,index));
  };
  const selectLayer=(id:string,additive:boolean)=>{
    if(additive)setSelection(s=>s.includes(id)?s.filter(x=>x!==id):[...s.filter(x=>!x.startsWith('image:')),id]);
    else setSelected(id);
  };
  const toggleLayerFlag=(a:Annotation,flag:'hidden'|'locked')=>{
    const d=latestDoc.current;if(!d)return;
    const {[flag]:_old,...rest}=a;
    commit(updateAnnotation(d,a.id,(a[flag]?rest:{...a,[flag]:true}) as Annotation));
    if(!a[flag])setSelection(s=>s.filter(x=>x!==a.id));
  };
  const chooseTextStyle=(style:TextStyle)=>{
    p.setTextStyle(style);
    if (sel?.type === 'text' && sel.style !== style) commit(updateAnnotation(doc, sel.id, fitTextBox({ ...sel, style }, false)));
  };
  // Dimensions de l'image (ou du document entier sans image sélectionnée).
  const resizeTarget=selectedImage!==null?imageDimensions(doc,selectedImage):{w:doc.w,h:doc.h};
  const resizeWidth=Number(resizeW||Math.max(1,Math.round(resizeTarget.w)));
  const resizeHeight=Number(resizeH||Math.max(1,Math.round(resizeTarget.h)));
  const editSize=(axis:'w'|'h',text:string)=>{
    const n=Number(text.replace(/\s/g,'')),ok=Number.isFinite(n)&&n>0;
    if(axis==='w'){setResizeW(text);if(keepImageRatio&&ok)setResizeH(String(Math.max(1,Math.round(n*resizeTarget.h/resizeTarget.w))));}
    else {setResizeH(text);if(keepImageRatio&&ok)setResizeW(String(Math.max(1,Math.round(n*resizeTarget.w/resizeTarget.h))));}
  };
  /** Dimensions appliquées à la validation (Entrée ou sortie du champ), sans bouton dédié. */
  const applyResize=()=>{
    if(!resizeW&&!resizeH)return;
    const w=Number(resizeW.replace(/\s/g,'')||resizeTarget.w),h=Number(resizeH.replace(/\s/g,'')||resizeTarget.h);
    if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||w*h>67108864){p.setImageError('Dimensions refusées : entiers de 1 à 16 384 px.');setResizeW('');setResizeH('');return;}
    if(w===Math.round(resizeTarget.w)&&h===Math.round(resizeTarget.h)){setResizeW('');setResizeH('');return;}
    try{p.setZoom(z);commit(selectedImage!==null?resizeImage(doc,selectedImage,w,h):resize(doc,w,h));setResizeW('');setResizeH('');p.setImageError('');}
    catch(e){p.setImageError(friendlyError(e,'Ces dimensions ne peuvent pas être appliquées.'));}
  };
  /** Curseurs de l'inspecteur : aperçu continu, une seule entrée d'historique au relâchement. */
  const renderControl=(c:StyleControl)=>{
    const value=styleDraft?.control.id===c.id?styleDraft.value:controlValue(c);
    if(c.kind==='slider'){
      const v=Number(value);
      return <div key={c.id} className="ed-control" onPointerUp={p.commitStyleDraft} onKeyUp={p.commitStyleDraft} onBlur={p.commitStyleDraft}>
        <Slider label={c.label} value={v} min={c.min} max={Math.max(c.max,v)} step={c.step??1} format={c.format??(x=>String(x))}
          onChange={n=>p.setStyleDraft({control:c,value:n})}/>
      </div>;
    }
    if(c.kind==='toggle')return <div key={c.id} className="ps-row ed-control"><span className="t-sm t-2" style={{flex:1}}>{c.label}</span><Toggle label={c.label} checked={Boolean(value)} onChange={v=>p.applyStyle(c,v)}/></div>;
    return <div key={c.id} className="ps-row ed-control"><span className="t-sm t-2" style={{width:72,flex:'none'}}>{c.label}</span>
      <Segmented<string> className="ed-control__choice" ariaLabel={c.label} value={String(value)} options={c.options.map(o=>({value:o.value,label:o.label,icon:o.icon}))} onChange={v=>p.applyStyle(c,v)}/></div>;
  };
  const sizeKeys=(e:React.KeyboardEvent<HTMLInputElement>)=>{if(e.key==='Enter'){e.preventDefault();applyResize();}if(e.key==='Escape'){e.preventDefault();setResizeW('');setResizeH('');}};
  const sizeBlur=(e:React.FocusEvent<HTMLInputElement>)=>{if(!e.currentTarget.closest('.ed-image-size')?.contains(e.relatedTarget as Node))applyResize();};

  return <aside className="ps-panel ed-panel" aria-label="Inspecteur"><GooeyScroll ariaLabel="Propriétés de l’éditeur" className="ed-panel-scroll">
    <PanelSection>
      <div className="ed-inspector-head">
        <Icon name={cur.icon} /><span className="t-h3">{multi?`${selAnns.length} annotations`:cur.label}</span>{!multi&&<span style={{ marginLeft: 'auto' }}><Kbd keys={cur.key} /></span>}
      </div>
      <p className="t-sm t-3">{selectedImage!==null?`Sélection : ${imageLayers(doc)[selectedImage].name??`Image ${selectedImage+1}`}`:sel ? `Sélection : ${sel.name??annotationName(sel)}${'w' in sel ? ` · ${Math.round(sel.w)} × ${Math.round(sel.h)}` : ''}` : multi ? 'Maj+clic pour ajouter ou retirer' : TOOL_HINTS[tool] ?? 'Aucune sélection'}</p>
    </PanelSection>
    {(controls.length>0||(styleTypes.length===1&&styleTypes[0]==='highlighter'))&&<PanelSection title="Style">
      {controls.map(c=>renderControl(c))}
      {styleTypes.length===1&&styleTypes[0]==='highlighter'&&<>
        {renderControl(HIGHLIGHTER_SIZE)}
        <Button size="sm" variant="ghost" icon="wand" aria-label="Taille automatique" aria-pressed={sel?.type==='highlighter'?sel.autoSize:p.highlighterThickness===null}
          onClick={() => { p.setHighlighterThickness(null); if (sel?.type === 'highlighter' && !sel.autoSize) commit(updateAnnotation(doc, sel.id, { ...sel, autoSize: true })); }}>Taille automatique</Button>
      </>}
    </PanelSection>}
    {styledType === 'text' && <PanelSection title="Texte" aside={<span className="t-xs t-3">Double-clic : modifier</span>}>
      <FontPicker busy={p.fontBusy} onImport={p.onImportFont} choices={p.fontChoices}
        value={(sel?.type === 'text' ? sel.style : textStyle) === 'mono' ? 'Geist Mono Variable' : sel?.type === 'text' ? sel.fontFamily : p.textFontFamily}
        onChange={fontFamily=>{
          if(!p.fontChoices.some(f=>f.family===fontFamily))return;
          p.setTextFontFamily(fontFamily);
          // Only an explicit font edit exits legacy mono; opening is inert.
          if(textStyle==='mono')p.setTextStyle('plain');
          if(sel?.type==='text')commit(updateAnnotation(doc,sel.id,fitTextBox({...sel,fontFamily,
            style:sel.style==='mono'?'plain':sel.style},false)));
        }} />
      {missingFonts&&<span role="alert" className="t-sm ed-warn">Police manquante : réimportez-la pour exporter.</span>}
      <div className="ed-text-styles" role="radiogroup" aria-label="Style de texte" onKeyDown={e=>{
        const list:TextStyle[]=TEXT_STYLES.filter(s=>s!=='mono'),cur=list.indexOf(sel?.type==='text'?sel.style:textStyle),d=['ArrowRight','ArrowDown'].includes(e.key)?1:['ArrowLeft','ArrowUp'].includes(e.key)?-1:0;
        if(!d)return;e.preventDefault();const next=list[(Math.max(0,cur)+d+list.length)%list.length];chooseTextStyle(next);e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[list.indexOf(next)]?.focus();}}>
        {TEXT_STYLES.filter(style=>style!=='mono').map(style=>{const on=(sel?.type==='text'?sel.style:textStyle)===style;return <button key={style} type="button" role="radio" aria-checked={on} tabIndex={on?0:-1}
          aria-label={TEXT_STYLE_NAMES[style]} data-tip={TEXT_STYLE_NAMES[style]} className={`ed-text-style${on?' is-on':''}`} onClick={()=>chooseTextStyle(style)}>
          <span className={`ed-text-style__sample ed-text-style__sample--${style}`} style={{['--ink' as string]:sel?.color??color}}>Aa</span>
        </button>;})}
      </div>
    </PanelSection>}
    {styledType === 'crop' && <PanelSection title="Recadrage">
      <Segmented<string> ariaLabel="Ratio de recadrage" value={p.cropRatio===null?'free':String(p.cropRatio)}
        options={[{value:'free',label:'Libre'},{value:'1',label:'1:1'},{value:String(16/9),label:'16:9'},{value:String(4/3),label:'4:3'}]}
        onChange={(v)=>p.setCropRatio(v==='free'?null:Number(v))} />
      {p.pendingCrop ? <div className="ed-crop-actions"><Button variant="primary" aria-label="Valider le recadrage" onClick={p.onApplyCrop}>Valider <Kbd keys="Entrée"/></Button><Button variant="ghost" aria-label="Annuler le recadrage" onClick={p.onCancelCrop}>Annuler</Button></div>
        : <p className="t-sm t-3">Tracez la zone à conserver.</p>}
    </PanelSection>}
    {showPalette&&<Palette color={sel?.color ?? selAnns[0]?.color ?? color} onChange={(value) => {
      const next = value as HexColor;
      p.setChosenColor(next);
      const d = latestDoc.current; if (!d || !selAnns.length) return;
      let changed = false;
      const annotations = d.annotations.map(a => selection.includes(a.id) && a.color !== next ? (changed = true, { ...a, color: next }) : a);
      if (changed) commit({ ...d, annotations });
    }} />}
    {/* E8/E9 : réglages de l'image seulement sans annotation sélectionnée (ou image sélectionnée). */}
    {selAnns.length===0&&<PanelSection title="Image" aside={<span className="t-mono t-3">{Math.round(resizeTarget.w)} × {Math.round(resizeTarget.h)}</span>}>
      <div className="ed-image-row">
        <div className="ed-image-actions">
          <IconButton icon="rotate" size="sm" label="Rotation 90°" onClick={()=>commit(rotate(doc))} />
          <IconButton icon="flip" size="sm" label="Retournement horizontal" onClick={()=>commit(flip(doc,'horizontal'))} />
          <IconButton icon="flip" size="sm" className="ed-flip-vertical" label="Retournement vertical" onClick={()=>commit(flip(doc,'vertical'))} />
        </div>
        <div className="ed-image-size">
          <Input size="sm" mono aria-label="Largeur image" leadingIcon={undefined} trailing="L" value={resizeW||String(resizeWidth)} onChange={e=>editSize('w',e.target.value)} onKeyDown={sizeKeys} onBlur={sizeBlur} />
          <IconButton icon={keepImageRatio?'lock':'unlock'} size="sm" label="Conserver les proportions" active={keepImageRatio} onClick={()=>{setKeepImageRatio(k=>!k);setResizeW('');setResizeH('');}} />
          <Input size="sm" mono aria-label="Hauteur image" trailing="H" value={resizeH||String(resizeHeight)} onChange={e=>editSize('h',e.target.value)} onKeyDown={sizeKeys} onBlur={sizeBlur} />
        </div>
      </div>
      {p.importBusy&&<p role="status" className="t-sm t-3">Import en cours…</p>}
    </PanelSection>}
  </GooeyScroll>
  {/* Calques collés en bas de l'inspecteur : toujours visibles, défilement propre. */}
  <GooeyScroll ariaLabel="Défilement des calques" className="ed-panel-layers">
    <PanelSection title={`Calques · ${doc.annotations.length+imageLayers(doc).length}`} last>
      <div className="ed-layers" role="list" aria-label="Calques">
        {layers.map((a) => renaming?.id===a.id ? renameInput(a.id) : (
          <div key={a.id} role="listitem" draggable aria-pressed={isSelected(a.id)} data-layer-id={a.id} tabIndex={0} aria-label={a.name??annotationName(a)}
            className={`ed-layer${isSelected(a.id) ? ' is-on' : ''}${a.hidden?' is-hidden':''}${layerDrop?.id===a.id?layerDrop.front?' ed-layer--front':' ed-layer--back':''}`}
            onDragStart={e=>{layerDrag.current={id:a.id,base:doc};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',a.id);}}
            onDragOver={e=>{if(layerDrag.current?.base!==doc)return;e.preventDefault();e.dataTransfer.dropEffect='move';const r=e.currentTarget.getBoundingClientRect();setLayerDrop({id:a.id,front:e.clientY<r.top+r.height/2});}}
            onDrop={e=>{e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();dropLayer(a.id,e.clientY<r.top+r.height/2);}}
            onDragEnd={()=>{layerDrag.current=null;setLayerDrop(null);}}
            onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();selectLayer(a.id,e.shiftKey);}if(e.key==='F2'){e.preventDefault();e.stopPropagation();beginRename(a.id,a.name??annotationName(a));}if(e.key==='Escape'){layerDrag.current=null;setLayerDrop(null);}if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation();const i=doc.annotations.findIndex(x=>x.id===a.id),next=i+(e.key==='ArrowUp'?1:-1);if(next>=0&&next<doc.annotations.length)commit(reorderAnnotation(doc,a.id,next));}}}
            onDoubleClick={()=>beginRename(a.id,a.name??annotationName(a))} onClick={e => selectLayer(a.id,e.shiftKey)}>
            <span className="ed-layer__thumb" style={{color:COLORLESS.has(a.type)?undefined:a.color}}><Icon name={annotationIcon(a)} size={14} /></span>
            <span className="ed-layer__name t-sm">{a.name??annotationName(a)}</span>
            <span className="ed-layer__tools">
              <IconButton icon={a.locked?'lock':'unlock'} size="sm" className={a.locked?'is-set':undefined} label={a.locked?'Déverrouiller':'Verrouiller'} onClick={e=>{e.stopPropagation();toggleLayerFlag(a,'locked');}} />
              <IconButton icon={a.hidden?'eye-off':'eye'} size="sm" className={a.hidden?'is-set':undefined} label={a.hidden?'Afficher':'Masquer'} onClick={e=>{e.stopPropagation();toggleLayerFlag(a,'hidden');}} />
              <IconButton icon="trash" size="sm" label="Supprimer le calque" disabled={a.locked} onClick={e=>{e.stopPropagation();p.onDeleteLayer(a);}} />
            </span>
          </div>
        ))}
        {createWorkspace(doc).imageOrder.map(index=>{const source=imageLayers(doc)[index];return renaming?.id===`image:${index}`?renameInput(`image:${index}`):<div key={`image:${index}`} role="listitem" draggable tabIndex={0} aria-label={source.name??`Image ${index+1}`}
          onDragStart={e=>{layerDrag.current={id:`image:${index}`,base:doc};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',`image:${index}`);}}
          onDragOver={e=>{if(layerDrag.current?.base===doc&&layerDrag.current.id.startsWith('image:')){e.preventDefault();e.dataTransfer.dropEffect='move';}}}
          onDrop={e=>{e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();dropImage(index,e.clientY<r.top+r.height/2);}}
          onDragEnd={()=>{layerDrag.current=null;setLayerDrop(null);}}
          className={`ed-layer ed-image-layer${selected===`image:${index}`?' is-on':''}`} data-image-index={index}
          aria-pressed={selected===`image:${index}`} onDoubleClick={()=>beginRename(`image:${index}`,source.name??`Image ${index+1}`)} onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();p.onSelectImageLayer(index);}if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation();const order=createWorkspace(doc).imageOrder,next=order.indexOf(index)+(e.key==='ArrowUp'?1:-1);if(next>=0&&next<order.length)reorderImage(index,next);}if(e.key==='F2'){e.preventDefault();e.stopPropagation();beginRename(`image:${index}`,source.name??`Image ${index+1}`);}}} onClick={()=>p.onSelectImageLayer(index)}>
          <span className="ed-layer__thumb"><Icon name="image" size={14}/></span><span className="ed-layer__name t-sm">{source.name??`Image ${index+1}`}</span>
        </div>;}).reverse()}
      </div>
    </PanelSection>
  </GooeyScroll></aside>;
}
