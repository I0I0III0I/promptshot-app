import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getSettings as readEditorDefaults } from '../settings/api';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import type Konva from 'konva';
import { Divider, FloatingBar, Icon, IconButton, Button, GooeyButton, GooeyScroll, TitleBar, Menu, EmptyState, useOptionalToast } from '../ds/components';
import { addAnnotation, removeAnnotation, updateAnnotation } from './model/ops';
import { createWorkspace, workspaceDocumentForSave, setWorkspaceCrop } from './workspace';
import { RecognitionPanel, type OcrRegions, type RecognitionSnapshot } from './RecognitionPanel';
import { BackgroundPanel } from './BackgroundPanel';
import { BackgroundPreview } from './BackgroundPreview';
import { presentationGeometry, SOFT_SHADOW_STYLE } from './presentationShadow';
import { backgroundContentSize } from './backgroundContentSize';
import type { Background, PresentationShadowStyle } from './model/types';
import { call, reported } from '../ipc';
import { animateOut } from '../capture/motion';
import { canRedo, canUndo } from './model/history';
import { receiveAssignment } from './assignment';
import { createOpeningTrace, type OpeningTrace } from './openingTrace';
import type { Annotation, EditorDocument, HexColor, TextAnnotation, TextStyle } from './model/types';
import { AVAILABLE, TOOLS, type ToolId } from './tools';
import { nextZoom } from './view';
import { LocalFonts, FONT_CHOICES, missingLocalFonts } from './localFonts';
import { ConfirmClose } from './ConfirmClose';
import './editor.css';
import { type StyleControl, type StyleValue } from './inspector';
import { captureTitle, friendlyError, pasteAnnotations, removeSelection, translateSelection, visibleDocument } from './editorGestures';
import { TextEditor, fitTextBox } from './TextEditor';
import type { Assignment, ProjectAssignment } from './editorIpc';
import { newId } from './annotationIds';
import { startupMarks, useDragFrameProbe, useEditorQaReport } from './editorInstrumentation';
import { useStableHandlers } from './editorHooks';
import { useEditorDocument } from './useEditorDocument';
import { useThemeColors } from './useThemeColors';
import { useEditorCamera } from './useEditorCamera';
import { usePreviewComposite } from './usePreviewComposite';
import { useStageGestures } from './useStageGestures';
import { useEditorShortcuts } from './useEditorShortcuts';
import { useEditorIO } from './useEditorIO';
import { EditorStage } from './EditorStage';
import { EditorInspector, useInspectorState } from './EditorInspector';

/** Replis canvas (Konva) quand la variable CSS est illisible ; ombre de page noire. */
const STAGE_FALLBACKS = { page: '#111', pageShadow: '#000', guide: '#FF5FA2' } as const;

/** Fenêtre d'éditeur : préparée à l'avance, elle attend la capture à afficher. */
export function EditorWindow() {
  const [id, setId] = useState<Assignment | null>(null);
  const assigned=useRef(false);
  const openingTrace=useRef<OpeningTrace>();
  const [error,setError]=useState('');
  useEffect(() => {
    return receiveAssignment(
      (receive) => listen<Assignment>('editor-load', (e) => receive(e.payload)).then(unlisten=>{
        startupMarks.listener_ready=performance.now();return unlisten;
      }),
      () => { startupMarks.pending_begin=performance.now();return call('editor_pending').then(id=>{
        startupMarks.pending_done=performance.now();return id;
      }); },
      (id) => {
        if(assigned.current)return;
        assigned.current=true;
        if(typeof id==='object' && 'opening_trace_id' in id){
          openingTrace.current=createOpeningTrace(id.opening_trace_id,id.id);
          openingTrace.current?.mark('assignment_received');
        }
        startupMarks.assignment_received=performance.now();setId((cur) => cur ?? id);
      },
      (error) => {setError(String(error));void call('editor_ready', {});},
    );
  }, []);
  return id !== null ? <Editor id={typeof id==='number'?id:'id' in id?id.id:0} project={typeof id==='object'&&'json' in id?id:undefined} openingTrace={openingTrace.current} /> : error ? <LoadFailure message={friendlyError(error,'La capture demandée n’est plus disponible.')} /> : null;
}

