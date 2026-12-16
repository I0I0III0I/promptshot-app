import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getSettings as readEditorDefaults } from '../settings/api';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { Stage, Layer, Group, Line as KLine, Image as KImage, Rect as KRect, Shape as KShape, Transformer } from 'react-konva';
import type Konva from 'konva';
import { Divider, FloatingBar, Icon, IconButton, Button, GooeyButton, GooeyScroll, Input, Segmented, Kbd, PanelSection, TitleBar, Slider, Toggle, Menu, EmptyState, useOptionalToast } from '../ds/components';
import { addAnnotation, createDocument, removeAnnotation, reorderAnnotation, updateAnnotation, rotate, flip, resize } from './model/ops';
import { readDroppedImages } from './imageDrop';
import {imageLayers,placeImage,snapImage,imageDimensions,resizeImage} from './imageLayers';
import type {Matrix} from './model/types';
import { annotationNodeMatrix, annotationFromNode } from './annotationTransform';
import {createWorkspace,workspaceBounds,workspaceDocumentForSave,reorderWorkspaceImage,setWorkspaceCrop,worldCropGesture,addWorkspaceImages} from './workspace';
import {exportWorkspaceRaster} from './workspaceExport';
import { Palette } from './Palette';
import {RecognitionPanel,type OcrRegions,type RecognitionSnapshot} from './RecognitionPanel';
import {BackgroundPanel,DEFAULT_BACKGROUND} from './BackgroundPanel';
import {initialBackground} from './defaultBackground';
import {animateOut} from '../capture/motion';
import type {OcrLanguageSetting} from '../settings/model';
import {BackgroundPreview} from './BackgroundPreview';
import {readBackgroundAsset} from './backgroundAsset';
import {presentationGeometry,SOFT_SHADOW_STYLE} from './presentationShadow';
import {backgroundContentSize} from './backgroundContentSize';
import type {Background,PresentationShadowStyle} from './model/types';
import { renderComposite } from './compositeDrawing';
import {rgbaBase64} from './exportRaster';
import { canRedo, canUndo, createHistory, push, redo, undo, type History } from './model/history';
import { receiveAssignment } from './assignment';
import { createOpeningTrace, type OpeningTrace } from './openingTrace';
import { parse, serialize, type PshotFile } from './model/pshot';
import { arrowGeometry } from './arrowGeometry';
import { arrowHandlePoints, moveArrowHandle, type ArrowHandle } from './arrowEditing';
import { drawAnnotation, type LocalAnnotation } from './annotationDrawing';
import { handleAttrs, HANDLE_SIZE, HANDLE_RADIUS, HANDLE_STROKE, HANDLE_SHADOW, ROTATE_OFFSET, ROTATION_SNAPS } from './handleStyle';
import { smoothStroke, estimateTextHeight } from './strokeGeometry';

import { TEXT_STYLES, IDENTITY, RECT_RADIUS_MAX, type Point, type PencilAnnotation, type HighlighterAnnotation, type CounterAnnotation, type TextAnnotation, type TextStyle, type ArrowStyle, type ArrowAnnotation, type LineAnnotation, type Annotation, type BoxAnnotation, type EditorDocument, type HexColor } from './model/types';
import { AVAILABLE, TOOLS, annotationIcon, annotationName, toolByKey, type ToolId } from './tools';
import { decompose, fitZoom, nextZoom, rectFrom } from './view';
import {FontPicker} from './FontPicker';
import {LocalFonts,FONT_CHOICES,missingLocalFonts} from './localFonts';
import {ConfirmClose,type CloseChoice} from './ConfirmClose';
import './editor.css';
import { QA_REPORTS } from '../qa';
import { applyDefaults, COLORLESS, selectionControls, type StyleControl, type StyleValue } from './inspector';
import { captureTitle, constrainPoint, friendlyError, intersects, pasteAnnotations, removeSelection, snapRect, translateSelection, visibleDocument, type Guide } from './editorGestures';
import { TextEditor, fitTextBox } from './TextEditor';
import { annotationBounds } from './annotationBounds';

interface Info { id: number; w: number; h: number; bytes: number; at: number; presentationShadow?: boolean }
type Gesture = BoxAnnotation | LineAnnotation | ArrowAnnotation | TextAnnotation | CounterAnnotation | PencilAnnotation | HighlighterAnnotation | Extract<Annotation, { type: 'spotlight' | 'blur' | 'pixelate' }>;

type Action =
  | { type: 'commit'; doc: EditorDocument }
  /** Remplace l'état présent sans nouvelle entrée (déplacements successifs aux flèches). */
  | { type: 'replace'; doc: EditorDocument }
  | { type: 'undo' } | { type: 'redo' };
function reducer(h: History<EditorDocument> | null, a: Action | { type: 'init'; doc: EditorDocument }): History<EditorDocument> | null {
  if (a.type === 'init') return createHistory(a.doc);
  if (!h) return h;
  switch (a.type) {
    case 'commit': return push(h, a.doc);
    case 'replace': return h.past.length ? { ...h, present: a.doc, future: [] } : push(h, a.doc);
    case 'undo': return undo(h);
    case 'redo': return redo(h);
  }
}

/** Couleur d'une variable du design system (Konva dessine sur un canevas : il lui faut la valeur). */
function cssVar(el: Element | null, name: string): string {
  return el ? getComputedStyle(el).getPropertyValue(name).trim() : '';
}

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

let seq = 0;
const newId = () => `a${Date.now().toString(36)}${(seq++).toString(36)}`;
const startupMarks: Record<string,number> = { module_loaded: performance.now() };