/** E3 : échec d'ouverture illustré, outils absents, seules actions utiles proposées. */
function LoadFailure({message,onOpen}:{message:string;onOpen?:()=>void}){
  const win=getCurrentWindow();
  return <div className="ed-root">
    <TitleBar title="PromptShot" icon="image" onMinimize={()=>win.minimize()} onClose={()=>void win.close()} />
    <div className="ed-failure" role="alert">
      <EmptyState icon="warn" title="Impossible d’ouvrir cette capture" text={message}
        action={<div className="ed-failure__actions">{onOpen&&<Button icon="folder" onClick={onOpen}>Ouvrir un projet…</Button>}<Button variant="ghost" onClick={()=>void win.close()}>Fermer la fenêtre</Button></div>} />
    </div>
  </div>;
}

/**
 * Éditeur d'une capture ou d'un projet : assemble le document (historique et session de geste),
 * les entrées / sorties, la caméra, les gestes de la scène, le clavier, le canevas et l'inspecteur.
 */
export function Editor({ id, project, openingTrace }: { id: number; project?: ProjectAssignment; openingTrace?:OpeningTrace }) {
  openingTrace?.mark('editor_render');
  const [tool, setTool] = useState<ToolId>('rect');
  // E6 : sélection multiple. `selected` reste l'élément principal (dernier choisi) pour le rendu
  // existant ; isSelected(id) répond pour toute la sélection.
  const [selection, setSelection] = useState<readonly string[]>([]);
  const selected = selection.length ? selection[selection.length-1] : null;
  const setSelected = useCallback((id: string | null) => setSelection(id ? [id] : []), []);
  const selectedImage=selected?.startsWith('image:')?Number(selected.slice(6)):null;
  const { hist, doc, latestDoc, dispatch, commit, session, setters, previewDoc } = useEditorDocument(selection);
  const { marginPreview, livePrivacy, styleDraft, textEdit } = session;
  const { setMarginPreview, setStyleDraft, setTextEdit } = setters;
  const [chosenColor, setChosenColor] = useState<HexColor | null>(null);
  // Valeurs des prochains tracés, une par réglage de l'inspecteur (extensible : inspector.ts).
  const [styleDefaults, setStyleDefaults] = useState<Record<string, StyleValue>>({});
  // Réglages > Reconnaissance de texte : langue demandée à l'ouverture du panneau.
  const [ocrLanguage, setOcrLanguage] = useState<import('../settings/model').OcrLanguageSetting>('auto');
  const thickness = Number(styleDefaults.thickness ?? 4);
  // Réglages > Éditeur (S1) : outil et épaisseur au lancement, sans écraser un choix déjà fait.
  useEffect(() => {
    let live = true;
    readEditorDefaults().then(s => {
      if (!live) return;
      setTool(t => t === 'rect' ? s.editorDefaultTool : t);
      setStyleDefaults(d => d.thickness === undefined ? { ...d, thickness: s.editorThickness } : d);
      setOcrLanguage(s.ocrLanguage);
    }).catch(reported('éditeur : réglages par défaut'));
    return () => { live = false; };
  }, []);
  const [highlighterThickness, setHighlighterThickness] = useState<number | null>(null);
  const [textStyle, setTextStyle] = useState<TextStyle>('plain');
  // Both families are bundled locally by main.tsx; no system/font network lookup.
  const [textFontFamily, setTextFontFamily] = useState('Geist Variable');
  const localFonts=useRef<LocalFonts>();
  const [fontChoices,setFontChoices]=useState(FONT_CHOICES);
  useEffect(()=>()=>localFonts.current?.dispose(),[]);
  const [cropRatio, setCropRatio] = useState<number | null>(null);
  const main = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const tr = useRef<Konva.Transformer>(null);
  const textFrameBacking = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Node>());
  const colors = useThemeColors(root);
  const { zoom, setZoom, pan, setPan, setCameraFrame, view, frame, z, origin, resetView } = useEditorCamera(main, doc);
  const [recognition,setRecognition]=useState(false);
  const [backgroundOpen,setBackgroundOpen]=useState(false);
  const [editingContent,setEditingContent]=useState(false);
  // E1 : inspecteur repliable ; en fenêtre étroite il devient un tiroir superposé.
  const [narrow,setNarrow]=useState(()=>typeof window!=='undefined'&&window.innerWidth<960);
  const [panelOpen,setPanelOpen]=useState(true);
  const [drawerOpen,setDrawerOpen]=useState(false);
  useEffect(()=>{const on=()=>setNarrow(window.innerWidth<960);window.addEventListener('resize',on);return ()=>window.removeEventListener('resize',on);},[]);
  const inspectorVisible=narrow?drawerOpen:panelOpen;
  const [projectMenu,setProjectMenu]=useState(false);
  const [dropping,setDropping]=useState(false);
  const [ocrRegions,setOcrRegions]=useState<OcrRegions|null>(null);
  const toast=useOptionalToast();
  const notify = (text: string, opts?: Parameters<NonNullable<typeof toast>['show']>[1]) => { toast?.show(text, opts); };
  const assetEpoch=useRef(0);
  useLayoutEffect(()=>{assetEpoch.current++;},[doc]);
  const clipboard=useRef<{items:Annotation[];pastes:number}|null>(null);
  const nudge=useRef<{doc:EditorDocument;at:number}|null>(null);
  // Un glisser (annotation ou image) est en cours : la sortie attend sa fin.
  const dragging = useRef(false);
  const frameProbe = useDragFrameProbe(dragging);
  const color = (chosenColor ?? colors.red) as HexColor;

  const io = useEditorIO({
    id, project, openingTrace, doc, latestDoc, dispatch, commit, viewWidth: view.w, frame, setCameraFrame, setOcrLanguage,
    notify, hasToast: !!toast, ink: colors.ink, root,
    // X3 : sortie animée (jetons DS), immédiate en mouvement réduit.
    animateClose: () => animateOut(root.current,'ps-anim-pop-out',140), gestureBusy: () => gestures.busy(), assetEpoch,
    changeBackground: (background, shadow) => changeBackground(background, shadow), localFonts, selected,
    textStyle, setTextStyle, setTextFontFamily, setFontChoices,
  });
  const { img, setImageError, sourceCanvases } = io;
  const inspector = useInspectorState(doc, selectedImage);
  useEffect(()=>{setRecognition(false);},[id,project]);
  useEffect(()=>{setBackgroundOpen(false);setEditingContent(false);assetEpoch.current++;},[id,project]);

  /** E2 : saisie directe ; `auto` = cadre qui épouse le texte (création par simple clic). */
  const beginTextEdit = (a: TextAnnotation, created: boolean, auto = false) => {
    setSelection(created ? [] : [a.id]); setTextEdit({ id: a.id, draft: a, created, auto });
  };
  const gestures = useStageGestures({
    doc, latestDoc, previewDoc, commit, tool, img, selection, setSelection, setSelected, z, origin, frame, pan, setPan,
    styleDefaults, color, thickness, highlighterThickness, textStyle, textFontFamily, cropRatio, textEdit, beginTextEdit,
    setLivePrivacy: setters.setLivePrivacy, setLiveImage: setters.setLiveImage, nodes, dragging, onAnnotationDragStart: frameProbe.start,
  });
  const { draft, pendingCrop } = gestures;
  const { preview, lastPrivacy } = usePreviewComposite({ doc, previewDoc, draft, img, sources: sourceCanvases, ink: colors.ink });
  const resolveAsset=useCallback((ref:string)=>sourceCanvases.current.get(ref),[sourceCanvases]);
  // Immutable document identity + private source-map snapshot, never Stage/preview
  // or original encoded project bytes. Adapters own final crop/privacy rendering.
  const recognitionSnapshot=useMemo<RecognitionSnapshot|null>(()=>doc&&img?{
    doc:visibleDocument(doc),source:img,sources:new Map(sourceCanvases.current),
    colors:colors.ink,
  }:null,[doc,img,sourceCanvases,colors.ink]);

  const closeBackground=()=>{setMarginPreview(null);setBackgroundOpen(false);assetEpoch.current++;root.current?.querySelector<HTMLButtonElement>('[aria-label="Arrière-plan"]')?.focus();};
  const closeRecognition=()=>{setRecognition(false);root.current?.querySelector<HTMLButtonElement>('[aria-label="Copier le texte ou un QR code"]')?.focus();};

  // Calques verrouillés : ni sélectionnables ni déplaçables sur le canevas.
  useEffect(() => {
    for (const a of doc?.annotations ?? []) { const n = nodes.current.get(a.id); if (typeof n?.listening !== 'function') continue; if (n && a.locked) { n.draggable(false); n.listening(false); } else if (n && !n.listening() && !a.locked && n.getAttr('annId')) { n.listening(true); n.draggable(true); } }
  });
  // Poignées de transformation sur la sélection.
  // Sélection multiple : un seul cadre englobant (sans redimensionnement) pour tout le groupe.
  useEffect(() => {
    const list = textEdit ? [] : selection.filter(id => {
      if (id.startsWith('image:')) return true;
      const a = doc?.annotations.find(x => x.id === id);
      return !!a && !a.hidden && (selection.length > 1 || !['arrow','line'].includes(a.type));
    }).map(id => nodes.current.get(id)).filter((n): n is Konva.Node => !!n);
    tr.current?.nodes(list);
    textFrameBacking.current?.nodes(list.length === 1 ? list : []);
    tr.current?.getLayer()?.batchDraw();
  }, [selection, doc, textEdit]);

  const selectedAnnotations = (d: EditorDocument | null = latestDoc.current) => d ? d.annotations.filter(a => selection.includes(a.id)) : [];
  /** Réglage d'inspecteur : toute la sélection en une entrée d'historique, et valeur des prochains tracés. */
  const applyStyle = (control: StyleControl, value: StyleValue) => {
    setStyleDefaults(d => ({ ...d, [control.id]: value }));
    const d = latestDoc.current; if (!d) return;
    const write = control.write as (a: Annotation, v: StyleValue) => Annotation;
    let changed = false;
    const annotations = d.annotations.map(a => {
      if (!selection.includes(a.id) || !(control.types as readonly string[]).includes(a.type)) return a;
      const written = write(a, value);
      // Texte : le cadre grandit si la nouvelle taille fait passer des lignes à la ligne.
      const next = written.type === 'text' && written !== a ? fitTextBox(written, false) : written;
      if (JSON.stringify(next) !== JSON.stringify(a)) changed = true;
      return next;
    });
    if (changed) commit({ ...d, annotations });
  };
  const commitStyleDraft=()=>{const d=styleDraft;if(!d)return;setStyleDraft(null);if(d.control.id==='highlighterSize')setHighlighterThickness(Number(d.value));applyStyle(d.control,d.value);};
  const deleteSelection = () => {
    const d = latestDoc.current; if (!d) return;
    const ids = new Set(selectedAnnotations(d).filter(a => !a.locked).map(a => a.id)); if (!ids.size) return;
    const next = removeSelection(d, ids); commit(next); setSelection([]);
    notify(ids.size > 1 ? `${ids.size} annotations supprimées` : 'Annotation supprimée', { action: { label: 'Annuler', onClick: () => { if (latestDoc.current === next) dispatch({ type: 'undo' }); } } });
  };
  /** Suppression depuis la liste des calques (bouton corbeille d'un calque). */
  const deleteLayer = (a: Annotation) => {
    if (!doc) return;
    setSelection([a.id]); const next = removeSelection(doc, new Set([a.id])); commit(next); setSelection([]);
    notify('Annotation supprimée', { action: { label: 'Annuler', onClick: () => { if (latestDoc.current === next) dispatch({ type: 'undo' }); } } });
  };
  const copySelection = () => {
    const items = selectedAnnotations(); if (!items.length) return false;
    clipboard.current = { items, pastes: 0 }; return true;
  };
  const pasteClipboard = () => {
    const d = latestDoc.current, c = clipboard.current; if (!d || !c?.items.length) return;
    c.pastes++;
    const { doc: next, ids } = pasteAnnotations(d, c.items, 16 * c.pastes / Math.max(z, 0.25), newId);
    commit(next); setSelection(ids);
  };
  const nudgeSelection = (dx: number, dy: number) => {
    const d = latestDoc.current; if (!d) return;
    const next = translateSelection(d, new Set(selection), dx, dy); if (next === d) return;
    const now = performance.now(), last = nudge.current;
    dispatch({ type: last && last.doc === d && now - last.at < 800 ? 'replace' : 'commit', doc: next });
    nudge.current = { doc: next, at: now };
  };
  const applyCrop = () => {
    if (!doc || !pendingCrop) return;
    commit(workspaceDocumentForSave(setWorkspaceCrop(createWorkspace(doc), pendingCrop)));
    gestures.setCropPreview(null); setCameraFrame(pendingCrop); setZoom(null); setPan({ x: 0, y: 0 });
  };
  const finishTextEdit = () => {
    const edit = textEdit; if (!edit) return;
    setTextEdit(null);
    const d = latestDoc.current; if (!d) return;
    const draft = edit.draft, empty = !draft.text.trim();
    if (edit.created) { if (!empty) { commit(addAnnotation(d, { ...draft, x: Math.round(draft.x), y: Math.round(draft.y), w: Math.max(2, Math.round(draft.w)), h: Math.max(2, Math.round(draft.h)) })); setSelection([draft.id]); } return; }
    const old = d.annotations.find(a => a.id === edit.id); if (!old) return;
    if (empty) { commit(removeAnnotation(d, edit.id)); setSelection([]); return; }
    if (JSON.stringify(old) !== JSON.stringify(draft)) commit(updateAnnotation(d, edit.id, draft));
    setSelection([edit.id]);
  };
  const changeBackground=(background:Background|undefined,shadow?:boolean)=>{
    const d=latestDoc.current;if(!d)return;
    try{
      const {w,h}=backgroundContentSize(d);
      const presentationShadow=shadow??d.presentationShadow;
      presentationGeometry(w,h,background,presentationShadow);
      if(background?.fill.type==='image'&&d.image.w*d.image.h+(d.sources??[]).reduce((n,s)=>n+s.w*s.h,0)+background.fill.w*background.fill.h>134217728)throw new Error('Trop d’images dans ce document : 128 mégapixels au total au maximum.');
      const {background:old,...rest}=d;
      const next=background?{...rest,background,...(shadow!==undefined?{presentationShadow}: {})}:rest;
      if(JSON.stringify(old)===JSON.stringify(background)&&(d.presentationShadow??false)===(presentationShadow??false))return;
      assetEpoch.current++;setImageError('');commit(next);setEditingContent(false);
    }catch{setImageError('Fond refusé : l’image finale dépasserait la taille maximale (16 384 px de côté).');}
  };
  const changePresentationShadow=(enabled:boolean)=>{
    const d=latestDoc.current;if(!d||(d.presentationShadow??false)===enabled)return;
    try{
      const {w,h}=backgroundContentSize(d);
      presentationGeometry(w,h,d.background,enabled);
      // Première activation sans style : défaut adouci, écrit dans le document (les anciens
      // .pshot qui ont déjà l'ombre sans style gardent l'ancien rendu).
      const style=enabled&&!d.presentationShadowStyle?{presentationShadowStyle:SOFT_SHADOW_STYLE}:{};
      assetEpoch.current++;setImageError('');commit({...d,presentationShadow:enabled,...style});setEditingContent(false);
    }catch{setImageError('Ombre refusée : l’image finale dépasserait la taille maximale (16 384 px de côté).');}
  };
  const changeShadowStyle=(style:PresentationShadowStyle)=>{
    const d=latestDoc.current;if(!d||JSON.stringify(d.presentationShadowStyle)===JSON.stringify(style))return;
    assetEpoch.current++;setImageError('');commit({...d,presentationShadowStyle:style});setEditingContent(false);
  };
  const previewMargins=(background:Background|null,shadow?:boolean)=>{
    if(!background){setMarginPreview(null);return;}
    const d=latestDoc.current;if(!d)return;
    try{const {w,h}=backgroundContentSize(d);const presentationShadow=shadow??d.presentationShadow;presentationGeometry(w,h,background,presentationShadow);setMarginPreview({base:d,background,presentationShadow});setImageError('');}
    catch{setImageError('Fond refusé : l’image finale dépasserait la taille maximale (16 384 px de côté).');}
  };
  const chooseTool = (id: ToolId) => { setTool(id); if (id !== 'select') setSelected(null); setRecognition(false); setBackgroundOpen(false); assetEpoch.current++; setEditingContent(true); };
  /** Calque d'image choisi dans la liste : outil Sélection, image sélectionnée. */
  const selectImageLayer = (index: number) => { setTool('select'); setSelected(`image:${index}`); setEditingContent(true); };
  const editText = (a: TextAnnotation) => { setEditingContent(true); beginTextEdit(a, false); };

  const sel = selection.length === 1 ? doc?.annotations.find((a) => a.id === selected) ?? null : null;
  useEditorShortcuts({
    closePromptOpen: () => !!io.closeAnswer.current,
    projectMenu, closeProjectMenu: () => setProjectMenu(false),
    recognition, closeRecognition, backgroundOpen, closeBackground, loadError: !!io.loadError,
    save: saveAs => void io.saveProject(saveAs), open: () => void io.openProject(),
    textEditing: !!textEdit, holdSpace: gestures.holdSpace, releaseSpace: gestures.releaseSpace,
    undo: () => dispatch({ type: 'undo' }), redo: () => dispatch({ type: 'redo' }),
    zoom: direction => setZoom(nextZoom(z, direction)), resetView,
    selectAll: doc ? () => setSelection(doc.annotations.filter(a=>!a.hidden&&!a.locked).map(a=>a.id)) : null,
    copy: () => { if (!copySelection()) void io.output('copy'); else notify(selection.length>1?`${selection.length} annotations copiées`:'Annotation copiée'); },
    canPaste: () => !!clipboard.current?.items.length, paste: pasteClipboard,
    duplicate: () => { if (copySelection()) pasteClipboard(); },
    hasSelectedAnnotations: !!doc?.annotations.some(a=>selection.includes(a.id)), deleteSelection, nudge: nudgeSelection,
    confirmCrop: tool === 'crop' && pendingCrop ? applyCrop : null,
    editSelectedText: sel?.type === 'text' && !sel.locked ? () => beginTextEdit(sel, false) : null,
    escape: () => { gestures.cancelGestures(); setSelected(null); },
    chooseToolFromKey: id => { setTool(id); if(id!=='select')setSelected(null);setBackgroundOpen(false);assetEpoch.current++;setEditingContent(true); },
  });

  // Gestionnaires des annotations du canevas : identité stable, pour que leurs nœuds restent mémoïsés.
  const annotationHandlers = useStableHandlers({
    onDragStart: gestures.onDragStart, onDragEnd: gestures.onDragEnd, onTransformEnd: gestures.onTransformEnd, onPrivacyGesture: gestures.onPrivacyGesture,
  });

  useEditorQaReport({
    doc, hist, previewDoc, zoom: z, origin, selected, color,
    outputStatus: io.projectStatus, outputError: io.imageError, outputBusy: io.exporting,
  }, { main, transformer: tr, frames: frameProbe.frames });

  const dirty = !!doc && doc !== io.savedDoc.current && doc !== io.pristine.current;
  const title = io.projectPath ? io.projectPath.split(/[\\/]/).at(-1)! : io.info ? captureTitle(io.info.at) : 'PromptShot';
  const showOutput = !!doc && (backgroundOpen || (!!doc.background || !!doc.presentationShadow) && !editingContent);
  const docState = dirty ? 'Modifié' : io.projectPath && doc === io.savedDoc.current ? 'Enregistré' : '';
  const emptyCanvas = !!doc && doc.annotations.length === 0 && !doc.sources?.length;
  const { win, importBusy, projectStatus, imageError } = io;
  if (io.loadError) return <LoadFailure message={io.loadError} onOpen={() => void io.openProject()} />;
  return (
    <div className="ed-root" ref={root} data-narrow={narrow || undefined}>
      {io.closePrompt&&<ConfirmClose project={!!io.projectPath} onChoice={io.answerClose}/>}
      {preview&&!preview.canvas&&<div role="alert" className="ed-banner t-sm">Aperçu indisponible : image trop grande ou source absente.</div>}
      {doc?.annotations.some(a=>a.type==='text'&&a.fontFamily.startsWith('PSLocal_'))&&<div role="status" className="ed-banner t-sm">Police importée pour cette session : elle ne sera pas enregistrée dans le projet{missingLocalFonts(doc.annotations,new Set(localFonts.current?.choices.map(f=>f.family))).length>0?' · réimportez-la pour exporter':''}</div>}
      <TitleBar title={title} icon="image"
        actions={<>
          <IconButton icon="sidebar" label={inspectorVisible?'Masquer l’inspecteur':'Afficher l’inspecteur'} aria-pressed={inspectorVisible} disabled={!doc}
            onClick={()=>{if(narrow)setDrawerOpen(o=>!o);else setPanelOpen(o=>!o);}} />
          <div className="ed-menu-anchor">
            <IconButton icon="folder" label="Projet" active={projectMenu} aria-haspopup="menu" aria-expanded={projectMenu} onClick={()=>setProjectMenu(o=>!o)} />
            {projectMenu&&<><div className="ed-menu-scrim" onPointerDown={()=>setProjectMenu(false)} /><div className="ed-project-menu"><Menu ariaLabel="Projet" items={[
              {label:'Ouvrir un projet…',icon:'folder',keys:['Ctrl','O'],onSelect:()=>{setProjectMenu(false);void io.openProject();}},
              'separator',
              {label:'Enregistrer le projet',icon:'save',keys:['Ctrl','S'],disabled:!doc,onSelect:()=>{setProjectMenu(false);void io.saveProject();}},
              {label:'Enregistrer sous…',icon:'file',keys:['Ctrl','Alt','S'],disabled:!doc,onSelect:()=>{setProjectMenu(false);void io.saveProject(true);}},
            ]}/></div></>}
          </div>
          <Divider />
          <Button size="sm" variant="ghost" icon="grip" disabled={!doc||importBusy} aria-label="Glisser" data-tip="Maintenez et glissez l’image vers une application" onMouseDown={e=>{if(e.button===0&&e.buttons===1){e.preventDefault();void io.output('drag');}}}><span className="ed-action-label">Glisser</span></Button>
          <Button size="sm" icon="share" disabled={!doc} aria-label="Exporter" data-tip="Enregistrer en PNG" onClick={()=>void io.output('save')}><span className="ed-action-label">Exporter</span></Button>
          <GooeyButton label="Copier" icon="copy" onClick={()=>void io.output('copy')} secondaryIcon="check" secondaryLabel="Copier et fermer" onSecondary={()=>void io.output('copy').then(status=>{if(status==='copied')void io.requestClose();})} />
        </>}
        meta={docState?<span className="ed-doc-state t-sm" data-state={dirty?'dirty':'saved'} title={projectStatus}><span className="ed-doc-state__dot" aria-hidden="true"/>{docState}</span>:undefined}
        onMinimize={() => win.minimize()} onMaximize={() => win.toggleMaximize()} onClose={() => void io.requestClose()} />
      <div className="ed-body">
        <main className="ed-main" ref={main} data-tool={tool} data-space={gestures.spaceHeld||undefined} data-dropping={dropping||undefined}
          onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';if(!dropping&&Array.from(e.dataTransfer.types).includes('Files'))setDropping(true);}}
          onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDropping(false);}}
          onDrop={e=>{e.preventDefault();setDropping(false);void io.dropImages(Array.from(e.dataTransfer.files));}}>
          <GooeyScroll className="ed-toolbar" orientation="horizontal" ariaLabel="Défilement des outils">
            <div onFocusCapture={e=>{if(e.target!==e.currentTarget)e.target.scrollIntoView?.({block:'nearest',inline:'nearest'});}}>
            <FloatingBar ariaLabel="Outils d’annotation">
              {TOOLS.map((t) => (
                <span key={t.id} style={{ display: 'contents' }}>
                  {t.sep && <Divider />}
                  <IconButton icon={t.icon} label={t.label} shortcut={t.key} size="sm" active={tool === t.id}
                    disabled={!AVAILABLE.has(t.id)||!doc} onClick={() => chooseTool(t.id)} />
                </span>
              ))}
              <Divider />
              <IconButton icon="background" label="Arrière-plan" size="sm" active={backgroundOpen} disabled={!doc||importBusy} onClick={()=>{if(backgroundOpen)closeBackground();else{setRecognition(false);setSelected(null);setEditingContent(false);setBackgroundOpen(true);}}} />
              <IconButton icon="ocr" label="Copier le texte ou un QR code" size="sm" active={recognition} disabled={!recognitionSnapshot||importBusy} onClick={()=>{if(recognition)closeRecognition();else{setBackgroundOpen(false);assetEpoch.current++;setRecognition(true);}}} />
              <Divider />
              <IconButton icon="undo" label="Annuler" shortcut={['Ctrl','Z']} size="sm" disabled={!hist || !canUndo(hist)} onClick={() => dispatch({ type: 'undo' })} />
              <IconButton icon="redo" label="Rétablir" shortcut={['Ctrl','Y']} size="sm" disabled={!hist || !canRedo(hist)} onClick={() => dispatch({ type: 'redo' })} />
            </FloatingBar>
            </div>
          </GooeyScroll>
          {emptyCanvas&&!backgroundOpen&&!recognition&&<div className="ed-drop-hint t-sm" aria-hidden="true"><Icon name="layers" size={14}/>Déposez une image pour combiner</div>}
          {dropping&&<div className="ed-drop-zone" aria-hidden="true"><span className="t-h3"><Icon name="image"/>Déposez pour ajouter l’image</span></div>}
          {doc&&img&&showOutput?<BackgroundPreview doc={previewDoc!} interactive={marginPreview?.base===doc} source={img} resolve={resolveAsset} colors={colors.ink} zoom={zoom} view={view}/>:view.w > 0 && doc && img && (
            <EditorStage doc={doc} previewDoc={previewDoc!} img={img} sources={sourceCanvases} view={view} z={z} origin={origin} tool={tool}
              selection={selection} selected={selected} selectedImage={selectedImage} sel={sel} livePrivacy={livePrivacy} cropRatio={cropRatio}
              preview={preview} lastPrivacy={lastPrivacy} colors={colors} fallbacks={STAGE_FALLBACKS} gestures={gestures} handlers={annotationHandlers} nodes={nodes} transformer={tr} textFrameBacking={textFrameBacking}
              onEditText={editText} />
          )}
          {/* E15 : zones de texte reconnues, surlignées sur l'image (sortie sans fond : mêmes pixels que le cadre affiché). */}
          {recognition&&ocrRegions&&doc&&!showOutput&&Math.round(ocrRegions.w)===Math.round(frame.w)&&Math.round(ocrRegions.h)===Math.round(frame.h)&&<div className="ed-ocr-regions" aria-hidden="true">
            {ocrRegions.boxes.map(([bx,by,bw,bh],i)=><span key={i} className="ed-ocr-region" style={{left:origin.x+(frame.x+bx)*z-3,top:origin.y+(frame.y+by)*z-2,width:bw*z+6,height:bh*z+4,animationDelay:`${Math.min(i,12)*30}ms`}}/>)}
          </div>}
          {textEdit&&!backgroundOpen&&<TextEditor annotation={textEdit.draft} zoom={z} origin={origin} caret={textEdit.draft.style==='filled'||textEdit.draft.style==='banner'||textEdit.draft.style==='speech'?colors.white:textEdit.draft.color}
            onChange={text=>setTextEdit(t=>t&&{...t,draft:fitTextBox({...t.draft,text},t.auto)})} onDone={finishTextEdit} />}
        </main>
        {recognition&&recognitionSnapshot?<div className={narrow?'ed-drawer':'ed-side'}><RecognitionPanel snapshot={recognitionSnapshot} onClose={closeRecognition} preferredLanguage={ocrLanguage} onRegions={setOcrRegions}/></div>:backgroundOpen&&doc?<div className={narrow?'ed-drawer':'ed-side'}><BackgroundPanel revision={doc} value={doc.background} onChange={changeBackground} onMarginPreview={previewMargins}
          presentationShadow={doc.presentationShadow??false} onPresentationShadowChange={changePresentationShadow} shadowStyle={doc.presentationShadowStyle} onShadowStyleChange={changeShadowStyle} onClose={()=>{setMarginPreview(null);closeBackground();}} onImport={io.importBackground} busy={importBusy}/></div>
        :inspectorVisible&&doc?<div className={narrow?'ed-drawer':'ed-side'}>
          <EditorInspector doc={doc} state={inspector} tool={tool} selection={selection} setSelection={setSelection} setSelected={setSelected} selected={selected} selectedImage={selectedImage} sel={sel}
            commit={commit} latestDoc={latestDoc} color={color} setChosenColor={setChosenColor} styleDefaults={styleDefaults} styleDraft={styleDraft} setStyleDraft={setStyleDraft}
            applyStyle={applyStyle} commitStyleDraft={commitStyleDraft} highlighterThickness={highlighterThickness} setHighlighterThickness={setHighlighterThickness}
            textStyle={textStyle} setTextStyle={setTextStyle} textFontFamily={textFontFamily} setTextFontFamily={setTextFontFamily} fontChoices={fontChoices} fontBusy={io.fontBusy} onImportFont={io.importFont}
            localFontFamilies={localFonts.current?.choices.map(f=>f.family)} cropRatio={cropRatio} setCropRatio={setCropRatio} pendingCrop={pendingCrop} onApplyCrop={applyCrop} onCancelCrop={gestures.cancelCrop}
            z={z} setZoom={setZoom} setImageError={setImageError} importBusy={importBusy} onSelectImageLayer={selectImageLayer} onDeleteLayer={deleteLayer} />
        </div>:null}
      </div>
      <footer className="ed-status">
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <IconButton icon="minus" label="Dézoomer" shortcut={['Ctrl','−']} onClick={() => setZoom(nextZoom(z, -1))} />
          <button className="t-mono ps-btn ps-btn--ghost ps-btn--sm" aria-label="Ajuster à la fenêtre" data-tip="Ajuster à la fenêtre" data-tip-keys="Ctrl+0" onClick={resetView}>{Math.round(z * 100)} %</button>
          <IconButton icon="plus" label="Zoomer" shortcut={['Ctrl','+']} onClick={() => setZoom(nextZoom(z, 1))} />
        </div>
        <span className="t-mono t-3">{doc ? `${doc.w} × ${doc.h}` : ''}</span>
        <span className="t-mono t-3">{doc ? `${doc.annotations.length} annotation${doc.annotations.length>1?'s':''}` : ''}</span>

        <span className={`t-sm ${imageError?'ed-status__error':'t-3'}`} style={{ marginLeft: 'auto' }} role={imageError ? 'alert' : projectStatus ? 'status' : undefined}
          title={imageError || projectStatus || undefined}>
          {imageError || projectStatus}
        </span>
      </footer>
    </div>
  );
}