/** Fenêtre d'éditeur : préparée à l'avance, elle attend la capture à afficher. */
type ProjectAssignment = { json: string; path: string };
type Assignment = number | ProjectAssignment | {id:number;opening_trace_id:string};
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
      () => { startupMarks.pending_begin=performance.now();return invoke<Assignment | null>('editor_pending').then(id=>{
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
      (error) => {setError(String(error));void invoke('editor_ready');},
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

export function Editor({ id, project, openingTrace }: { id: number; project?: ProjectAssignment; openingTrace?:OpeningTrace }) {
  openingTrace?.mark('editor_render');
  const [info, setInfo] = useState<Info | null>(null);
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const [hist, dispatch] = useReducer(reducer, null);
  const [tool, setTool] = useState<ToolId>('rect');
  // E6 : sélection multiple. `selected` reste l'élément principal (dernier choisi) pour le rendu
  // existant ; isSelected(id) répond pour toute la sélection.
  const [selection, setSelection] = useState<readonly string[]>([]);
  const selected = selection.length ? selection[selection.length-1] : null;
  const setSelected = useCallback((id: string | null) => setSelection(id ? [id] : []), []);
  const isSelected = (id: string) => selection.includes(id);
  const selectedImage=selected?.startsWith('image:')?Number(selected.slice(6)):null;
  const imageGesture=useRef<{base:EditorDocument;index:number;node:Konva.Node}|null>(null);
  const [liveImage,setLiveImage]=useState<{base:EditorDocument;doc:EditorDocument}|null>(null);
  const [chosenColor, setChosenColor] = useState<HexColor | null>(null);
  // Valeurs des prochains tracés, une par réglage de l'inspecteur (extensible : inspector.ts).
  const [styleDefaults, setStyleDefaults] = useState<Record<string, StyleValue>>({});
  // Réglages > Reconnaissance de texte : langue demandée à l'ouverture du panneau.
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguageSetting>('auto');
  const thickness = Number(styleDefaults.thickness ?? 4);
  // Réglages > Éditeur (S1) : outil et épaisseur au lancement, sans écraser un choix déjà fait.
  useEffect(() => {
    let live = true;
    readEditorDefaults().then(s => {
      if (!live) return;
      setTool(t => t === 'rect' ? s.editorDefaultTool : t);
      setStyleDefaults(d => d.thickness === undefined ? { ...d, thickness: s.editorThickness } : d);
      setOcrLanguage(s.ocrLanguage);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const [highlighterThickness, setHighlighterThickness] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [pan, setPan] = useState({x:0,y:0});
  const [cameraFrame,setCameraFrame]=useState<import('./model/types').Rect|null>(null);
  const [resizeW, setResizeW] = useState('');
  const [resizeH, setResizeH] = useState('');
  const [keepImageRatio,setKeepImageRatio]=useState(true);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [draft, setDraft] = useState<Gesture | null>(null);
  const [livePrivacy, setLivePrivacy] = useState<Annotation | null>(null);
  const arrowDrag = useRef<{ annotation: ArrowAnnotation | LineAnnotation; handle: ArrowHandle } | null>(null);
  const privacyFrame = useRef<number | null>(null);
  const pendingPrivacy = useRef<Annotation | null>(null);
  const strokePoints = useRef<Point[]>([]);
  const strokeWidth = useRef(20);

  const [textStyle, setTextStyle] = useState<TextStyle>('plain');
  // Both families are bundled locally by main.tsx; no system/font network lookup.
  const [textFontFamily, setTextFontFamily] = useState('Geist Variable');
  const localFonts=useRef<LocalFonts>();
  const [fontChoices,setFontChoices]=useState(FONT_CHOICES);
  const [fontBusy,setFontBusy]=useState(false);
  useEffect(()=>()=>localFonts.current?.dispose(),[]);
  const [closePrompt,setClosePrompt]=useState(false);
  const closeAnswer=useRef<((choice:CloseChoice)=>void)|null>(null);
  const answerClose=(choice:CloseChoice)=>{setClosePrompt(false);const resolve=closeAnswer.current;closeAnswer.current=null;resolve?.(choice);};
  useEffect(()=>()=>closeAnswer.current?.('cancel'),[]);
  const [cropRatio, setCropRatio] = useState<number | null>(null);
  const [cropPreview, setCropPreview] = useState<{base: EditorDocument; rect: import('./model/types').Rect} | null>(null);
  const main = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const tr = useRef<Konva.Transformer>(null);
  const textFrameBacking = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Node>());
  const start = useRef<{ x: number; y: number } | null>(null);
  const frames = useRef<number[]>([]);
  const doc = hist?.present ?? null;
  useEffect(()=>{setResizeW('');setResizeH('');},[doc,selectedImage]);
  const pendingCrop = cropPreview?.base === doc ? cropPreview.rect : null;
  const visibleCrop = pendingCrop ?? doc?.crop;
  useEffect(()=>{setCropPreview(null);start.current=null;setDraft(null);},[doc,tool]);
  const latestDoc=useRef(doc);latestDoc.current=doc;
  const sourceCanvases=useRef(new Map<string,HTMLCanvasElement>());
  const [recognition,setRecognition]=useState(false);
  const [backgroundOpen,setBackgroundOpen]=useState(false);
  const [marginPreview,setMarginPreview]=useState<{base:EditorDocument;background:Background;presentationShadow?:boolean}|null>(null);
  const layerDrag=useRef<{id:string;base:EditorDocument}|null>(null);
  const [layerDrop,setLayerDrop]=useState<{id:string;front:boolean}|null>(null);
  const [renaming,setRenaming]=useState<{id:string;value:string;base:EditorDocument}|null>(null);
  const renameActive=useRef(false);
  const beginRename=(id:string,value:string)=>{if(!doc)return;renameActive.current=true;setRenaming({id,value,base:doc});};
  const finishRename=(accept:boolean)=>{
    if(!renameActive.current||!renaming)return;renameActive.current=false;setRenaming(null);
    const name=renaming.value.trim();
    if(!accept||doc!==renaming.base||!name||name.length>128||/[\u0000-\u001f\u007f]/.test(name))return;
    if(renaming.id.startsWith('image:')){const i=Number(renaming.id.slice(6)),source=imageLayers(doc)[i];if(!source||source.name===name)return;commit(i===0?{...doc,image:{...source,name}}:{...doc,sources:doc.sources!.map((s,n)=>n===i-1?{...s,name}:s)});}
    else {const a=doc.annotations.find(a=>a.id===renaming.id);if(a&&a.name!==name)commit(updateAnnotation(doc,a.id,{...a,name}));}
  };
  const renameInput=(id:string)=><Input key={id} autoFocus aria-label="Nom du calque" maxLength={128} value={renaming!.value} onChange={e=>setRenaming(r=>r?{...r,value:e.target.value}:r)} onBlur={()=>finishRename(true)} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();finishRename(true);}if(e.key==='Escape'){e.preventDefault();finishRename(false);}}}/>;
  const [editingContent,setEditingContent]=useState(false);
  // E2 : texte en cours de saisie sur l'image (une seule entrée d'historique à la fin).
  const [textEdit,setTextEdit]=useState<{id:string;draft:TextAnnotation;created:boolean;auto:boolean}|null>(null);
  const [styleDraft,setStyleDraft]=useState<{control:StyleControl;value:StyleValue}|null>(null);
  // E6 : lasso, guides de magnétisme, déplacement de groupe, panoramique à la barre d'espace.
  const [marquee,setMarquee]=useState<{x:number;y:number;w:number;h:number;additive:boolean}|null>(null);
  const [guides,setGuides]=useState<Guide[]>([]);
  const groupDrag=useRef<{id:string;others:Map<string,{node:Konva.Node;x:number;y:number}>;x:number;y:number}|null>(null);
  const [spaceHeld,setSpaceHeld]=useState(false);
  const panStart=useRef<{x:number;y:number;pan:{x:number;y:number}}|null>(null);
  const clipboard=useRef<{items:Annotation[];pastes:number}|null>(null);
  const nudge=useRef<{doc:EditorDocument;at:number}|null>(null);
  // E1 : inspecteur repliable ; en fenêtre étroite il devient un tiroir superposé.
  const [narrow,setNarrow]=useState(()=>typeof window!=='undefined'&&window.innerWidth<960);
  const [panelOpen,setPanelOpen]=useState(true);
  const [drawerOpen,setDrawerOpen]=useState(false);
  useEffect(()=>{const on=()=>setNarrow(window.innerWidth<960);window.addEventListener('resize',on);return ()=>window.removeEventListener('resize',on);},[]);
  const inspectorVisible=narrow?drawerOpen:panelOpen;
  const [projectMenu,setProjectMenu]=useState(false);
  const [dropping,setDropping]=useState(false);
  const [loadError,setLoadError]=useState('');
  const toast=useOptionalToast();
  const assetEpoch=useRef(0);
  useLayoutEffect(()=>{assetEpoch.current++;},[doc]);
  const closeBackground=()=>{setMarginPreview(null);setBackgroundOpen(false);assetEpoch.current++;root.current?.querySelector<HTMLButtonElement>('[aria-label="Arrière-plan"]')?.focus();};
  const resolveAsset=useCallback((ref:string)=>sourceCanvases.current.get(ref),[]);
  // Immutable document identity + private source-map snapshot, never Stage/preview
  // or original encoded project bytes. Adapters own final crop/privacy rendering.
  const recognitionSnapshot=useMemo<RecognitionSnapshot|null>(()=>doc&&img?{
    doc:visibleDocument(doc),source:img,sources:new Map(sourceCanvases.current),
    colors:{light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')},
  }:null,[doc,img]);
  const [ocrRegions,setOcrRegions]=useState<OcrRegions|null>(null);
  const closeRecognition=()=>{setRecognition(false);root.current?.querySelector<HTMLButtonElement>('[aria-label="Copier le texte ou un QR code"]')?.focus();};
  useEffect(()=>{setRecognition(false);},[id,project]);
  useEffect(()=>{setBackgroundOpen(false);setEditingContent(false);assetEpoch.current++;},[id,project]);
  const original=useRef<PshotFile['image'] | null>(null);
  const savedDoc=useRef<EditorDocument | null>(null);
  // E5 : état d'ouverture d'une capture. Tant que le document y est identique, rien n'est « modifié ».
  const pristine=useRef<EditorDocument | null>(null);
  const saving=useRef(false);
  const exporting=useRef(false);
  const [projectPath, setProjectPath] = useState(project?.path ?? '');
  const [projectStatus,setProjectStatus]=useState('');
  const importing=useRef(false);
  const [imageError,setImageError]=useState('');
  const [importBusy,setImportBusy]=useState(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;openingTrace?.dispose();};},[]);
  const imageDoc=liveImage?.base===doc?liveImage.doc:doc;
  const marginDoc=marginPreview?.base===doc&&imageDoc?{...imageDoc,background:marginPreview.background,presentationShadow:marginPreview.presentationShadow??imageDoc.presentationShadow}:imageDoc;
  const privacyDoc = marginDoc && livePrivacy ? { ...marginDoc, annotations: marginDoc.annotations.map(a=>a.id===livePrivacy.id?livePrivacy:a) } : marginDoc;
  const styledPreview = privacyDoc && styleDraft && selection.length ? { ...privacyDoc, annotations: privacyDoc.annotations.map(a => selection.includes(a.id) && (styleDraft.control.types as readonly string[]).includes(a.type) ? (styleDraft.control.write as (a: Annotation, v: StyleValue) => Annotation)(a, styleDraft.value) : a) } : privacyDoc;
  const editDoc = styledPreview && textEdit ? { ...styledPreview, annotations: textEdit.created ? [...styledPreview.annotations, textEdit.draft] : styledPreview.annotations.map(a=>a.id===textEdit.id?textEdit.draft:a) } : styledPreview;
  // Calques masqués : ni affichés, ni exportés, ni reconnus.
  const previewDoc = editDoc ? visibleDocument(editDoc) : editDoc;
  // Source et annotations antérieures au dernier effet raster plein canevas : même ordre de peinture.
  // Spotlight also uses the compositor: a finite dim rectangle in local space
  // cannot cover the document after arbitrary annotation/image resizes.
  // Counters need the actual composed pixels below their translucent badge.
  // The highlighter multiplies with the image: it must be painted on the same canvas.
  const rasterAnnotations = [...(previewDoc?.annotations ?? []), ...(draft?.type==='counter'?[draft]:[])];
  const lastPrivacy = rasterAnnotations.reduce((last,a,i)=>a.type==='blur'||a.type==='pixelate'||a.type==='spotlight'||a.type==='counter'||a.type==='highlighter'?i:last,-1);
  const privacyKey = JSON.stringify(rasterAnnotations.slice(0,lastPrivacy+1));
  const preview = useMemo(() => {
    if(!doc || !img || lastPrivacy<0)return null;
    try{
      const bounds=workspaceBounds(createWorkspace({...previewDoc!,annotations:rasterAnnotations}));
      const x=Math.floor(bounds.x),y=Math.floor(bounds.y),w=Math.ceil(bounds.x+bounds.w)-x,h=Math.ceil(bounds.y+bounds.h)-y;
      if(w>16384||h>16384||w*h>67108864)throw Error('Aperçu trop grand');
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d')!;
      const layers=imageLayers(previewDoc!),order=createWorkspace(previewDoc!).imageOrder;
      const images=order.map(i=>({...layers[i],transform:[layers[i].transform[0],layers[i].transform[1],layers[i].transform[2],layers[i].transform[3],layers[i].transform[4]-x,layers[i].transform[5]-y] as Matrix}));
      const first=order[0]===0?img:sourceCanvases.current.get(layers[order[0]].ref);if(!first)throw Error('Source absente');
      renderComposite(ctx,{...previewDoc!,w,h,crop:null,image:images[0],sources:images.slice(1),annotations:rasterAnnotations.slice(0,lastPrivacy+1).map(a=>({...a,transform:[a.transform[0],a.transform[1],a.transform[2],a.transform[3],a.transform[4]-x,a.transform[5]-y] as Matrix}))},first,
        {light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')},ref=>ref===doc.image.ref?img:sourceCanvases.current.get(ref));
      return {canvas,x,y,w,h};
    }catch{return {canvas:null,x:0,y:0,w:0,h:0};}
  }, [img, privacyKey, previewDoc?.image, previewDoc?.sources, previewDoc?.workspace, doc?.w, doc?.h]);
  const marks = useRef<Record<string, number>>({ ...startupMarks, script: performance.now(), editor_render: performance.now() });
  useLayoutEffect(()=>{
    if(!openingTrace)return;
    if(!openingTrace.isCurrent(id)){openingTrace.dispose();return;}
    openingTrace.mark('initial_layout_commit');
    if(img&&doc)openingTrace.mark('source_layout_commit');
  },[openingTrace,id,img,doc]);

  // Chargement : infos + image d'origine (PNG plein format).
  useEffect(() => {
    let disposed=false;
    const trace=openingTrace?.isCurrent(id)?openingTrace:undefined;
    trace?.mark('load_effect');
    // Canvas text does not itself await CSS font loading. Admit both local faces
    // before the document's first paint, so display and export use the same face.
    const fontsReady=Promise.all(['Geist Variable','Geist Mono Variable'].map(family=>document.fonts?.load(`16px "${family}"`)));
    if(project){
      void (async()=>{
        try{
          // Native IO checks encoded dimensions before any raster decode.
          const file=parse(project.json);
          const decode=async(ref:string,w:number,h:number)=>{
            const im=new Image();im.src=ref;await im.decode();
            if(im.naturalWidth!==w||im.naturalHeight!==h)throw new Error('Dimensions source incohérentes');
            const c=document.createElement('canvas');c.width=w;c.height=h;
            const ctx=c.getContext('2d');if(!ctx)throw new Error('Canevas indisponible');ctx.drawImage(im,0,0);return c;
          };
          const image=await decode(`data:image/png;base64,${file.image.png}`,file.image.w,file.image.h);
          const sources=new Map<string,HTMLCanvasElement>();
          for(const s of file.document.sources??[])sources.set(s.ref,await decode(s.ref,s.w,s.h));
          const fill=file.document.background?.fill;
          if(fill?.type==='image'&&!sources.has(fill.ref))sources.set(fill.ref,await decode(fill.ref,fill.w,fill.h));
          if(disposed)return;
          await fontsReady;
          if(disposed)return;
          await invoke('project_accept');
          if(disposed)return;
          original.current=file.image;savedDoc.current=file.document;sourceCanvases.current=sources;
          setCameraFrame(file.document.crop??workspaceBounds(createWorkspace(file.document)));setImg(image);dispatch({type:'init',doc:file.document});setProjectStatus(`Projet ouvert : ${project.path}`);
        }catch(e){if(!disposed){setLoadError(friendlyError(e,'Ce projet est illisible ou provient d’une version plus récente de PromptShot.'));void invoke('project_reject');void invoke('editor_ready');}}
      })();
      return ()=>{disposed=true;};
    }
    // Infos et image demandées en parallèle ; l'image est décodée avant d'être montrée.
    const im = new window.Image();
    im.crossOrigin = 'anonymous';
    marks.current.image_request=performance.now();
    im.src = `http://quick.localhost/${id}/full`;
    trace?.mark('image_src_assigned');
    trace?.mark('decode_called');
    const decoded = im.decode().then(() => {
      if(!disposed)trace?.mark('decode_resolved');
      marks.current.image = performance.now();marks.current.decoded_width=im.naturalWidth;marks.current.decoded_height=im.naturalHeight;
    });
    marks.current.info_request=performance.now();
    const infoPromise=invoke<Info | null>('quick_info', { id }).then(i=>{marks.current.info_received=performance.now();return i;});
    // Réglages > Arrière-plan : relus à chaque nouvelle capture (fenêtre réutilisée), jamais pour un projet.
    const preferences=readEditorDefaults().catch(()=>null);
    Promise.all([infoPromise, decoded, fontsReady, preferences]).then(([i,,,prefs]) => {
      if (disposed) return;
      if (!i) { setLoadError('La capture a expiré ou n’est plus disponible.'); void invoke('editor_ready'); return; }
      marks.current.info = performance.now();
      setInfo(i);
      // Même source Canvas pour l'affichage et les effets : évite le changement
      // de rééchantillonnage GPU de l'élément Image après sa première lecture raster.
      marks.current.source_canvas_begin=performance.now();
      trace?.mark('source_canvas_begin');
      const source=document.createElement('canvas');source.width=i.w;source.height=i.h;
      source.getContext('2d')!.drawImage(im,0,0);marks.current.source_canvas_done=performance.now();setImg(source);
      trace?.mark('source_canvas_done');

      if(prefs)setOcrLanguage(prefs.ocrLanguage);
      const created={ ...createDocument({ w: i.w, h: i.h, ref: `capture:${i.id}` }), ...(typeof i.presentationShadow==='boolean'?{presentationShadow:i.presentationShadow}:{}) };
      // Fond par défaut : fait partie de l'état initial (pas une modification à enregistrer ni à annuler).
      const background=prefs?initialBackground(created,prefs):undefined;
      const initial=background?{...created,background}:created;
      pristine.current=initial;
      dispatch({ type: 'init', doc: initial });
    }).catch(e=>{if(!disposed){setLoadError(friendlyError(e,'La capture a expiré ou n’est plus disponible.'));void invoke('editor_ready');}});
    return ()=>{disposed=true;};
  }, [id,project]);

  // Taille de la zone de canevas.
  useLayoutEffect(() => {
    const el = main.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const frame = cameraFrame ?? {x:0,y:0,w:doc?.w??1,h:doc?.h??1};
  const fit = doc && view.w ? fitZoom(frame.w, frame.h, view.w, view.h) : 1;
  const z = zoom ?? fit;
  const origin = doc ? { x: (view.w-frame.w*z)/2-frame.x*z+pan.x, y: (view.h-frame.h*z)/2-frame.y*z+pan.y } : { x: 0, y: 0 };
  const resetView = () => {if(doc)setCameraFrame(doc.crop??workspaceBounds(createWorkspace(doc)));setZoom(null);setPan({x:0,y:0});};
  useEffect(()=>{
    const node=main.current;if(!node)return;
    const wheel=(e:WheelEvent)=>{
      if(!doc||!(e.target as Element).closest('.ed-stage'))return;
      if(!e.ctrlKey){e.preventDefault();setPan(p=>({x:p.x-e.deltaX,y:p.y-e.deltaY}));return;}
      if(e.deltaY===0)return;
      const bounds=node.getBoundingClientRect(),point={x:e.clientX-bounds.left,y:e.clientY-bounds.top};

      e.preventDefault();
      const next=nextZoom(z,e.deltaY<0?1:-1);
      const x=point.x-(point.x-origin.x)*next/z,y=point.y-(point.y-origin.y)*next/z;
      setZoom(next);setPan({x:x-((view.w-frame.w*next)/2-frame.x*next),y:y-((view.h-frame.h*next)/2-frame.y*next)});
    };
    node.addEventListener('wheel',wheel,{passive:false});return()=>node.removeEventListener('wheel',wheel);
  },[doc,z,origin.x,origin.y,view.w,view.h]);

  // Fenêtre montée seulement quand l'image est dessinée.
  const shown = useRef(false);
  useEffect(() => {
    if (!img || !doc || !view.w || shown.current) return;
    shown.current = true;
    const trace=openingTrace?.isCurrent(id)?openingTrace:undefined;
    trace?.mark('ready_effect');
    marks.current.ready_effect=performance.now();marks.current.page_hidden=document.hidden?1:0;
    requestAnimationFrame(() => {
      trace?.mark('raf_1');
      marks.current.raf_1=performance.now();
      requestAnimationFrame(() => {
        trace?.mark('raf_2');
        marks.current.painted = performance.now();
        invoke('editor_ready', { marks: marks.current, ...(trace?{openingTrace:trace.snapshot(id)}:{}) });
      });
    });
  }, [img, doc, view.w]);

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

  const commit = useCallback((d: EditorDocument) => dispatch({ type: 'commit', doc: d }), []);
  const commitStyleDraft=()=>{const d=styleDraft;if(!d)return;setStyleDraft(null);if(d.control.id==='highlighterSize')setHighlighterThickness(Number(d.value));applyStyle(d.control,d.value);};
  const notify = (text: string, opts?: Parameters<NonNullable<typeof toast>['show']>[1]) => { toast?.show(text, opts); };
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
  const deleteSelection = () => {
    const d = latestDoc.current; if (!d) return;
    const ids = new Set(selectedAnnotations(d).filter(a => !a.locked).map(a => a.id)); if (!ids.size) return;
    const next = removeSelection(d, ids); commit(next); setSelection([]);
    notify(ids.size > 1 ? `${ids.size} annotations supprimées` : 'Annotation supprimée', { action: { label: 'Annuler', onClick: () => { if (latestDoc.current === next) dispatch({ type: 'undo' }); } } });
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
    setCropPreview(null); setCameraFrame(pendingCrop); setZoom(null); setPan({ x: 0, y: 0 });
  };
  /** E2 : saisie directe ; `auto` = cadre qui épouse le texte (création par simple clic). */
  const beginTextEdit = (a: TextAnnotation, created: boolean, auto = false) => {
    setSelection(created ? [] : [a.id]); setTextEdit({ id: a.id, draft: a, created, auto });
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
  const reorderImage=(ordinal:number,index:number)=>{if(doc)commit(workspaceDocumentForSave(reorderWorkspaceImage(createWorkspace(doc),ordinal,index)));};
  const dropImage=(ordinal:number,front:boolean)=>{
    const drag=layerDrag.current;layerDrag.current=null;setLayerDrop(null);
    if(!doc||drag?.base!==doc||!drag.id.startsWith('image:'))return;
    const from=Number(drag.id.slice(6)),order=createWorkspace(doc).imageOrder,remaining=order.filter(i=>i!==from);
    const target=remaining.indexOf(ordinal);if(target>=0)reorderImage(from,target+(front?1:0));
  };
  const cancelImageGesture=()=>{
    const g=imageGesture.current;imageGesture.current=null;dragging.current=false;setLiveImage(null);
    if(g){g.node.stopDrag();g.node.setAttrs(decompose((imageLayers(latestDoc.current??g.base)[g.index]??imageLayers(g.base)[g.index]).transform));}
  };
  useEffect(()=>{if(imageGesture.current)cancelImageGesture();},[doc,tool]);
  const beginImageGesture=(index:number,node:Konva.Node)=>{
    const base=latestDoc.current;if(!base||tool==='crop')return;
    imageGesture.current={base,index,node};dragging.current=true;setSelected(`image:${index}`);
  };
  const moveImageGesture=(node:Konva.Node,finish=false)=>{
    const g=imageGesture.current;if(!g)return;
    if(latestDoc.current!==g.base){cancelImageGesture();return;}
    try{
      const matrix=snapImage(g.base,g.index,node.getTransform().getMatrix() as unknown as Matrix,6/z);
      const next=placeImage(g.base,g.index,matrix);node.setAttrs(decompose(matrix));
      if(finish){imageGesture.current=null;dragging.current=false;setLiveImage(null);if(next!==g.base)commit(next);}
      else setLiveImage({base:g.base,doc:next});
    }catch{cancelImageGesture();}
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
  const importBackground=async(file:File)=>{
    if(importing.current||saving.current||exporting.current||!latestDoc.current)return;
    const held=latestDoc.current,ticket=++assetEpoch.current;
    importing.current=true;setImportBusy(true);setImageError('');
    try{
      const resident=held.image.w*held.image.h+Array.from(sourceCanvases.current.values()).reduce((n,c)=>n+c.width*c.height,0);
      const encoded=Array.from(sourceCanvases.current.keys()).reduce((n,ref)=>n+ref.length,0);
      const asset=await readBackgroundAsset(file,resident,encoded,sourceCanvases.current.size);
      if(!mounted.current||latestDoc.current!==held||ticket!==assetEpoch.current)return;
      sourceCanvases.current.set(asset.fill.ref,asset.canvas);
      changeBackground({...held.background??DEFAULT_BACKGROUND,fill:asset.fill});
    }catch{if(mounted.current&&latestDoc.current===held&&ticket===assetEpoch.current)setImageError('Import PNG impossible : image trop lourde ou illisible (16 Mo et 16 mégapixels au maximum).');}
    finally{importing.current=false;if(mounted.current)setImportBusy(false);}
  };
  const saveProject=async(saveAs=false):Promise<boolean>=>{
    if(saving.current||importing.current||exporting.current){setImageError('Attendez la fin de l’opération en cours');return false;}
    if(!latestDoc.current)return false;
    saving.current=true;setImageError('');setProjectStatus('Enregistrement…');
    try{
      if(!original.current){
        // Immutable native snapshot bytes, never Canvas.toDataURL/composite.
        const png=await invoke<string>('project_original');
        const d=latestDoc.current!;original.current={w:d.image.w,h:d.image.h,png};
      }
      const d=latestDoc.current!;
      const json=serialize({format:'pshot',version:1,image:original.current,document:d});
      const path=await invoke<string|null>('project_save',{json,saveAs});
      if(!path){setProjectStatus('Enregistrement annulé');return false;}
      savedDoc.current=d;setProjectPath(path);setProjectStatus(`Projet enregistré : ${path}`);notify('Projet enregistré');return true;
    }catch(e){const m=friendlyError(e,'Le projet n’a pas pu être enregistré.');setImageError(m);setProjectStatus('Échec de l’enregistrement');notify(m,{tone:'danger'});return false;}
    finally{saving.current=false;}
  };
  const output=async(action:'copy'|'save'|'drag')=>{
    if(exporting.current||importing.current||saving.current||start.current||dragging.current){setImageError('Attendez la fin de l’opération en cours');return;}
    const current=latestDoc.current;
    if(!current||!img){setImageError('Image de sortie indisponible');return;}
    // Model is immutable: freeze identity, loaded source map and DS colors BEFORE any await.
    const sources=new Map(sourceCanvases.current),source=img;
    const colors={light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')};
    exporting.current=true;setImageError('');setProjectStatus('Préparation de la sortie…');
    try{
      if(missingLocalFonts(current.annotations,new Set(localFonts.current?.choices.map(f=>f.family))).length)throw Error('Police locale manquante : réimportez le même fichier avant l’export.');
      await document.fonts?.ready;
      if(!mounted.current)return;
      const raster=exportWorkspaceRaster(createWorkspace(visibleDocument(current)),source,colors,ref=>sources.get(ref));
      const result=await invoke<{status:string;path?:string}>('editor_export',{action,w:raster.w,h:raster.h,rgba:rgbaBase64(raster.rgba)});
      if(!mounted.current)return;
      // Avec le toast, le pied de page ne répète pas la confirmation (sans toast : statut accessible).
      if(toast&&(result.status==='copied'||result.status==='saved'))setProjectStatus('');
      else setProjectStatus(result.status==='saved'?`PNG enregistré : ${result.path}`:result.status==='copied'?'Image copiée':result.status==='dropped'?'Image déposée':'Sortie annulée');
      if(result.status==='copied')notify('Image copiée dans le presse-papiers');
      else if(result.status==='saved')notify(`Image enregistrée · ${result.path?.split(/[\\/]/).at(-1)??'PNG'}`);
      return result.status;
    }catch(e){if(mounted.current){const m=friendlyError(e,'L’image n’a pas pu être préparée. Réessayez.');setImageError(m);setProjectStatus('Échec de la sortie');notify(m,{tone:'danger',duration:6000});}}
    finally{exporting.current=false;}
  };
  // Opening creates another editor in the native project route, never replaces this work.
  const importFont=async(file:File)=>{
    if(importing.current||saving.current||exporting.current)return;
    importing.current=true;setFontBusy(true);setImageError('');
    try{
      const held=latestDoc.current,heldSelected=selected;
      localFonts.current??=new LocalFonts();
      const asset=await localFonts.current.import(file);if(!mounted.current)return;
      setFontChoices([...FONT_CHOICES,...localFonts.current.choices]);setTextFontFamily(asset.family);
      const d=latestDoc.current,a=d===held?d?.annotations.find(a=>a.id===heldSelected):undefined;
      if(d&&a?.type==='text')commit(updateAnnotation(d,a.id,{...a,fontFamily:asset.family,style:a.style==='mono'?'plain':a.style}));
      if(textStyle==='mono')setTextStyle('plain');
      setProjectStatus('Police importée pour cette session');notify('Police importée pour cette session · elle n’est pas enregistrée dans le projet');
    }catch(e){if(mounted.current)setImageError(friendlyError(e,'Cette police n’a pas pu être importée.'));}
    finally{importing.current=false;if(mounted.current)setFontBusy(false);}
  };
  const openProject=async()=>{try{setImageError('');const opened=await invoke<boolean>('project_open');if(!opened)setProjectStatus('Ouverture annulée');}catch(e){setImageError(friendlyError(e,'Ce projet n’a pas pu être ouvert.'));}};
  const closing=useRef(false),allowClose=useRef(false);
  const requestClose=async()=>{
    if(closing.current)return;closing.current=true;
    try{
      if(importing.current||saving.current||exporting.current){setImageError('Attendez la fin de l’opération en cours');return;}
      if(latestDoc.current&&latestDoc.current!==savedDoc.current&&latestDoc.current!==pristine.current){
        const choice=await new Promise<CloseChoice>(resolve=>{closeAnswer.current=resolve;setClosePrompt(true);});
        if(choice!=='save'&&choice!=='discard')return;
        if(choice==='save'&&(!await saveProject()||latestDoc.current!==savedDoc.current))return;
      }
      // X3 : sortie animée (jetons DS), immédiate en mouvement réduit.
      await animateOut(root.current,'ps-anim-pop-out',140);
      allowClose.current=true;await win.close();
    }catch(e){allowClose.current=false;root.current?.classList.remove('ps-anim-pop-out');setImageError(friendlyError(e,'La fenêtre n’a pas pu être fermée.'));}
    finally{closing.current=false;}
  };
  const closeHandler=useRef(requestClose);closeHandler.current=requestClose;
  useEffect(()=>{
    let disposed=false;let stop:(()=>void)|undefined;
    void win.onCloseRequested?.(e=>{if(!allowClose.current){e.preventDefault();void closeHandler.current();}}).then(s=>{if(disposed)s();else stop=s;});
    return ()=>{disposed=true;stop?.();};
  },[]);
  const dropImages=async(files:File[])=>{
    if(importing.current||exporting.current||!latestDoc.current){setImageError('Attendez la fin de l’opération en cours');return;}
    importing.current=true;setImportBusy(true);setImageError('');
    try{
      const loaded=await readDroppedImages(files);
      if(!mounted.current||!latestDoc.current)return;
      // Read the latest history AFTER decode: edits/undo during import must not be lost.
      const held=latestDoc.current;
      const placed=loaded.map((s,i)=>({...s.image,transform:[1,0,0,1,frame.x+frame.w+i*24,frame.y+i*24] as Matrix}));
      const next=workspaceDocumentForSave(addWorkspaceImages(createWorkspace(held),placed));
      loaded.forEach(s=>sourceCanvases.current.set(s.image.ref,s.canvas));
      commit(next);
    }catch(error){if(mounted.current)setImageError(friendlyError(error,'Image non importée : formats acceptés PNG, JPEG et WebP.'));}
    finally{importing.current=false;if(mounted.current)setImportBusy(false);}
  };
  const color = (chosenColor ?? cssVar(root.current, '--ps-red')) as HexColor;
  const selColor = cssVar(root.current, '--sel');
  const textFrameColor = cssVar(root.current, '--ps-accent');

  // Clavier : outils (lettres du design), annuler/rétablir, suppression, Échap, et gestes
  // standard (E6) : flèches 1 px / Maj 10 px, Ctrl+C/V/D/A, Entrée (texte, recadrage), Espace.
  const keyDown = (e: KeyboardEvent) => {
    if(closeAnswer.current)return;
    if(projectMenu&&e.key==='Escape'){e.preventDefault();setProjectMenu(false);return;}
    if(recognition){if(e.key==='Escape'){e.preventDefault();closeRecognition();}return;}
    if(backgroundOpen&&e.key==='Escape'){e.preventDefault();closeBackground();return;}
    if(loadError)return;
    if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();void saveProject(e.altKey);return;}
    if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();void openProject();return;}
    const tag=(e.target as HTMLElement)?.tagName;
    if (['INPUT','TEXTAREA','SELECT'].includes(tag)||(e.target as HTMLElement)?.isContentEditable) return;
    if (textEdit) return;
    const k = e.key.toLowerCase();
    if (e.key === ' ' && !e.repeat && !['BUTTON','A'].includes(tag)) { e.preventDefault(); setSpaceHeld(true); return; }
    if (e.ctrlKey && k === 'z' && !e.shiftKey) { e.preventDefault(); dispatch({ type: 'undo' }); return; }
    if (e.ctrlKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); dispatch({ type: 'redo' }); return; }
    if (e.ctrlKey && (k === '+' || k === '=')) { e.preventDefault(); setZoom(nextZoom(z, 1)); return; }
    if (e.ctrlKey && k === '-') { e.preventDefault(); setZoom(nextZoom(z, -1)); return; }
    if (e.ctrlKey && k === '0') { e.preventDefault(); resetView(); return; }
    if (e.ctrlKey && k === 'a' && doc) { e.preventDefault(); setSelection(doc.annotations.filter(a=>!a.hidden&&!a.locked).map(a=>a.id)); return; }
    if (e.ctrlKey && k === 'c') {
      e.preventDefault();
      // Sans annotation sélectionnée, Ctrl+C copie l'image finale, comme le bouton Copier.
      if (!copySelection()) void output('copy'); else notify(selection.length>1?`${selection.length} annotations copiées`:'Annotation copiée');
      return;
    }
    if (e.ctrlKey && k === 'v') { if (clipboard.current?.items.length) { e.preventDefault(); pasteClipboard(); } return; }
    if (e.ctrlKey && k === 'd') { e.preventDefault(); if (copySelection()) pasteClipboard(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && doc?.annotations.some(a=>selection.includes(a.id))) {
      e.preventDefault(); deleteSelection(); return;
    }
    if (e.key.startsWith('Arrow') && !e.ctrlKey && !e.altKey && doc?.annotations.some(a=>selection.includes(a.id))) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      nudgeSelection(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
      return;
    }
    if (e.key === 'Enter') {
      if (tool === 'crop' && pendingCrop) { e.preventDefault(); applyCrop(); return; }
      if (sel?.type === 'text' && !sel.locked) { e.preventDefault(); beginTextEdit(sel, false); return; }
    }
    if (e.key === 'Escape') { cancelImageGesture();setCropPreview(null);start.current=null;setDraft(null);arrowDrag.current=null;setLivePrivacy(null);setMarquee(null);setSelected(null); return; }
    if (!e.ctrlKey && !e.altKey && !e.metaKey) {
      const t = toolByKey(e.key);
      if (t && AVAILABLE.has(t.id)) { setTool(t.id); if(t.id!=='select')setSelected(null);setBackgroundOpen(false);assetEpoch.current++;setEditingContent(true); }
    }
  };
  const keyHandler = useRef(keyDown); keyHandler.current = keyDown;
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyHandler.current(e);
    const up = (e: KeyboardEvent) => { if (e.key === ' ') { setSpaceHeld(false); panStart.current = null; } };
    const blur = () => { setSpaceHeld(false); panStart.current = null; };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  // Pointeur -> coordonnées du document (pixels de l'image).
  const toDoc = (stage: Konva.Stage) => {
    const p = stage.getPointerPosition()!;
    return { x: (p.x - origin.x) / z, y: (p.y - origin.y) / z };
  };
  const onDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const target = e.target;
    if (e.evt.button === 2) return;
    if (textEdit) return; // le clic hors du texte valide la saisie (blur), sans créer autre chose
    const stage = target.getStage()!;
    if (spaceHeld || e.evt.button === 1) { e.evt.preventDefault(); const p = stage.getPointerPosition()!; panStart.current = { x: p.x, y: p.y, pan }; return; }
    if (target.getAttr('name')?.startsWith('crop-')) return;
    const hitId = target.getAttr('annId') as string | undefined;
    const hit = hitId ? doc?.annotations.find(a => a.id === hitId) : undefined;
    if (tool !== 'crop' && hitId && !hit?.locked) {
      if (e.evt.shiftKey) setSelection(s => s.includes(hitId) ? s.filter(x => x !== hitId) : [...s.filter(x => !x.startsWith('image:')), hitId]);
      else if (!isSelected(hitId)) setSelected(hitId);
      return;
    }
    if (tool !== 'crop' && target.getParent()?.className === 'Transformer') return;
    if (!e.evt.shiftKey) setSelected(null);
    if (!doc) return;
    if (tool === 'select') { const p = stage.getPointerPosition()!; setMarquee({ x: p.x, y: p.y, w: 0, h: 0, additive: e.evt.shiftKey }); return; }
    if (!AVAILABLE.has(tool)) return;
    start.current = toDoc(stage);
    strokePoints.current = [{ ...start.current }];
    if (tool === 'highlighter' && img) {
      const [a,b,c,d,x,y] = doc.image.transform, det = a*d-b*c;
      const p = start.current;
      const sourcePoint = { x: (d*(p.x-x)-c*(p.y-y))/det, y: (-b*(p.x-x)+a*(p.y-y))/det };
      // Lecture locale seulement au premier geste, jamais une extraction RGBA 4K à l'ouverture.
      const left=Math.max(0,Math.floor(sourcePoint.x)-64),top=Math.max(0,Math.floor(sourcePoint.y)-64);
      const width=Math.min(img.width-left,129),height=Math.min(img.height-top,129);
      strokeWidth.current=20;
      if(width>0&&height>0){
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
        const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
        ctx.drawImage(img,left,top,width,height,0,0,width,height);
        strokeWidth.current=estimateTextHeight({width,height,data:ctx.getImageData(0,0,width,height).data},
          {x:sourcePoint.x-left,y:sourcePoint.y-top},20);
      }
    }
  };
  const box = (stage: Konva.Stage, shift = false): Gesture => applyDefaults(rawBox(stage, shift), styleDefaults);
  const rawBox = (stage: Konva.Stage, shift: boolean): Gesture => {
    let p = toDoc(stage);
    // Maj : carré / cercle pour les cadres, pas de 45° pour les traits (E6).
    if (shift && start.current && !['pencil','highlighter','counter','crop'].includes(tool)) p = constrainPoint(start.current, p, tool === 'line' || tool === 'arrow' ? 'angle' : 'box');
    if (tool === 'pencil' || tool === 'highlighter') {
      const base = { id: 'draft', transform: IDENTITY, color, points: [...strokePoints.current, p] };
      return tool === 'pencil' ? { ...base, type: 'pencil', thickness, opacity: 1, smoothing: 0.5 }
        : { ...base, type: 'highlighter', thickness: highlighterThickness ?? strokeWidth.current, opacity: 0.35, autoSize: highlighterThickness === null };
    }
    if (tool === 'counter') return { id: 'draft', type: 'counter', transform: IDENTITY, color, thickness: 4, opacity: 1,
      ...start.current!, radius: 24, number: (doc?.annotations.filter((a) => a.type === 'counter').length ?? 0) + 1 };
    if (tool === 'arrow') {
      const s = start.current!;
      return { id: 'draft', type: 'arrow', transform: IDENTITY, color, thickness, opacity: 1,
        start: { ...s }, end: p, style: 'standard',
        control: { x: (s.x + p.x) / 2 - (p.y - s.y) / 4, y: (s.y + p.y) / 2 + (p.x - s.x) / 4 } };
    }
    if (tool === 'line') return {
      id: 'draft', type: 'line', transform: IDENTITY, color, thickness, opacity: 1,
      start: { ...start.current! }, end: p,
    };
    const r = rectFrom(start.current!.x, start.current!.y, p.x, p.y);
    if (tool === 'spotlight') return { id: 'draft', type: 'spotlight', transform: IDENTITY, color, thickness: 4, opacity: 1, dimOpacity: 0.6, ...r };
    if (tool === 'blur') return { id: 'draft', type: 'blur', transform: IDENTITY, color, thickness: 4, opacity: 1, radius: 16, mode: 'secure', ...r };
    if (tool === 'pixelate') return { id: 'draft', type: 'pixelate', transform: IDENTITY, color, thickness: 4, opacity: 1, blockSize: 16, seed: seq, ...r };
    if (tool === 'text') return { id: 'draft', type: 'text', transform: IDENTITY, color, thickness: 4, opacity: 1,
      ...r, text: '', style: textStyle, fontSize: 32, fontFamily: textFontFamily, align: 'left' };
    return { id: 'draft', type: tool === 'rectFill' ? 'rectFill' : tool === 'ellipse' ? 'ellipse' : 'rect', transform: IDENTITY, color, thickness: tool === 'rectFill' ? 4 : thickness, opacity: 1, ...r };
  };
  const onMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage()!;
    if (panStart.current) { const p = stage.getPointerPosition()!, s0 = panStart.current; setPan({ x: s0.pan.x + p.x - s0.x, y: s0.pan.y + p.y - s0.y }); return; }
    if (marquee) { const p = stage.getPointerPosition()!; setMarquee(m => m && { ...m, w: p.x - m.x, h: p.y - m.y }); return; }
    // Curseurs adaptés (E6) : déplacement au survol d'une annotation, sinon celui de l'outil.
    if (!start.current) { const id = e.target.getAttr('annId') as string | undefined; const a = id ? doc?.annotations.find(x => x.id === id) : undefined; stage.container().style.cursor = a && !a.locked ? 'move' : ''; }
    if (start.current) {
      if (tool === 'crop' && doc) {
        const rect = worldCropGesture(start.current, toDoc(e.target.getStage()!), cropRatio);
        if(rect)setCropPreview({base:doc,rect});
        return;
      }
      if (tool === 'pencil' || tool === 'highlighter') strokePoints.current.push(toDoc(e.target.getStage()!));
      setDraft(box(e.target.getStage()!, e.evt.shiftKey));
    }
  };
  // Fin du tracé : position lue au relâchement (pas celle du dernier mouvement rendu).
  const onUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (panStart.current) { panStart.current = null; return; }
    if (marquee) {
      // Coin final lu au relâchement (le dernier mouvement n'est pas forcément encore rendu).
      const end = e.target.getStage()?.getPointerPosition() ?? { x: marquee.x + marquee.w, y: marquee.y + marquee.h };
      const r = { x: Math.min(marquee.x, end.x), y: Math.min(marquee.y, end.y), w: Math.abs(end.x - marquee.x), h: Math.abs(end.y - marquee.y) };
      // Boîte géométrique (points + épaisseur), pas getClientRect : flèches, lignes,
      // crayon et surligneur dessinés par sceneFunc n'ont pas de boîte Konva fiable.
      const hits = (doc?.annotations ?? []).filter(a => { if (a.hidden || a.locked) return false; const b = screenBounds(a); return !!b && intersects(r, b); }).map(a => a.id);
      setSelection(s => marquee.additive ? [...new Set([...s, ...hits])] : hits); setMarquee(null); return;
    }
    if (start.current && doc && tool === 'text') {
      // Texte : saisie directe. Clic = cadre qui suit le texte ; cadre tracé = largeur fixée, taille déduite de sa hauteur.
      const s0 = start.current, p = toDoc(e.target.getStage()!);
      const click = Math.hypot(p.x - s0.x, p.y - s0.y) * z < 4;
      const fontSize = click ? Number(styleDefaults.fontSize ?? Math.round(Math.min(200, Math.max(12, 24 / z)))) : Math.round(Math.min(200, Math.max(8, Math.abs(p.y - s0.y) / 1.25)));
      const base = box(e.target.getStage()!, e.evt.shiftKey) as TextAnnotation;
      const a: TextAnnotation = { ...base, id: newId(), fontSize, ...(click ? { x: s0.x, y: s0.y - fontSize * 0.6, w: fontSize, h: fontSize * 1.2 } : {}) };
      start.current = null; setDraft(null);
      beginTextEdit(fitTextBox(a, click), true, click);
      return;
    }
    if (start.current && doc) {
      if (tool === 'crop') {
        const rect = worldCropGesture(start.current, toDoc(e.target.getStage()!), cropRatio);
        if (rect) setCropPreview({base:doc,rect});
        start.current = null; setDraft(null); return;
      }
      const d = box(e.target.getStage()!, e.evt.shiftKey);
      const valid = d.type === 'counter' || (d.type === 'pencil' || d.type === 'highlighter' ? d.points.length >= 2 : d.type === 'line' || d.type === 'arrow' ? Math.hypot(d.end.x - d.start.x, d.end.y - d.start.y) >= 2 : d.w >= 2 && d.h >= 2);
      if (valid) {
        const a: Annotation = d.type === 'pencil' || d.type === 'highlighter' || d.type === 'counter' || d.type === 'line' || d.type === 'arrow' ? { ...d, id: newId() } : { ...d, id: newId(), x: Math.round(d.x), y: Math.round(d.y), w: Math.round(d.w), h: Math.round(d.h) };
        commit(addAnnotation(doc, a));
        setSelected(a.id);
      }
    }
    start.current = null;
    setDraft(null);
  };

  // Fin de déplacement / transformation : l'annotation reçoit la nouvelle géométrie (une entrée d'historique).
  const clearPrivacyGesture = () => {
    if(privacyFrame.current!==null)cancelAnimationFrame(privacyFrame.current);
    privacyFrame.current=null;pendingPrivacy.current=null;setLivePrivacy(null);
  };
  useEffect(()=>()=>{if(privacyFrame.current!==null)cancelAnimationFrame(privacyFrame.current);},[]);
  const onPrivacyGesture = (a: Annotation, n: Konva.Node, resizing=false) => {
    if(lastPrivacy<0)return;
    pendingPrivacy.current=annotationFromNode(a,n.getTransform().getMatrix() as unknown as import('./model/types').Matrix);
    if(privacyFrame.current===null)privacyFrame.current=requestAnimationFrame(()=>{
      privacyFrame.current=null;setLivePrivacy(pendingPrivacy.current);
    });
  };
  const onDragEnd = (a: Annotation, n: Konva.Node) => {
    if (!doc) return;
    clearPrivacyGesture();
    const moved = annotationFromNode(a,n.getTransform().getMatrix() as unknown as import('./model/types').Matrix);
    if (selection.length > 1 && selection.includes(a.id)) {
      // Déplacement de groupe : une seule entrée d'historique pour toute la sélection.
      const before = annotationNodeMatrix(a), after = annotationNodeMatrix(moved);
      commit(translateSelection(doc, new Set(selection), after[4] - before[4], after[5] - before[5]));
      return;
    }
    commit(updateAnnotation(doc, a.id, moved));
  };
  const nodeId = (n: Konva.Node) => { for (const [id, node] of nodes.current) if (node === n) return id; return undefined; };
  /** Boîte d'une annotation à l'écran (coordonnées de la scène), décalée de (dx, dy) en unités du document. */
  const screenBounds = (a: Annotation, dx = 0, dy = 0) => {
    const b = annotationBounds(a); if (!b) return null;
    return { x: origin.x + (b.x + dx) * z, y: origin.y + (b.y + dy) * z, w: b.w * z, h: b.h * z };
  };
  const dragOrigin = useRef<{ node: Konva.Node; x: number; y: number } | null>(null);
  /** Magnétisme et déplacement de groupe, au niveau de la scène (les événements de glisser remontent). */
  const onStageDragStart = (e: Konva.KonvaEventObject<DragEvent>) => {
    const id = nodeId(e.target); groupDrag.current = null;
    dragOrigin.current = { node: e.target, x: e.target.x(), y: e.target.y() };
    if (!id || id.startsWith('image:') || selection.length < 2 || !selection.includes(id)) return;
    const others = new Map<string, { node: Konva.Node; x: number; y: number }>();
    for (const other of selection) { const n = other !== id ? nodes.current.get(other) : undefined; if (n) others.set(other, { node: n, x: n.x(), y: n.y() }); }
    groupDrag.current = { id, others, x: e.target.x(), y: e.target.y() };
  };
  const onStageDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    const t = e.target, id = nodeId(t);
    if (!id || id.startsWith('image:') || /handle|crop-/.test(t.name())) return;
    if (!e.evt.altKey && selection.length <= 1 && doc) {
      // Même boîte géométrique que le lasso, pour les autres annotations et pour celle qu'on déplace.
      const others = doc.annotations.filter(a => a.id !== id && !a.hidden).map(a => screenBounds(a)).filter((r): r is NonNullable<typeof r> => !!r && (r.w > 0 || r.h > 0));
      others.push({ x: origin.x + frame.x * z, y: origin.y + frame.y * z, w: frame.w * z, h: frame.h * z });
      const moving = doc.annotations.find(a => a.id === id), o = dragOrigin.current;
      const c = t.getClientRect();
      const r = moving && o?.node === t ? screenBounds(moving, t.x() - o.x, t.y() - o.y) : { x: c.x, y: c.y, w: c.width, h: c.height };
      const snap = r ? snapRect(r, others, 6) : { dx: 0, dy: 0, guides: [] };
      if (snap.dx || snap.dy) { const p = t.absolutePosition(); t.absolutePosition({ x: p.x + snap.dx, y: p.y + snap.dy }); }
      setGuides(snap.guides);
    }
    const g = groupDrag.current;
    if (g && g.id === id) { const dx = t.x() - g.x, dy = t.y() - g.y; g.others.forEach(o => o.node.position({ x: o.x + dx, y: o.y + dy })); }
  };
  const onStageDragEnd = () => { groupDrag.current = null; dragOrigin.current = null; setGuides([]); };
  const onTransformEnd = (a: Annotation, n: Konva.Node) => {
    if (!doc || !('w' in a)) return;
    clearPrivacyGesture();
    const moved = annotationFromNode(a,n.getTransform().getMatrix() as unknown as import('./model/types').Matrix);
    // Un cadre de texte redimensionné ne tronque jamais : il regagne la hauteur du contenu.
    const next = moved.type === 'text' ? fitTextBox(moved, false) : moved;
    commit(updateAnnotation(doc, a.id, next));
  };

  // Mesure de fluidité pendant un déplacement (bancs de test) : intervalles entre images.
  const onDragStart = () => {
    dragging.current = true;
    if (!QA_REPORTS) return;
    frames.current = [];
    let last = performance.now();
    const loop = (t: number) => { frames.current.push(t - last); last = t; if (dragging.current) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  };
  const dragging = useRef(false);

  // État publié pour les bancs de test (build QA et vitest uniquement).
  useEffect(() => {
    if (!QA_REPORTS || !doc || !main.current) return;
    const r = main.current.getBoundingClientRect();
    const f = frames.current.slice(1).sort((a, b) => a - b);
    invoke('editor_report', { data: {
      w: doc.w, h: doc.h, crop: doc.crop, zoom: z, stage: [r.left, r.top], origin: [origin.x, origin.y], selected,
      workspace:doc.workspace,image:doc.image,
      annotations: doc.annotations, previewAnnotations: previewDoc?.annotations,
      sources: doc.sources?.map(({w,h,transform})=>({w,h,transform})),
      outputStatus:projectStatus, outputError:imageError, outputBusy:exporting.current,
      paletteColor: doc.annotations.find(a => a.id === selected)?.color ?? color,
      resizeAnchor: tr.current?.findOne('.bottom-right')?.getAbsolutePosition() ?? null,
      controls: Array.from(document.querySelectorAll('[role="radio"], aside input, aside button, header button, footer button')).map((el) => {
        const r = el.getBoundingClientRect();
        return { label: el.getAttribute('aria-label') ?? el.textContent, rect: [r.x, r.y, r.width, r.height] };
      }), canUndo: hist ? canUndo(hist) : false, canRedo: hist ? canRedo(hist) : false,
      frames: f.length ? { n: f.length, median: f[Math.floor(f.length / 2)], p95: f[Math.floor(f.length * 0.95)], max: f[f.length - 1] } : null,
    } });
  });

  const sel = selection.length === 1 ? doc?.annotations.find((a) => a.id === selected) ?? null : null;
  const selAnns = doc ? doc.annotations.filter(a => selection.includes(a.id)) : [];
  const resizeTarget=doc?(selectedImage!==null?imageDimensions(doc,selectedImage):{w:doc.w,h:doc.h}):{w:1,h:1};
  const resizeWidth=Number(resizeW||Math.max(1,Math.round(resizeTarget.w)));
  const resizeHeight=Number(resizeH||Math.max(1,Math.round(resizeTarget.h)));
  const editSize=(axis:'w'|'h',text:string)=>{
    const n=Number(text.replace(/\s/g,'')),ok=Number.isFinite(n)&&n>0;
    if(axis==='w'){setResizeW(text);if(keepImageRatio&&ok)setResizeH(String(Math.max(1,Math.round(n*resizeTarget.h/resizeTarget.w))));}
    else {setResizeH(text);if(keepImageRatio&&ok)setResizeW(String(Math.max(1,Math.round(n*resizeTarget.w/resizeTarget.h))));}
  };
  /** Dimensions appliquées à la validation (Entrée ou sortie du champ), sans bouton dédié. */
  const applyResize=()=>{
    if(!doc||(!resizeW&&!resizeH))return;
    const w=Number(resizeW.replace(/\s/g,'')||resizeTarget.w),h=Number(resizeH.replace(/\s/g,'')||resizeTarget.h);
    if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||w*h>67108864){setImageError('Dimensions refusées : entiers de 1 à 16 384 px.');setResizeW('');setResizeH('');return;}
    if(w===Math.round(resizeTarget.w)&&h===Math.round(resizeTarget.h)){setResizeW('');setResizeH('');return;}
    try{setZoom(z);commit(selectedImage!==null?resizeImage(doc,selectedImage,w,h):resize(doc,w,h));setResizeW('');setResizeH('');setImageError('');}
    catch(e){setImageError(friendlyError(e,'Ces dimensions ne peuvent pas être appliquées.'));}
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
    setTextStyle(style);
    if (doc && sel?.type === 'text' && sel.style !== style) commit(updateAnnotation(doc, sel.id, fitTextBox({ ...sel, style }, false)));
  };
  /** Curseurs de l'inspecteur : aperçu continu, une seule entrée d'historique au relâchement. */
  const renderControl=(c:StyleControl)=>{
    const value=styleDraft?.control.id===c.id?styleDraft.value:controlValue(c);
    if(c.kind==='slider'){
      const v=Number(value);
      return <div key={c.id} className="ed-control" onPointerUp={commitStyleDraft} onKeyUp={commitStyleDraft} onBlur={commitStyleDraft}>
        <Slider label={c.label} value={v} min={c.min} max={Math.max(c.max,v)} step={c.step??1} format={c.format??(x=>String(x))}
          onChange={n=>setStyleDraft({control:c,value:n})}/>
      </div>;
    }
    if(c.kind==='toggle')return <div key={c.id} className="ps-row ed-control"><span className="t-sm t-2" style={{flex:1}}>{c.label}</span><Toggle label={c.label} checked={Boolean(value)} onChange={v=>applyStyle(c,v)}/></div>;
    return <div key={c.id} className="ps-row ed-control"><span className="t-sm t-2" style={{width:72,flex:'none'}}>{c.label}</span>
      <Segmented<string> className="ed-control__choice" ariaLabel={c.label} value={String(value)} options={c.options.map(o=>({value:o.value,label:o.label,icon:o.icon}))} onChange={v=>applyStyle(c,v)}/></div>;
  };
  const multi = selAnns.length > 1;
  const cur = TOOLS.find((t) => t.id === (sel?.type ?? (multi ? 'select' : tool))) ?? TOOLS[0];
  const styledType: string = sel?.type ?? (multi ? 'select' : tool);
  const styleTypes = selAnns.length ? [...new Set(selAnns.map(a => a.type))] : [tool];
  const controls = selectionControls(styleTypes);
  const controlValue = (c: StyleControl) => { const a = selAnns.find(x => (c.types as readonly string[]).includes(x.type)); return a ? c.read(a) : styleDefaults[c.id] ?? c.fallback; };
  const showPalette = !styleTypes.some(t => COLORLESS.has(t)) && !(tool === 'select' && !selAnns.length) && selectedImage === null;
  const currentThickness = sel?.thickness ?? (highlighterThickness ?? 20);
  const win = getCurrentWindow();
  const dirty = !!doc && doc !== savedDoc.current && doc !== pristine.current;
  const title = projectPath ? projectPath.split(/[\\/]/).at(-1)! : info ? captureTitle(info.at) : 'PromptShot';

  const renderAnn = (a: Annotation, isDraft = false) => {
    if (isDraft && tool === 'crop' && 'w' in a) return <KRect key="crop-draft" x={a.x} y={a.y} width={a.w} height={a.h}
      stroke={selColor} strokeWidth={1/z} dash={[6/z,4/z]} listening={false} />;
    // Every visible annotation is painted by drawAnnotation, the painter the export
    // compositor uses: preview and PNG are the same pixels. hitFunc keeps the
    // previous hit regions (strokes with a screen-sized margin, filled boxes).
    const paint = (local: LocalAnnotation) => (ctx: Konva.Context) => drawAnnotation(ctx._context, local, {
      light: cssVar(root.current, '--ps-white'), dark: cssVar(root.current, '--ps-black'),
    });
    const common = {
      ref: (n: Konva.Node | null) => {
        if (!n || isDraft) return;
        nodes.current.set(a.id, n);
        // Tracés dessinés par sceneFunc : Konva ne connaît pas leur étendue (0 × 0). On lui
        // donne la boîte géométrique locale, pour le cadre de sélection multiple notamment.
        if (a.type === 'arrow' || a.type === 'line' || a.type === 'pencil' || a.type === 'highlighter') {
          const b = annotationBounds({ ...a, transform: IDENTITY });
          if (b) (n as Konva.Shape).getSelfRect = () => ({ x: b.x, y: b.y, width: b.w, height: b.h });
        }
      },
      annId: isDraft ? undefined : a.id, draggable: !isDraft, listening: !isDraft,
      onDragStart, onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => { dragging.current = false; onDragEnd(a, e.target); },
    };
    if (a.type === 'pencil' || a.type === 'highlighter') return <KShape key={a.id} {...decompose(a.transform)} {...common}
      stroke={a.color} strokeWidth={a.thickness} hitStrokeWidth={Math.max(a.thickness,12/z)} lineCap="round" lineJoin="round"
      sceneFunc={paint(a)}
      hitFunc={(ctx, shape) => { const pts = a.type === 'pencil' ? smoothStroke(a.points, a.smoothing) : a.points;
        if (!pts.length) return; ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); pts.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
        if (pts.length === 1) ctx.lineTo(pts[0].x + 0.01, pts[0].y); ctx.strokeShape(shape); }} />;
    if (a.type === 'counter') return <Group key={a.id} {...decompose(annotationNodeMatrix(a))} {...common}>
      <KShape annId={isDraft ? undefined : a.id} x={-a.radius} y={-a.radius} width={a.radius*2} height={a.radius*2} fill={a.color}
        sceneFunc={paint({ ...a, x: a.radius, y: a.radius })}
        hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.arc(a.radius, a.radius, a.radius, 0, Math.PI * 2); ctx.fillStrokeShape(shape); }} />
    </Group>;
    if (a.type === 'text') return <KShape key={a.id} {...decompose(annotationNodeMatrix(a))} {...common}
      width={a.w} height={a.h} fill={a.color}
      onTransformEnd={(e) => { onTransformEnd(a,e.target); }}
      hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.rect(0, 0, a.w, a.h); ctx.fillStrokeShape(shape); }}
      sceneFunc={paint({ ...a, x: 0, y: 0 })} />;
    if (a.type === 'line' || a.type === 'arrow') return <KShape key={a.id} {...decompose(a.transform)} {...common}
      fill={a.color} stroke={a.color} lineCap="round" lineJoin="round" strokeWidth={a.type === 'arrow' ? arrowGeometry(a).strokeWidth : a.thickness}
      hitStrokeWidth={Math.max(a.thickness, 12 / z)}
      sceneFunc={paint(a)}
      hitFunc={(ctx, shape) => {
        const g = arrowGeometry(a);
        ctx.beginPath(); ctx.moveTo(g.points[0].x, g.points[0].y); g.points.slice(1).forEach(p => ctx.lineTo(p.x, p.y)); ctx.strokeShape(shape);
        if (g.outline.length) { ctx.beginPath(); ctx.moveTo(g.outline[0].x, g.outline[0].y); g.outline.slice(1).forEach(p => ctx.lineTo(p.x, p.y)); ctx.closePath(); ctx.fillShape(shape); }
        for (const h of g.heads) { ctx.beginPath(); ctx.moveTo(h.points[0].x, h.points[0].y); ctx.lineTo(h.points[1].x, h.points[1].y); ctx.lineTo(h.points[2].x, h.points[2].y); ctx.closePath(); ctx.fillShape(shape); }
      }} />;
    if (a.type === 'spotlight') return <KRect key={a.id} {...decompose(annotationNodeMatrix(a))}
      width={a.w} height={a.h} opacity={a.dimOpacity}
      ref={(n)=>{if(n&&!isDraft)nodes.current.set(a.id,n);}} annId={isDraft?undefined:a.id}
      draggable={!isDraft} listening={!isDraft} onDragStart={onDragStart}
      onDragEnd={(e)=>{dragging.current=false;onDragEnd(a,e.target);}}
      onTransformEnd={(e)=>{onTransformEnd(a,e.target);}}
      fill={cssVar(root.current,'--ps-black')}
      sceneFunc={(ctx)=>{const n=ctx._context;n.save();n.fillStyle=cssVar(root.current,'--ps-black');
        n.beginPath();n.rect(-doc!.w*3,-doc!.h*3,doc!.w*7,doc!.h*7);n.rect(0,0,a.w,a.h);n.fill('evenodd');n.restore();}}
      hitFunc={(ctx,shape)=>{ctx.beginPath();ctx.rect(0,0,a.w,a.h);ctx.fillStrokeShape(shape);}} />;
    if (a.type === 'blur' || a.type === 'pixelate') return <KRect key={a.id} {...decompose(annotationNodeMatrix(a))}
      width={a.w} height={a.h}
      ref={(n)=>{if(n&&!isDraft)nodes.current.set(a.id,n);}} annId={isDraft?undefined:a.id}
      fill="transparent" stroke={isDraft||a.id===selected?selColor:undefined} strokeWidth={1/z}
      draggable={!isDraft} listening={!isDraft} onDragStart={onDragStart}
      onDragMove={(e)=>onPrivacyGesture(a,e.target)} onTransform={(e)=>onPrivacyGesture(a,e.target,true)}
      onDragEnd={(e)=>{dragging.current=false;onDragEnd(a,e.target);}}
      onTransformEnd={(e)=>{onTransformEnd(a,e.target);}} />;
    if (a.type !== 'rect' && a.type !== 'rectFill' && a.type !== 'ellipse') return null;
    return (
      <KShape key={a.id} {...decompose(annotationNodeMatrix(a))} {...common}
        sceneFunc={paint({ ...a, x: 0, y: 0 })}
        hitFunc={(ctx, shape) => {
          ctx.beginPath();
          if (a.type === 'ellipse') ctx.ellipse(a.w / 2, a.h / 2, Math.abs(a.w / 2), Math.abs(a.h / 2), 0, 0, Math.PI * 2);
          else ctx.rect(0, 0, a.w, a.h);
          ctx.fillStrokeShape(shape);
        }}
        width={a.w} height={a.h}
        stroke={a.color} strokeWidth={a.thickness}
        hitStrokeWidth={Math.max(a.thickness, 12 / z)} strokeEnabled={a.type !== 'rectFill'} fillEnabled={a.type === 'rectFill'} fill={a.color}
        onTransformEnd={(e) => { onTransformEnd(a,e.target); }} />
    );
  };

  const layers = useMemo(() => [...(doc?.annotations ?? [])].reverse(), [doc]);
  const dropLayer=(target:string,front:boolean)=>{
    const active=layerDrag.current;layerDrag.current=null;setLayerDrop(null);
    const d=latestDoc.current;
    if(!active||d!==active.base||active.id===target||active.id.startsWith('image:'))return;
    const remaining=d.annotations.filter(a=>a.id!==active.id);
    const at=remaining.findIndex(a=>a.id===target);if(at<0)return;
    const index=at+(front?1:0);
    if(d.annotations.findIndex(a=>a.id===active.id)!==index)commit(reorderAnnotation(d,active.id,index));
  };
  const chooseTool = (id: ToolId) => { setTool(id); if (id !== 'select') setSelected(null); setRecognition(false); setBackgroundOpen(false); assetEpoch.current++; setEditingContent(true); };
  const lightTheme = !!root.current?.closest('.ps-light');
  const showOutput = !!doc && (backgroundOpen || (!!doc.background || !!doc.presentationShadow) && !editingContent);
  const docState = dirty ? 'Modifié' : projectPath && doc === savedDoc.current ? 'Enregistré' : '';
  const emptyCanvas = !!doc && doc.annotations.length === 0 && !doc.sources?.length;
  if (loadError) return <LoadFailure message={loadError} onOpen={() => void openProject()} />;
  return (
    <div className="ed-root" ref={root} data-narrow={narrow || undefined}>
      {closePrompt&&<ConfirmClose project={!!projectPath} onChoice={answerClose}/>}
      {preview&&!preview.canvas&&<div role="alert" className="ed-banner t-sm">Aperçu indisponible : image trop grande ou source absente.</div>}
      {doc?.annotations.some(a=>a.type==='text'&&a.fontFamily.startsWith('PSLocal_'))&&<div role="status" className="ed-banner t-sm">Police importée pour cette session : elle ne sera pas enregistrée dans le projet{missingLocalFonts(doc.annotations,new Set(localFonts.current?.choices.map(f=>f.family))).length>0?' · réimportez-la pour exporter':''}</div>}
      <TitleBar title={title} icon="image"
        actions={<>
          <IconButton icon="sidebar" label={inspectorVisible?'Masquer l’inspecteur':'Afficher l’inspecteur'} aria-pressed={inspectorVisible} disabled={!doc}
            onClick={()=>{if(narrow)setDrawerOpen(o=>!o);else setPanelOpen(o=>!o);}} />
          <div className="ed-menu-anchor">
            <IconButton icon="folder" label="Projet" active={projectMenu} aria-haspopup="menu" aria-expanded={projectMenu} onClick={()=>setProjectMenu(o=>!o)} />
            {projectMenu&&<><div className="ed-menu-scrim" onPointerDown={()=>setProjectMenu(false)} /><div className="ed-project-menu"><Menu ariaLabel="Projet" items={[
              {label:'Ouvrir un projet…',icon:'folder',keys:['Ctrl','O'],onSelect:()=>{setProjectMenu(false);void openProject();}},
              'separator',
              {label:'Enregistrer le projet',icon:'save',keys:['Ctrl','S'],disabled:!doc,onSelect:()=>{setProjectMenu(false);void saveProject();}},
              {label:'Enregistrer sous…',icon:'file',keys:['Ctrl','Alt','S'],disabled:!doc,onSelect:()=>{setProjectMenu(false);void saveProject(true);}},
            ]}/></div></>}
          </div>
          <Divider />
          <Button size="sm" variant="ghost" icon="grip" disabled={!doc||importBusy} aria-label="Glisser" data-tip="Maintenez et glissez l’image vers une application" onMouseDown={e=>{if(e.button===0&&e.buttons===1){e.preventDefault();void output('drag');}}}><span className="ed-action-label">Glisser</span></Button>
          <Button size="sm" icon="share" disabled={!doc} aria-label="Exporter" data-tip="Enregistrer en PNG" onClick={()=>void output('save')}><span className="ed-action-label">Exporter</span></Button>
          <GooeyButton label="Copier" icon="copy" onClick={()=>void output('copy')} secondaryIcon="check" secondaryLabel="Copier et fermer" onSecondary={()=>void output('copy').then(status=>{if(status==='copied')void requestClose();})} />
        </>}
        meta={docState?<span className="ed-doc-state t-sm" data-state={dirty?'dirty':'saved'} title={projectStatus}><span className="ed-doc-state__dot" aria-hidden="true"/>{docState}</span>:undefined}
        onMinimize={() => win.minimize()} onMaximize={() => win.toggleMaximize()} onClose={() => void requestClose()} />
      <div className="ed-body">
        <main className="ed-main" ref={main} data-tool={tool} data-space={spaceHeld||undefined} data-dropping={dropping||undefined}
          onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';if(!dropping&&Array.from(e.dataTransfer.types).includes('Files'))setDropping(true);}}
          onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDropping(false);}}
          onDrop={e=>{e.preventDefault();setDropping(false);void dropImages(Array.from(e.dataTransfer.files));}}>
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
          {doc&&img&&showOutput?<BackgroundPreview doc={previewDoc!} interactive={marginPreview?.base===doc} source={img} resolve={resolveAsset} colors={{light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')}} zoom={zoom} view={view}/>:view.w > 0 && doc && img && (
            <Stage className="ed-stage" width={view.w} height={view.h} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp}
              onDblClick={e=>{const id=e.target.getAttr('annId') as string|undefined;const a=id?doc.annotations.find(x=>x.id===id):undefined;if(a?.type==='text'&&!a.locked){setEditingContent(true);beginTextEdit(a,false);}}}
              onDragStart={onStageDragStart} onDragMove={onStageDragMove} onDragEnd={onStageDragEnd}>
              {/* Image sur son propre calque : elle n'est pas redessinée pendant un déplacement. */}
              <Layer>
                <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z}>
                  {/* E18 : l'image repose sur une ombre douce, comme une feuille posée sur le plan de travail. */}
                  {!preview&&createWorkspace(previewDoc!).imageOrder.map(index=>{const source=imageLayers(previewDoc!)[index];return <KRect key={`shadow:${index}`} {...decompose(source.transform)} width={source.w} height={source.h}
                    fill={cssVar(root.current,'--s1')||'#111'} shadowColor="#000" shadowBlur={lightTheme?24:40} shadowOpacity={lightTheme?0.16:0.55} shadowOffsetY={lightTheme?6:14} shadowForStrokeEnabled={false} listening={false} perfectDrawEnabled={false}/>;})}
                  {createWorkspace(previewDoc!).imageOrder.map(index=>{const source=imageLayers(previewDoc!)[index];return <KImage key={`image:${index}`} image={index===0?img:sourceCanvases.current.get(source.ref)}
                    {...decompose(source.transform)} width={source.w} height={source.h} opacity={preview?0:1}
                    ref={node=>{if(node)nodes.current.set(`image:${index}`,node);else nodes.current.delete(`image:${index}`);}}
                    annId={selectedImage!==null&&tool!=='crop'?`image:${index}`:undefined}
                    listening={selectedImage!==null&&tool!=='crop'} draggable={selectedImage!==null&&tool!=='crop'}
                    onDragStart={e=>beginImageGesture(index,e.target)} onDragMove={e=>moveImageGesture(e.target)} onDragEnd={e=>moveImageGesture(e.target,true)}
                    onTransformStart={e=>beginImageGesture(index,e.target)} onTransform={e=>moveImageGesture(e.target)} onTransformEnd={e=>moveImageGesture(e.target,true)} />;})}
                  {preview?.canvas && <KImage image={preview.canvas} x={preview.x} y={preview.y} width={preview.w} height={preview.h} listening={false}/> }
                </Group>
              </Layer>
              <Layer>
                <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z}>
                  {previewDoc!.annotations.map((a,i) => i<=lastPrivacy ?
                    <Group key={`hit-${a.id}`} opacity={0}
                      onDragMove={(e)=>onPrivacyGesture(a,e.target)} onTransform={(e)=>onPrivacyGesture(a,e.target,true)}>
                      {renderAnn(a)}
                    </Group> : renderAnn(a))}
                  {draft && draft.type!=='counter' && renderAnn(draft, true)}
                  {draft?.type==='text' && <>
                    <KRect name="text-creation-backing" {...decompose(annotationNodeMatrix(draft))} width={draft.w} height={draft.h} stroke={cssVar(root.current,'--ps-black')} strokeWidth={3.5/z} listening={false}/>
                    <KRect name="text-creation-outline" {...decompose(annotationNodeMatrix(draft))} width={draft.w} height={draft.h} stroke={textFrameColor} strokeWidth={1.5/z} listening={false}/>
                  </>}
                  {(sel?.type === 'arrow'||sel?.type === 'line') && Object.entries(arrowHandlePoints((livePrivacy?.type==='arrow'||livePrivacy?.type==='line')&&livePrivacy.id===sel.id?livePrivacy:sel)).map(([name, point]) => {
                    const handle=name as ArrowHandle;
                    const move=(e: Konva.KonvaEventObject<DragEvent>, finish=false) => {
                      e.cancelBubble=true;
                      const active=arrowDrag.current;
                      if(!active)return;
                      try {
                        const next=moveArrowHandle(active.annotation,active.handle,e.target.position());
                        if(finish){arrowDrag.current=null;setLivePrivacy(null);const current=latestDoc.current;if(current&&current.annotations.includes(active.annotation)&&JSON.stringify(next)!==JSON.stringify(active.annotation))commit(updateAnnotation(current,next.id,next));}
                        else setLivePrivacy(next);
                      } catch {arrowDrag.current=null;setLivePrivacy(null);}
                    };
                    return <KRect key={`${sel.type}-handle-${handle}`} name={`${sel.type}-handle-${handle}`} annId={sel.id}
                      {...handleAttrs(point.x,point.y,z,cssVar(root.current,'--ps-white'),cssVar(root.current,'--ps-black'))}
                      cornerRadius={handle==='middle'?HANDLE_SIZE/2/z:HANDLE_RADIUS/z} draggable
                      onMouseDown={e=>{e.cancelBubble=true;}}
                      onDragStart={e=>{e.cancelBubble=true;arrowDrag.current={annotation:sel,handle};}}
                      onDragMove={e=>move(e)} onDragEnd={e=>move(e,true)} />;
                  })}
                  {visibleCrop && <>
                    <KShape listening={false} sceneFunc={(ctx) => {
                      const c=visibleCrop;const native=ctx._context;
                      native.save();native.fillStyle=cssVar(root.current,'--scrim');
                      native.beginPath();native.rect(-origin.x/z,-origin.y/z,view.w/z,view.h/z);native.rect(c.x,c.y,c.w,c.h);native.fill('evenodd');native.restore();
                    }} />
                    <KRect name="crop-preview" x={visibleCrop.x} y={visibleCrop.y} width={visibleCrop.w} height={visibleCrop.h}
                      fill="transparent" stroke={selColor} strokeWidth={1/z} listening={!!pendingCrop} draggable={!!pendingCrop}
                      onMouseDown={e=>{e.cancelBubble=true;}}
                      onDragMove={e=>{
                        e.cancelBubble=true;if(!pendingCrop)return;
                        const x=Math.round(e.target.x()),y=Math.round(e.target.y());
                        e.target.position({x,y});setCropPreview({base:doc,rect:{...pendingCrop,x,y}});
                      }} />
                    {pendingCrop && (['nw','ne','sw','se'] as const).map(corner=>{
                      const c=pendingCrop,right=corner.endsWith('e'),bottom=corner.startsWith('s');
                      return <KRect key={corner} name={`crop-handle-${corner}`} {...handleAttrs(c.x+(right?c.w:0),c.y+(bottom?c.h:0),z,cssVar(root.current,'--ps-white'),cssVar(root.current,'--ps-black'))} draggable
                        onMouseDown={e=>{e.cancelBubble=true;}}
                        onDragMove={e=>{e.cancelBubble=true;const rect=worldCropGesture({x:c.x+(right?0:c.w),y:c.y+(bottom?0:c.h)},e.target.position(),cropRatio);if(rect)setCropPreview({base:doc,rect});}} />;
                    })}
                  </>}
                </Group>
                {sel?.type==='text' && <Transformer name="text-selection-backing" ref={textFrameBacking} listening={false} resizeEnabled={false} rotateEnabled={false} ignoreStroke
                  borderStroke={cssVar(root.current,'--ps-black')} borderStrokeWidth={3.5} keepRatio={false}/>}
                <Transformer name="selection-transformer" ref={tr} resizeEnabled={!multi && (selectedImage!==null || !!sel && 'w' in sel)}
                  rotateEnabled={!multi && selectedImage===null && !!sel && ['rect','rectFill','ellipse','text'].includes(sel.type)} rotationSnaps={ROTATION_SNAPS} rotationSnapTolerance={6} rotateAnchorOffset={ROTATE_OFFSET}
                  ignoreStroke anchorSize={HANDLE_SIZE} anchorCornerRadius={HANDLE_RADIUS}
                  borderStroke={sel?.type==='text'?textFrameColor:selColor} borderStrokeWidth={sel?.type==='text'?1.5:1}
                  anchorStroke={cssVar(root.current,'--ps-black')} anchorStrokeWidth={HANDLE_STROKE}
                  anchorFill={cssVar(root.current,'--ps-white')} keepRatio={false}
                  anchorStyleFunc={(anchor)=>{anchor.shadowColor(HANDLE_SHADOW.color);anchor.shadowBlur(HANDLE_SHADOW.blur);anchor.shadowOffsetY(HANDLE_SHADOW.offsetY);anchor.shadowForStrokeEnabled(false);
                    if(anchor.hasName('rotater'))anchor.cornerRadius(HANDLE_SIZE/2);}} />
              </Layer>
              {/* Guides de magnétisme et lasso de sélection (coordonnées écran). */}
              <Layer listening={false}>
                {guides.map((g,i)=><KLine key={i} points={g.axis==='x'?[g.at,g.from-8,g.at,g.to+8]:[g.from-8,g.at,g.to+8,g.at]} stroke={cssVar(root.current,'--ps-pink')||'#FF5FA2'} strokeWidth={1} />)}
                {marquee&&<KRect x={Math.min(marquee.x,marquee.x+marquee.w)} y={Math.min(marquee.y,marquee.y+marquee.h)} width={Math.abs(marquee.w)} height={Math.abs(marquee.h)}
                  fill={cssVar(root.current,'--sel-soft')} stroke={selColor} strokeWidth={1} dash={[4,3]} />}
              </Layer>
            </Stage>
          )}
          {/* E15 : zones de texte reconnues, surlignées sur l'image (sortie sans fond : mêmes pixels que le cadre affiché). */}
          {recognition&&ocrRegions&&doc&&!showOutput&&Math.round(ocrRegions.w)===Math.round(frame.w)&&Math.round(ocrRegions.h)===Math.round(frame.h)&&<div className="ed-ocr-regions" aria-hidden="true">
            {ocrRegions.boxes.map(([bx,by,bw,bh],i)=><span key={i} className="ed-ocr-region" style={{left:origin.x+(frame.x+bx)*z-3,top:origin.y+(frame.y+by)*z-2,width:bw*z+6,height:bh*z+4,animationDelay:`${Math.min(i,12)*30}ms`}}/>)}
          </div>}
          {textEdit&&!backgroundOpen&&<TextEditor annotation={textEdit.draft} zoom={z} origin={origin} caret={textEdit.draft.style==='filled'||textEdit.draft.style==='banner'||textEdit.draft.style==='speech'?cssVar(root.current,'--ps-white'):textEdit.draft.color}
            onChange={text=>setTextEdit(t=>t&&{...t,draft:fitTextBox({...t.draft,text},t.auto)})} onDone={finishTextEdit} />}
        </main>
        {recognition&&recognitionSnapshot?<div className={narrow?'ed-drawer':'ed-side'}><RecognitionPanel snapshot={recognitionSnapshot} onClose={closeRecognition} preferredLanguage={ocrLanguage} onRegions={setOcrRegions}/></div>:backgroundOpen&&doc?<div className={narrow?'ed-drawer':'ed-side'}><BackgroundPanel revision={doc} value={doc.background} onChange={changeBackground} onMarginPreview={(background,shadow)=>{
          if(!background){setMarginPreview(null);return;}
          const d=latestDoc.current;if(!d)return;
          try{const {w,h}=backgroundContentSize(d);const presentationShadow=shadow??d.presentationShadow;presentationGeometry(w,h,background,presentationShadow);setMarginPreview({base:d,background,presentationShadow});setImageError('');}
          catch{setImageError('Fond refusé : l’image finale dépasserait la taille maximale (16 384 px de côté).');}
        }} presentationShadow={doc.presentationShadow??false} onPresentationShadowChange={changePresentationShadow} shadowStyle={doc.presentationShadowStyle} onShadowStyleChange={changeShadowStyle} onClose={()=>{setMarginPreview(null);closeBackground();}} onImport={importBackground} busy={importBusy}/></div>
        :inspectorVisible&&doc?<div className={narrow?'ed-drawer':'ed-side'}><aside className="ps-panel ed-panel" aria-label="Inspecteur"><GooeyScroll ariaLabel="Propriétés de l’éditeur" className="ed-panel-scroll">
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
              <Button size="sm" variant="ghost" icon="wand" aria-label="Taille automatique" aria-pressed={sel?.type==='highlighter'?sel.autoSize:highlighterThickness===null}
                onClick={() => { setHighlighterThickness(null); if (doc && sel?.type === 'highlighter' && !sel.autoSize) commit(updateAnnotation(doc, sel.id, { ...sel, autoSize: true })); }}>Taille automatique</Button>
            </>}
          </PanelSection>}
          {styledType === 'text' && <PanelSection title="Texte" aside={<span className="t-xs t-3">Double-clic : modifier</span>}>
            <FontPicker busy={fontBusy} onImport={importFont} choices={fontChoices}
              value={(sel?.type === 'text' ? sel.style : textStyle) === 'mono' ? 'Geist Mono Variable' : sel?.type === 'text' ? sel.fontFamily : textFontFamily}
              onChange={fontFamily=>{
                if(!fontChoices.some(f=>f.family===fontFamily))return;
                setTextFontFamily(fontFamily);
                // Only an explicit font edit exits legacy mono; opening is inert.
                if(textStyle==='mono')setTextStyle('plain');
                if(doc && sel?.type==='text')commit(updateAnnotation(doc,sel.id,fitTextBox({...sel,fontFamily,
                  style:sel.style==='mono'?'plain':sel.style},false)));
              }} />
            {missingLocalFonts(doc.annotations,new Set(localFonts.current?.choices.map(f=>f.family))).length>0&&<span role="alert" className="t-sm ed-warn">Police manquante : réimportez-la pour exporter.</span>}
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
            <Segmented<string> ariaLabel="Ratio de recadrage" value={cropRatio===null?'free':String(cropRatio)}
              options={[{value:'free',label:'Libre'},{value:'1',label:'1:1'},{value:String(16/9),label:'16:9'},{value:String(4/3),label:'4:3'}]}
              onChange={(v)=>setCropRatio(v==='free'?null:Number(v))} />
            {pendingCrop ? <div className="ed-crop-actions"><Button variant="primary" aria-label="Valider le recadrage" onClick={applyCrop}>Valider <Kbd keys="Entrée"/></Button><Button variant="ghost" aria-label="Annuler le recadrage" onClick={()=>{setCropPreview(null);start.current=null;setDraft(null);}}>Annuler</Button></div>
              : <p className="t-sm t-3">Tracez la zone à conserver.</p>}
          </PanelSection>}
          {showPalette&&<Palette color={sel?.color ?? selAnns[0]?.color ?? color} onChange={(value) => {
            const next = value as HexColor;
            setChosenColor(next);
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
                <Input size="sm" mono aria-label="Largeur image" leadingIcon={undefined} trailing="L" value={resizeW||String(resizeWidth)} onChange={e=>editSize('w',e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyResize();}if(e.key==='Escape'){e.preventDefault();setResizeW('');setResizeH('');}}} onBlur={e=>{if(!e.currentTarget.closest('.ed-image-size')?.contains(e.relatedTarget as Node))applyResize();}} />
                <IconButton icon={keepImageRatio?'lock':'unlock'} size="sm" label="Conserver les proportions" active={keepImageRatio} onClick={()=>{setKeepImageRatio(k=>!k);setResizeW('');setResizeH('');}} />
                <Input size="sm" mono aria-label="Hauteur image" trailing="H" value={resizeH||String(resizeHeight)} onChange={e=>editSize('h',e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyResize();}if(e.key==='Escape'){e.preventDefault();setResizeW('');setResizeH('');}}} onBlur={e=>{if(!e.currentTarget.closest('.ed-image-size')?.contains(e.relatedTarget as Node))applyResize();}} />
              </div>
            </div>
            {importBusy&&<p role="status" className="t-sm t-3">Import en cours…</p>}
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
                    <IconButton icon="trash" size="sm" label="Supprimer le calque" disabled={a.locked} onClick={e=>{e.stopPropagation();setSelection([a.id]);const next=removeSelection(doc,new Set([a.id]));commit(next);setSelection([]);notify('Annotation supprimée',{action:{label:'Annuler',onClick:()=>{if(latestDoc.current===next)dispatch({type:'undo'});}}});}} />
                  </span>
                </div>
              ))}
              {createWorkspace(doc).imageOrder.map(index=>{const source=imageLayers(doc)[index];return renaming?.id===`image:${index}`?renameInput(`image:${index}`):<div key={`image:${index}`} role="listitem" draggable tabIndex={0} aria-label={source.name??`Image ${index+1}`}
                onDragStart={e=>{layerDrag.current={id:`image:${index}`,base:doc};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',`image:${index}`);}}
                onDragOver={e=>{if(layerDrag.current?.base===doc&&layerDrag.current.id.startsWith('image:')){e.preventDefault();e.dataTransfer.dropEffect='move';}}}
                onDrop={e=>{e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();dropImage(index,e.clientY<r.top+r.height/2);}}
                onDragEnd={()=>{layerDrag.current=null;setLayerDrop(null);}}
                className={`ed-layer ed-image-layer${selected===`image:${index}`?' is-on':''}`} data-image-index={index}
                aria-pressed={selected===`image:${index}`} onDoubleClick={()=>beginRename(`image:${index}`,source.name??`Image ${index+1}`)} onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();setTool('select');setSelected(`image:${index}`);setEditingContent(true);}if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation();const order=createWorkspace(doc).imageOrder,next=order.indexOf(index)+(e.key==='ArrowUp'?1:-1);if(next>=0&&next<order.length)reorderImage(index,next);}if(e.key==='F2'){e.preventDefault();e.stopPropagation();beginRename(`image:${index}`,source.name??`Image ${index+1}`);}}} onClick={()=>{setTool('select');setSelected(`image:${index}`);setEditingContent(true);}}>
                <span className="ed-layer__thumb"><Icon name="image" size={14}/></span><span className="ed-layer__name t-sm">{source.name??`Image ${index+1}`}</span>
              </div>;}).reverse()}
            </div>
          </PanelSection>
        </GooeyScroll></aside></div>:null}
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
