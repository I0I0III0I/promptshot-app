import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getSettings as readEditorDefaults } from '../settings/api';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { Stage, Layer, Group, Line as KLine, Circle as KCircle, Text as KText, Image as KImage, Rect as KRect, Shape as KShape, Transformer } from 'react-konva';
import type Konva from 'konva';
import { Divider, FloatingBar, Icon, IconButton, Button, GooeyButton, GooeyScroll, NumberField, Input, Segmented, Kbd, PanelSection, TitleBar } from '../ds/components';
import { addAnnotation, createDocument, removeAnnotation, reorderAnnotation, updateAnnotation, rotate, flip, resize } from './model/ops';
import { readDroppedImages } from './imageDrop';
import {imageLayers,placeImage,snapImage,imageDimensions,resizeImage} from './imageLayers';
import type {Matrix} from './model/types';
import { annotationNodeMatrix, annotationFromNode } from './annotationTransform';
import {createWorkspace,workspaceBounds,workspaceDocumentForSave,reorderWorkspaceImage,setWorkspaceCrop,worldCropGesture,addWorkspaceImages} from './workspace';
import {exportWorkspaceRaster} from './workspaceExport';
import { Palette } from './Palette';
import {RecognitionPanel,type RecognitionSnapshot} from './RecognitionPanel';
import {BackgroundPanel,DEFAULT_BACKGROUND} from './BackgroundPanel';
import {BackgroundPreview} from './BackgroundPreview';
import {readBackgroundAsset} from './backgroundAsset';
import {presentationGeometry} from './presentationShadow';
import {backgroundContentSize} from './backgroundContentSize';
import type {Background} from './model/types';
import { renderComposite } from './compositeDrawing';
import {rgbaBase64} from './exportRaster';
import { canRedo, canUndo, createHistory, push, redo, undo, type History } from './model/history';
import { receiveAssignment } from './assignment';
import { createOpeningTrace, type OpeningTrace } from './openingTrace';
import { parse, serialize, type PshotFile } from './model/pshot';
import { arrowGeometry } from './arrowGeometry';
import { arrowHandlePoints, moveArrowHandle, type ArrowHandle } from './arrowEditing';
import { drawText } from './textDrawing';
import { smoothStroke, estimateTextHeight } from './strokeGeometry';

import { TEXT_STYLES, IDENTITY, RECT_RADIUS_MAX, type Point, type PencilAnnotation, type HighlighterAnnotation, type CounterAnnotation, type TextAnnotation, type TextStyle, type ArrowStyle, type ArrowAnnotation, type LineAnnotation, type Annotation, type BoxAnnotation, type EditorDocument, type HexColor } from './model/types';
import { AVAILABLE, TOOLS, annotationIcon, annotationName, toolByKey, type ToolId } from './tools';
import { decompose, fitZoom, nextZoom, rectFrom } from './view';
import {FontPicker} from './FontPicker';
import {LocalFonts,FONT_CHOICES,missingLocalFonts} from './localFonts';
import {ConfirmClose,type CloseChoice} from './ConfirmClose';
import './editor.css';
import { QA_REPORTS } from '../qa';

interface Info { id: number; w: number; h: number; bytes: number; at: number; presentationShadow?: boolean }
type Gesture = BoxAnnotation | LineAnnotation | ArrowAnnotation | TextAnnotation | CounterAnnotation | PencilAnnotation | HighlighterAnnotation | Extract<Annotation, { type: 'spotlight' | 'blur' | 'pixelate' }>;

type Action =
  | { type: 'commit'; doc: EditorDocument }
  | { type: 'undo' } | { type: 'redo' };
function reducer(h: History<EditorDocument> | null, a: Action | { type: 'init'; doc: EditorDocument }): History<EditorDocument> | null {
  if (a.type === 'init') return createHistory(a.doc);
  if (!h) return h;
  switch (a.type) {
    case 'commit': return push(h, a.doc);
    case 'undo': return undo(h);
    case 'redo': return redo(h);
  }
}

/** Couleur d'une variable du design system (Konva dessine sur un canevas : il lui faut la valeur). */
function cssVar(el: Element | null, name: string): string {
  return el ? getComputedStyle(el).getPropertyValue(name).trim() : '';
}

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
  return id !== null ? <Editor id={typeof id==='number'?id:'id' in id?id.id:0} project={typeof id==='object'&&'json' in id?id:undefined} openingTrace={openingTrace.current} /> : error ? <p role="alert">{error}</p> : null;
}

export function Editor({ id, project, openingTrace }: { id: number; project?: ProjectAssignment; openingTrace?:OpeningTrace }) {
  openingTrace?.mark('editor_render');
  const [info, setInfo] = useState<Info | null>(null);
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const [hist, dispatch] = useReducer(reducer, null);
  const [tool, setTool] = useState<ToolId>('rect');
  const [selected, setSelected] = useState<string | null>(null);
  const selectedImage=selected?.startsWith('image:')?Number(selected.slice(6)):null;
  const imageGesture=useRef<{base:EditorDocument;index:number;node:Konva.Node}|null>(null);
  const [liveImage,setLiveImage]=useState<{base:EditorDocument;doc:EditorDocument}|null>(null);
  const [chosenColor, setChosenColor] = useState<HexColor | null>(null);
  const [thickness, setThickness] = useState(4);
  // Réglages > Éditeur (S1) : outil et épaisseur au lancement, sans écraser un choix déjà fait.
  useEffect(() => {
    let live = true;
    readEditorDefaults().then(s => {
      if (!live) return;
      setTool(t => t === 'rect' ? s.editorDefaultTool : t);
      setThickness(v => v === 4 ? s.editorThickness : v);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const [rectRadius, setRectRadius] = useState(0);
  const [highlighterThickness, setHighlighterThickness] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [pan, setPan] = useState({x:0,y:0});
  const [cameraFrame,setCameraFrame]=useState<import('./model/types').Rect|null>(null);
  const [counterRadius, setCounterRadius] = useState(24);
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

  const [arrowStyle, setArrowStyle] = useState<ArrowStyle>('standard');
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
  const assetEpoch=useRef(0);
  useLayoutEffect(()=>{assetEpoch.current++;},[doc]);
  const closeBackground=()=>{setMarginPreview(null);setBackgroundOpen(false);assetEpoch.current++;root.current?.querySelector<HTMLButtonElement>('[aria-label="Arrière-plan"]')?.focus();};
  const resolveAsset=useCallback((ref:string)=>sourceCanvases.current.get(ref),[]);
  // Immutable document identity + private source-map snapshot, never Stage/preview
  // or original encoded project bytes. Adapters own final crop/privacy rendering.
  const recognitionSnapshot=useMemo<RecognitionSnapshot|null>(()=>doc&&img?{
    doc,source:img,sources:new Map(sourceCanvases.current),
    colors:{light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')},
  }:null,[doc,img]);
  const closeRecognition=()=>{setRecognition(false);root.current?.querySelector<HTMLButtonElement>('[aria-label="Copier le texte (OCR / QR)"]')?.focus();};
  useEffect(()=>{setRecognition(false);},[id,project]);
  useEffect(()=>{setBackgroundOpen(false);setEditingContent(false);assetEpoch.current++;},[id,project]);
  const original=useRef<PshotFile['image'] | null>(null);
  const savedDoc=useRef<EditorDocument | null>(null);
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
  const previewDoc = marginDoc && livePrivacy ? { ...marginDoc, annotations: marginDoc.annotations.map(a=>a.id===livePrivacy.id?livePrivacy:a) } : marginDoc;
  // Source et annotations antérieures au dernier effet raster plein canevas : même ordre de peinture.
  // Spotlight also uses the compositor: a finite dim rectangle in local space
  // cannot cover the document after arbitrary annotation/image resizes.
  // Counters need the actual composed pixels below their translucent badge.
  const rasterAnnotations = [...(previewDoc?.annotations ?? []), ...(draft?.type==='counter'?[draft]:[])];
  const lastPrivacy = rasterAnnotations.reduce((last,a,i)=>a.type==='blur'||a.type==='pixelate'||a.type==='spotlight'||a.type==='counter'?i:last,-1);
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
        }catch(e){if(!disposed){setImageError(String(e));void invoke('project_reject');void invoke('editor_ready');}}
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
    Promise.all([infoPromise, decoded, fontsReady]).then(([i]) => {
      if (!i || disposed) return;
      marks.current.info = performance.now();
      setInfo(i);
      // Même source Canvas pour l'affichage et les effets : évite le changement
      // de rééchantillonnage GPU de l'élément Image après sa première lecture raster.
      marks.current.source_canvas_begin=performance.now();
      trace?.mark('source_canvas_begin');
      const source=document.createElement('canvas');source.width=i.w;source.height=i.h;
      source.getContext('2d')!.drawImage(im,0,0);marks.current.source_canvas_done=performance.now();setImg(source);
      trace?.mark('source_canvas_done');

      dispatch({ type: 'init', doc: { ...createDocument({ w: i.w, h: i.h, ref: `capture:${i.id}` }), ...(typeof i.presentationShadow==='boolean'?{presentationShadow:i.presentationShadow}:{}) } });
    }).catch(e=>{if(!disposed)setImageError(String(e));});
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

  // Poignées de transformation sur la sélection.
  useEffect(() => {
    const n = selected && !['arrow','line'].includes(doc?.annotations.find(a=>a.id===selected)?.type ?? '') ? nodes.current.get(selected) : undefined;
    tr.current?.nodes(n ? [n] : []);
    textFrameBacking.current?.nodes(n ? [n] : []);
    tr.current?.getLayer()?.batchDraw();
  }, [selected, doc]);

  const commit = useCallback((d: EditorDocument) => dispatch({ type: 'commit', doc: d }), []);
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
      if(background?.fill.type==='image'&&d.image.w*d.image.h+(d.sources??[]).reduce((n,s)=>n+s.w*s.h,0)+background.fill.w*background.fill.h>134217728)throw new Error('Sources limitées à 128 Mpx');
      const {background:old,...rest}=d;
      const next=background?{...rest,background,...(shadow!==undefined?{presentationShadow}: {})}:rest;
      if(JSON.stringify(old)===JSON.stringify(background)&&(d.presentationShadow??false)===(presentationShadow??false))return;
      assetEpoch.current++;setImageError('');commit(next);setEditingContent(false);
    }catch{setImageError('Fond refusé : dimensions de sortie (16384 px / 64 Mpx) ou sources (128 Mpx) dépassées.');}
  };
  const changePresentationShadow=(enabled:boolean)=>{
    const d=latestDoc.current;if(!d||(d.presentationShadow??false)===enabled)return;
    try{
      const {w,h}=backgroundContentSize(d);
      presentationGeometry(w,h,d.background,enabled);
      assetEpoch.current++;setImageError('');commit({...d,presentationShadow:enabled});setEditingContent(false);
    }catch{setImageError('Ombre refusée : dimensions de sortie (16384 px / 64 Mpx) dépassées.');}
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
    }catch{if(mounted.current&&latestDoc.current===held&&ticket===assetEpoch.current)setImageError('Import PNG impossible : fichier statique local, 16 Mo / 16 Mpx ; assets retenus pour Annuler limités à 128 Mpx, 64 Mo encodés et 256 entrées. Aucun fond de remplacement.');}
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
      savedDoc.current=d;setProjectPath(path);setProjectStatus(`Projet enregistré : ${path}`);return true;
    }catch(e){setImageError(String(e));setProjectStatus('Échec de l’enregistrement');return false;}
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
      const raster=exportWorkspaceRaster(createWorkspace(current),source,colors,ref=>sources.get(ref));
      const result=await invoke<{status:string;path?:string}>('editor_export',{action,w:raster.w,h:raster.h,rgba:rgbaBase64(raster.rgba)});
      if(!mounted.current)return;
      setProjectStatus(result.status==='saved'?`PNG enregistré : ${result.path}`:result.status==='copied'?'Image copiée':result.status==='dropped'?'Image déposée':'Sortie annulée');
    }catch(e){if(mounted.current){setImageError(String(e));setProjectStatus('Échec de la sortie');}}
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
      setProjectStatus('Police de session — non incluse au projet ; réimporter le même fichier à la réouverture.');
    }catch(e){if(mounted.current)setImageError(String(e));}
    finally{importing.current=false;if(mounted.current)setFontBusy(false);}
  };
  const openProject=async()=>{try{setImageError('');const opened=await invoke<boolean>('project_open');if(!opened)setProjectStatus('Ouverture annulée');}catch(e){setImageError(String(e));}};
  const closing=useRef(false),allowClose=useRef(false);
  const requestClose=async()=>{
    if(closing.current)return;closing.current=true;
    try{
      if(importing.current||saving.current||exporting.current){setImageError('Attendez la fin de l’opération en cours');return;}
      if(latestDoc.current&&latestDoc.current!==savedDoc.current){
        const choice=await new Promise<CloseChoice>(resolve=>{closeAnswer.current=resolve;setClosePrompt(true);});
        if(choice!=='save'&&choice!=='discard')return;
        if(choice==='save'&&(!await saveProject()||latestDoc.current!==savedDoc.current))return;
      }
      allowClose.current=true;await win.close();
    }catch(e){allowClose.current=false;setImageError(String(e));}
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
    }catch(error){if(mounted.current)setImageError(error instanceof Error?error.message:'Import impossible');}
    finally{importing.current=false;if(mounted.current)setImportBusy(false);}
  };
  const color = (chosenColor ?? cssVar(root.current, '--ps-red')) as HexColor;
  const selColor = cssVar(root.current, '--sel');
  const textFrameColor = cssVar(root.current, '--ps-accent');

  // Clavier : outils (lettres du design), annuler/rétablir, suppression, Échap.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if(closeAnswer.current)return;
      if(recognition){if(e.key==='Escape'){e.preventDefault();closeRecognition();}return;}
      if(backgroundOpen&&e.key==='Escape'){e.preventDefault();closeBackground();return;}
      if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();void saveProject(e.altKey);return;}
      if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();void openProject();return;}
      if (['INPUT','TEXTAREA','SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'z' && !e.shiftKey) { e.preventDefault(); dispatch({ type: 'undo' }); return; }
      if (e.ctrlKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); dispatch({ type: 'redo' }); return; }
      if (e.ctrlKey && (k === '+' || k === '=')) { e.preventDefault(); setZoom(nextZoom(z, 1)); return; }
      if (e.ctrlKey && k === '-') { e.preventDefault(); setZoom(nextZoom(z, -1)); return; }
      if (e.ctrlKey && k === '0') { e.preventDefault(); resetView(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && doc?.annotations.some(a=>a.id===selected)) {
        e.preventDefault(); commit(removeAnnotation(doc, selected)); setSelected(null); return;
      }
      if (e.key === 'Escape') { cancelImageGesture();setCropPreview(null);start.current=null;setDraft(null);arrowDrag.current=null;setLivePrivacy(null);setSelected(null); return; }
      if (!e.ctrlKey && !e.altKey) {
        const t = toolByKey(e.key);
        if (t && AVAILABLE.has(t.id)) { setTool(t.id); setSelected(null);setBackgroundOpen(false);assetEpoch.current++;setEditingContent(true); }
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [doc, selected, z, commit, recognition,backgroundOpen]);

  // Pointeur -> coordonnées du document (pixels de l'image).
  const toDoc = (stage: Konva.Stage) => {
    const p = stage.getPointerPosition()!;
    return { x: (p.x - origin.x) / z, y: (p.y - origin.y) / z };
  };
  const onDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const target = e.target;
    if (target.getAttr('name')?.startsWith('crop-')) return;
    const stage = target.getStage()!;
    const hitId = target.getAttr('annId') as string | undefined;
    if (tool !== 'crop' && hitId) { setSelected(hitId); return; }
    if (tool !== 'crop' && target.getParent()?.className === 'Transformer') return;
    setSelected(null);
    if (!doc || !AVAILABLE.has(tool)) return;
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
  const box = (stage: Konva.Stage): Gesture => {
    const p = toDoc(stage);
    if (tool === 'pencil' || tool === 'highlighter') {
      const base = { id: 'draft', transform: IDENTITY, color, points: [...strokePoints.current, p] };
      return tool === 'pencil' ? { ...base, type: 'pencil', thickness, opacity: 1, smoothing: 0.5 }
        : { ...base, type: 'highlighter', thickness: highlighterThickness ?? strokeWidth.current, opacity: 0.35, autoSize: highlighterThickness === null };
    }
    if (tool === 'counter') return { id: 'draft', type: 'counter', transform: IDENTITY, color, thickness: 4, opacity: 1,
      ...start.current!, radius: counterRadius, number: (doc?.annotations.filter((a) => a.type === 'counter').length ?? 0) + 1 };
    if (tool === 'arrow') {
      const s = start.current!;
      return { id: 'draft', type: 'arrow', transform: IDENTITY, color, thickness, opacity: 1,
        start: { ...s }, end: p, style: arrowStyle,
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
      ...r, text: 'Texte', style: textStyle, fontSize: 48, fontFamily: textFontFamily, align: 'left' };
    return { id: 'draft', type: tool === 'rectFill' ? 'rectFill' : tool === 'ellipse' ? 'ellipse' : 'rect', transform: IDENTITY, color, thickness: tool === 'rectFill' ? 4 : thickness, opacity: 1, ...r, ...((tool === 'rect' || tool === 'rectFill') && rectRadius > 0 ? { radius: rectRadius } : {}) };
  };
  const onMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (start.current) {
      if (tool === 'crop' && doc) {
        const rect = worldCropGesture(start.current, toDoc(e.target.getStage()!), cropRatio);
        if(rect)setCropPreview({base:doc,rect});
        return;
      }
      if (tool === 'pencil' || tool === 'highlighter') strokePoints.current.push(toDoc(e.target.getStage()!));
      setDraft(box(e.target.getStage()!));
    }
  };
  // Fin du tracé : position lue au relâchement (pas celle du dernier mouvement rendu).
  const onUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (start.current && doc) {
      if (tool === 'crop') {
        const rect = worldCropGesture(start.current, toDoc(e.target.getStage()!), cropRatio);
        if (rect) setCropPreview({base:doc,rect});
        start.current = null; setDraft(null); return;
      }
      const d = box(e.target.getStage()!);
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
    commit(updateAnnotation(doc, a.id, annotationFromNode(a,n.getTransform().getMatrix() as unknown as import('./model/types').Matrix)));
  };
  const onTransformEnd = (a: Annotation, n: Konva.Node) => {
    if (!doc || !('w' in a)) return;
    clearPrivacyGesture();
    const next = annotationFromNode(a,n.getTransform().getMatrix() as unknown as import('./model/types').Matrix);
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

  const sel = doc?.annotations.find((a) => a.id === selected) ?? null;
  const resizeTarget=doc?(selectedImage!==null?imageDimensions(doc,selectedImage):{w:doc.w,h:doc.h}):{w:1,h:1};
  const resizeWidth=Number(resizeW||Math.max(1,Math.round(resizeTarget.w)));
  const resizeHeight=Number(resizeH||Math.max(1,Math.round(resizeTarget.h)));
  const editSize=(axis:'w'|'h',n:number)=>{
    if(axis==='w'){setResizeW(String(n));if(keepImageRatio)setResizeH(String(Math.max(1,Math.round(n*resizeTarget.h/resizeTarget.w))));}
    else {setResizeH(String(n));if(keepImageRatio)setResizeW(String(Math.max(1,Math.round(n*resizeTarget.w/resizeTarget.h))));}
  };
  const cur = TOOLS.find((t) => t.id === (sel?.type ?? tool))!;
  const styledType = sel?.type ?? tool;
  const hasThickness = ['rect', 'ellipse', 'line', 'arrow', 'pencil', 'highlighter'].includes(styledType);
  const currentThickness = sel?.thickness ?? (styledType === 'highlighter' ? highlighterThickness ?? 20 : thickness);
  const thicknessMax = Math.max(32, currentThickness);
  const win = getCurrentWindow();
  const title = projectPath ? projectPath.split(/[\\/]/).at(-1)! : info ? `PromptShot ${new Date(info.at).toLocaleString('fr-FR')}` : 'PromptShot';

  const renderAnn = (a: Annotation, isDraft = false) => {
    if (isDraft && tool === 'crop' && 'w' in a) return <KRect key="crop-draft" x={a.x} y={a.y} width={a.w} height={a.h}
      stroke={selColor} strokeWidth={1/z} dash={[6/z,4/z]} listening={false} />;
    if (a.type === 'pencil' || a.type === 'highlighter') return <KLine key={a.id} {...decompose(a.transform)}
      points={(a.type === 'pencil' ? smoothStroke(a.points, a.smoothing) : a.points).flatMap((p) => [p.x,p.y])}
      ref={(n) => { if (n && !isDraft) nodes.current.set(a.id,n); }} annId={isDraft ? undefined : a.id}
      stroke={a.color} strokeWidth={a.thickness} opacity={a.opacity} lineCap="round" lineJoin="round"
      hitStrokeWidth={Math.max(a.thickness,12/z)} draggable={!isDraft} listening={!isDraft}
      onDragStart={onDragStart} onDragEnd={(e) => { dragging.current=false; onDragEnd(a,e.target); }} />;
    if (a.type === 'counter') return <Group key={a.id} {...decompose(annotationNodeMatrix(a))}
      ref={(n) => { if (n && !isDraft) nodes.current.set(a.id, n); }} draggable={!isDraft} listening={!isDraft}
      onDragStart={onDragStart} onDragEnd={(e) => { dragging.current = false; onDragEnd(a,e.target); }}>
      <KCircle annId={isDraft ? undefined : a.id} radius={a.radius} fill={a.color} opacity={a.opacity} />
      <KText annId={isDraft ? undefined : a.id} x={-a.radius} y={-a.radius} width={a.radius*2} height={a.radius*2}
        text={String(a.number)} align="center" verticalAlign="middle" fontSize={a.radius} fontFamily="Geist Variable" fill={cssVar(root.current,'--ps-white')} />
    </Group>;
    if (a.type === 'text') return <KShape key={a.id} {...decompose(annotationNodeMatrix(a))}
      width={a.w} height={a.h} ref={(n) => { if (n && !isDraft) nodes.current.set(a.id, n); }}
      annId={isDraft ? undefined : a.id} draggable={!isDraft} listening={!isDraft}
      fill={a.color} onDragStart={onDragStart}
      onDragEnd={(e) => { dragging.current = false; onDragEnd(a,e.target); }}
      onTransformEnd={(e) => { onTransformEnd(a,e.target); }}
      hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.rect(0, 0, a.w, a.h); ctx.fillStrokeShape(shape); }}
      sceneFunc={(ctx) => drawText(ctx._context, { ...a, x: 0, y: 0 }, {
        light: cssVar(root.current, '--ps-white'), dark: cssVar(root.current, '--ps-black'),
      })} />;
    if (a.type === 'line' || a.type === 'arrow') return <KShape key={a.id} {...decompose(a.transform)}
      ref={(n) => { if (n && !isDraft) nodes.current.set(a.id, n); }}
      annId={isDraft ? undefined : a.id} fill={a.color} stroke={a.color} lineCap="round" lineJoin="round" strokeWidth={a.type === 'arrow' ? arrowGeometry(a).strokeWidth : a.thickness} opacity={a.opacity}
      hitStrokeWidth={Math.max(a.thickness, 12 / z)} draggable={!isDraft} listening={!isDraft}
      onDragStart={onDragStart} onDragEnd={(e) => { dragging.current = false; onDragEnd(a, e.target); }}
      sceneFunc={(ctx, shape) => {
        if (a.type === 'line') {
          ctx.beginPath(); ctx.moveTo(a.start.x, a.start.y); arrowGeometry(a).points.slice(1).forEach(p=>ctx.lineTo(p.x,p.y)); ctx.strokeShape(shape);
        } else {
          const g = arrowGeometry(a);
          if (g.shaftPoints.length > 1) {
            ctx.beginPath(); ctx.moveTo(g.shaftPoints[0].x, g.shaftPoints[0].y);
            g.shaftPoints.slice(1).forEach((p) => ctx.lineTo(p.x, p.y)); ctx.strokeShape(shape);
          }
          for (const h of g.heads) {
            ctx.beginPath(); ctx.moveTo(h.points[0].x, h.points[0].y);
            ctx.lineTo(h.points[1].x, h.points[1].y); ctx.lineTo(h.points[2].x, h.points[2].y);
            ctx.closePath(); ctx.fillShape(shape);
          }
        }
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
    const t = decompose(annotationNodeMatrix(a));
    return (
      <KRect key={a.id} {...t} ref={(n) => { if (n && !isDraft) nodes.current.set(a.id, n); }}
        sceneFunc={a.type === 'ellipse' ? (ctx, shape) => {
          ctx.beginPath();
          ctx.ellipse(a.w / 2, a.h / 2, a.w / 2, a.h / 2, 0, 0, Math.PI * 2);
          ctx.fillStrokeShape(shape);
        } : undefined}
        annId={isDraft ? undefined : a.id} width={a.w} height={a.h}
        cornerRadius={a.type === 'rect' || a.type === 'rectFill' ? Math.min(a.radius ?? 0, a.w / 2, a.h / 2) : 0}
        stroke={a.color} strokeWidth={a.thickness} opacity={a.opacity}
        hitStrokeWidth={Math.max(a.thickness, 12 / z)} strokeEnabled={a.type !== 'rectFill'} fillEnabled={a.type === 'rectFill'} fill={a.color}
        draggable={!isDraft} listening={!isDraft}
        onDragStart={onDragStart}
        onDragEnd={(e) => { dragging.current = false; onDragEnd(a,e.target); }}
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
  return (
    <div className="ed-root" ref={root}>
      {closePrompt&&<ConfirmClose onChoice={answerClose}/>}
      {preview&&!preview.canvas&&<div role="alert" className="t-cap">Aperçu confidentiel indisponible : contenu trop grand ou source absente. Aucun original de remplacement.</div>}
      {doc?.annotations.some(a=>a.type==='text'&&a.fontFamily.startsWith('PSLocal_'))&&<div role="status" className="t-cap">Police locale non incluse au projet · réimport requis à la réouverture{missingLocalFonts(doc.annotations,new Set(localFonts.current?.choices.map(f=>f.family))).length>0?' · manquante, export bloqué':''}</div>}
      <TitleBar title={title} icon="image"
        actions={<><IconButton icon="folder" label="Ouvrir un projet (Ctrl+O)" onClick={()=>void openProject()} /><IconButton icon="save" label="Enregistrer le projet (Ctrl+S)" disabled={!doc} onClick={()=>void saveProject()} /><IconButton icon="file" label="Enregistrer le projet sous (Ctrl+Alt+S)" disabled={!doc} onClick={()=>void saveProject(true)} /><Button size="sm" variant="ghost" icon="grip" disabled={!doc||importBusy} onMouseDown={e=>{if(e.button===0&&e.buttons===1){e.preventDefault();void output('drag');}}} title="Maintenez le bouton gauche pendant la préparation, puis glissez vers une application">Glisser</Button><Button size="sm" icon="share" onClick={()=>void output('save')}>Exporter</Button><GooeyButton label="Copier" icon="copy" onClick={()=>void output('copy')} secondaryIcon="save" secondaryLabel="Enregistrer en PNG" onSecondary={()=>void output('save')} /></>}
        meta={<span className="ed-project-meta t-sm t-3" title={projectStatus}>{doc ? doc !== savedDoc.current ? 'modifié' : 'Enregistré' : ''}</span>}
        onMinimize={() => win.minimize()} onMaximize={() => win.toggleMaximize()} onClose={() => void requestClose()} />
      <div className="ed-body">
        <main className="ed-main" ref={main} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';}}
          onDrop={e=>{e.preventDefault();void dropImages(Array.from(e.dataTransfer.files));}}>
          <GooeyScroll className="ed-toolbar" orientation="horizontal" ariaLabel="Défilement des outils">
            <div onFocusCapture={e=>{if(e.target!==e.currentTarget)e.target.scrollIntoView?.({block:'nearest',inline:'nearest'});}}>
            <FloatingBar ariaLabel="Outils d’annotation">
              {TOOLS.map((t) => (
                <span key={t.id} style={{ display: 'contents' }}>
                  {t.sep && <Divider />}
                  <IconButton icon={t.icon} label={`${t.label} (${t.key})`} size="sm" active={tool === t.id}
                    disabled={!AVAILABLE.has(t.id)} onClick={() => { setTool(t.id); setSelected(null);setRecognition(false);setBackgroundOpen(false);assetEpoch.current++;setEditingContent(true); }} />
                </span>
              ))}
              <IconButton icon="background" label="Arrière-plan" size="sm" active={backgroundOpen} disabled={!doc||importBusy} onClick={()=>{if(backgroundOpen)closeBackground();else{setRecognition(false);setSelected(null);setEditingContent(false);setBackgroundOpen(true);}}} />
              <IconButton icon="ocr" label="Copier le texte (OCR / QR)" size="sm" active={recognition} disabled={!recognitionSnapshot||importBusy} onClick={()=>{if(recognition)closeRecognition();else{setBackgroundOpen(false);assetEpoch.current++;setRecognition(true);}}} />
              <Divider />
              <IconButton icon="undo" label="Annuler (Ctrl+Z)" size="sm" disabled={!hist || !canUndo(hist)} onClick={() => dispatch({ type: 'undo' })} />
              <IconButton icon="redo" label="Rétablir (Ctrl+Y)" size="sm" disabled={!hist || !canRedo(hist)} onClick={() => dispatch({ type: 'redo' })} />
            </FloatingBar>
            </div>
          </GooeyScroll>
          {doc&&img&&(backgroundOpen||(!!doc.background||!!doc.presentationShadow)&&!editingContent)?<BackgroundPreview doc={previewDoc!} interactive={marginPreview?.base===doc} source={img} resolve={resolveAsset} colors={{light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')}} zoom={zoom} view={view}/>:view.w > 0 && doc && img && (
            <Stage className="ed-stage" width={view.w} height={view.h} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp}>
              {/* Image sur son propre calque : elle n'est pas redessinée pendant un déplacement. */}
              <Layer>
                <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z}>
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
                    return <KCircle key={`${sel.type}-handle-${handle}`} name={`${sel.type}-handle-${handle}`} annId={sel.id}
                      x={point.x} y={point.y} radius={5/z} hitStrokeWidth={8/z}
                      fill={cssVar(root.current,'--ps-white')} stroke={selColor} strokeWidth={1.5/z} draggable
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
                      return <KCircle key={corner} name={`crop-handle-${corner}`} x={c.x+(right?c.w:0)} y={c.y+(bottom?c.h:0)} radius={5/z} hitStrokeWidth={8/z}
                        fill={cssVar(root.current,'--ps-white')} stroke={selColor} strokeWidth={1/z} draggable
                        onMouseDown={e=>{e.cancelBubble=true;}}
                        onDragMove={e=>{e.cancelBubble=true;const rect=worldCropGesture({x:c.x+(right?0:c.w),y:c.y+(bottom?0:c.h)},e.target.position(),cropRatio);if(rect)setCropPreview({base:doc,rect});}} />;
                    })}
                  </>}
                </Group>
                {sel?.type==='text' && <Transformer name="text-selection-backing" ref={textFrameBacking} listening={false} resizeEnabled={false} rotateEnabled={false} ignoreStroke
                  borderStroke={cssVar(root.current,'--ps-black')} borderStrokeWidth={3.5} keepRatio={false}/>}
                <Transformer name="selection-transformer" ref={tr} resizeEnabled={selectedImage!==null || !!sel && 'w' in sel} rotateEnabled={false} ignoreStroke anchorSize={8} anchorCornerRadius={2}
                  borderStroke={sel?.type==='text'?textFrameColor:selColor} borderStrokeWidth={sel?.type==='text'?1.5:1}
                  anchorStroke={sel?.type==='text'?cssVar(root.current,'--ps-black'):selColor} anchorStrokeWidth={sel?.type==='text'?1.5:1}
                  anchorFill={sel?.type==='text'?cssVar(root.current,'--ps-white'):'white'} keepRatio={false} />
              </Layer>
            </Stage>
          )}
        </main>
        {recognition&&recognitionSnapshot?<RecognitionPanel snapshot={recognitionSnapshot} onClose={closeRecognition}/>:backgroundOpen&&doc?<BackgroundPanel revision={doc} value={doc.background} onChange={changeBackground} onMarginPreview={(background,shadow)=>{
          if(!background){setMarginPreview(null);return;}
          const d=latestDoc.current;if(!d)return;
          try{const {w,h}=backgroundContentSize(d);const presentationShadow=shadow??d.presentationShadow;presentationGeometry(w,h,background,presentationShadow);setMarginPreview({base:d,background,presentationShadow});setImageError('');}
          catch{setImageError('Fond refusé : dimensions de sortie (16384 px / 64 Mpx) dépassées.');}
        }} presentationShadow={doc.presentationShadow??false} onPresentationShadowChange={changePresentationShadow} onClose={()=>{setMarginPreview(null);closeBackground();}} onImport={importBackground} busy={importBusy}/>:<aside className="ps-panel ed-panel"><GooeyScroll ariaLabel="Propriétés de l’éditeur" className="ed-panel-scroll">
          <PanelSection>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--ps-s-2)' }}>
              <Icon name={cur.icon} /><span className="t-h3">{cur.label}</span><span style={{ marginLeft: 'auto' }}><Kbd keys={cur.key} /></span>
            </div>
            <p className="t-sm t-3">{selectedImage!==null&&doc?`Sélection : ${imageLayers(doc)[selectedImage].name??`Image ${selectedImage+1}`}`:sel ? `Sélection : ${annotationName(sel)}${'w' in sel ? ` · ${sel.w} × ${sel.h}` : ''}` : 'Aucune sélection'}</p>
          </PanelSection>
          {styledType !== 'text' && <PanelSection title="Style">
            {styledType === 'counter' && <NumberField label="Taille du compteur" min={2} max={1000} step={2} unit="px"
              value={(sel?.type==='counter'?sel.radius:counterRadius)*2} onChange={diameter=>{
                if(!Number.isFinite(diameter)||diameter<2||diameter>1000)return;
                setCounterRadius(diameter/2);
                if(doc&&sel?.type==='counter'&&sel.radius!==diameter/2)commit(updateAnnotation(doc,sel.id,{...sel,radius:diameter/2}));
              }} />}
            {hasThickness && <NumberField label="Épaisseur" min={1} max={thicknessMax} step={1}
              value={currentThickness} unit="px"
              onChange={value => {
                // The .pshot schema requires positive widths; Canvas ignores lineWidth=0.
                if (!Number.isInteger(value) || value < 1 || value > thicknessMax) return;
                if (styledType === 'highlighter') setHighlighterThickness(value); else setThickness(value);
                if (doc && sel && (sel.thickness !== value || (sel.type === 'highlighter' && sel.autoSize)))
                  commit(updateAnnotation(doc, sel.id, sel.type === 'highlighter' ? { ...sel, thickness: value, autoSize: false } : { ...sel, thickness: value }));
              }} />}
            {(styledType === 'rect' || styledType === 'rectFill') && <NumberField label="Rayon" min={0} max={RECT_RADIUS_MAX} step={1}
              value={sel?.type === 'rect' || sel?.type === 'rectFill' ? sel.radius ?? 0 : rectRadius} unit="px"
              onChange={value => {
                if (!Number.isInteger(value) || value < 0 || value > RECT_RADIUS_MAX) return;
                setRectRadius(value);
                if (doc && (sel?.type === 'rect' || sel?.type === 'rectFill') && (sel.radius ?? 0) !== value)
                  commit(updateAnnotation(doc, sel.id, { ...sel, radius: value }));
              }} />}
            {styledType === 'highlighter' && <Button size="sm" variant="ghost" aria-label="Taille automatique"
              onClick={() => {
                setHighlighterThickness(null);
                if (doc && sel?.type === 'highlighter' && !sel.autoSize) commit(updateAnnotation(doc, sel.id, { ...sel, autoSize: true }));
              }}>Taille automatique</Button>}
          </PanelSection>}
          {styledType === 'arrow' && <PanelSection title="Style de flèche">
            <Segmented<'standard'|'double'> className="ed-arrow-style" ariaLabel="Style de flèche" value={(sel?.type === 'arrow' ? sel.style : arrowStyle)==='double'?'double':'standard'}
              options={[{ value: 'standard', label: 'Simple' }, { value: 'double', label: 'Double' }]}
              onChange={(style) => {
                setArrowStyle(style);
                if (doc && sel?.type === 'arrow') commit(updateAnnotation(doc, sel.id, { ...sel, style, curved:sel.style==='curved'||sel.curved===true, thickness:sel.thickness*(sel.style==='thin'?0.5:1) }));
              }} />
            {sel?.type === 'arrow' && <>
              <NumberField label="Courbure X" min={-1000000} max={1000000} value={sel.control.x} onChange={(x) => {
                if (doc) commit(updateAnnotation(doc, sel.id, { ...sel, curved:true, control: { ...sel.control, x } }));
              }} />
              <NumberField label="Courbure Y" min={-1000000} max={1000000} value={sel.control.y} onChange={(y) => {
                if (doc) commit(updateAnnotation(doc, sel.id, { ...sel, curved:true, control: { ...sel.control, y } }));
              }} />
            </>}
          </PanelSection>}
          {styledType === 'crop' && <PanelSection title="Recadrage">
            <Segmented<string> ariaLabel="Ratio de recadrage" value={cropRatio===null?'free':String(cropRatio)}
              options={[{value:'free',label:'Libre'},{value:'1',label:'1:1'},{value:String(16/9),label:'16:9'},{value:String(4/3),label:'4:3'}]}
              onChange={(v)=>setCropRatio(v==='free'?null:Number(v))} />
            <NumberField label="Ratio largeur / hauteur" min={0.01} max={16384} step={0.01} decimals={2} value={cropRatio??1}
              onChange={setCropRatio} />
            {pendingCrop && <div className="ed-crop-actions"><Button aria-label="Valider le recadrage" onClick={()=>{if(doc){commit(workspaceDocumentForSave(setWorkspaceCrop(createWorkspace(doc),pendingCrop)));setCropPreview(null);setCameraFrame(pendingCrop);setZoom(null);setPan({x:0,y:0});}}}>Valider</Button><Button variant="ghost" aria-label="Annuler le recadrage" onClick={()=>{setCropPreview(null);start.current=null;setDraft(null);}}>Annuler</Button></div>}
          </PanelSection>}
          {styledType === 'text' && <PanelSection title="Style">
            <FontPicker busy={fontBusy} onImport={importFont} choices={fontChoices}
              value={(sel?.type === 'text' ? sel.style : textStyle) === 'mono' ? 'Geist Mono Variable' : sel?.type === 'text' ? sel.fontFamily : textFontFamily}

              onChange={fontFamily=>{
                if(!fontChoices.some(f=>f.family===fontFamily))return;
                setTextFontFamily(fontFamily);
                // Only an explicit font edit exits legacy mono; opening is inert.
                if(textStyle==='mono')setTextStyle('plain');
                if(doc && sel?.type==='text')commit(updateAnnotation(doc,sel.id,{...sel,fontFamily,
                  style:sel.style==='mono'?'plain':sel.style}));
              }} />
            {(sel?.type==='text'?sel.fontFamily:textFontFamily).startsWith('PSLocal_')&&<span role="status" className="t-cap">Police non incluse au projet · réimport requis à la réouverture</span>}
            {doc&&missingLocalFonts(doc.annotations,new Set(localFonts.current?.choices.map(f=>f.family))).length>0&&<span role="alert" className="t-cap">Police locale manquante · export bloqué</span>}
            <Segmented<TextStyle> ariaLabel="Style de texte" value={sel?.type === 'text' ? sel.style : textStyle}
              options={TEXT_STYLES.filter(style=>style!=='mono').map((style, i) => ({ value: style, label: String(i + 1), ariaLabel: ['Sans effet','Fond plein','Contour','Ombre portée','Bannière','Bulle'][i] }))}
              onChange={(style) => {
                setTextStyle(style);
                if (doc && sel?.type === 'text') commit(updateAnnotation(doc, sel.id, { ...sel, style }));
              }} />
            {sel?.type === 'text' && <>
              <Input label="Contenu" value={sel.text} onChange={(e) => { if (doc) commit(updateAnnotation(doc, sel.id, { ...sel, text: e.target.value })); }} />
              <NumberField label="Taille du texte" min={1} max={500} value={sel.fontSize} onChange={(fontSize) => {
                if (doc && fontSize >= 1 && fontSize <= 500) commit(updateAnnotation(doc, sel.id, { ...sel, fontSize }));
              }} />
            </>}
          </PanelSection>}
          <Palette color={sel?.color ?? color} onChange={(value) => {
            const next = value as HexColor;
            setChosenColor(next);
            if (doc && sel && sel.color !== next) commit(updateAnnotation(doc, sel.id, { ...sel, color: next }));
          }} />
          <PanelSection title="Image">
            <p className="t-sm t-3">{selectedImage!==null&&doc?`${imageLayers(doc)[selectedImage].name??`Image ${selectedImage+1}`} · dimensions dans le document`:'Document entier · images et annotations'}</p>
            <div className="ed-image-actions">
            <IconButton icon="rotate" label="Rotation 90°" disabled={!doc} onClick={()=>doc&&commit(rotate(doc))} />
            <IconButton icon="flip" label="Retournement horizontal" disabled={!doc} onClick={()=>doc&&commit(flip(doc,'horizontal'))} />
            <IconButton icon="flip" className="ed-flip-vertical" label="Retournement vertical" disabled={!doc} onClick={()=>doc&&commit(flip(doc,'vertical'))} />
            </div>
            <div className="ed-image-size">
            <Segmented ariaLabel="Ratio des dimensions" value={keepImageRatio?'locked':'free'} options={[{value:'locked',label:'Ratio conservé'},{value:'free',label:'Libre'}]} onChange={v=>{setKeepImageRatio(v==='locked');setResizeW('');setResizeH('');}} />
            <NumberField label="Largeur image" min={1} max={16384} unit="px" value={resizeWidth} onChange={n=>editSize('w',n)} />
            <NumberField label="Hauteur image" min={1} max={16384} unit="px" value={resizeHeight} onChange={n=>editSize('h',n)} />
            <Button size="sm" aria-label="Redimensionner" disabled={!doc || ![resizeWidth,resizeHeight].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384) || resizeWidth*resizeHeight>67108864}
              onClick={()=>{if(doc){try{setZoom(z);commit(selectedImage!==null?resizeImage(doc,selectedImage,resizeWidth,resizeHeight):resize(doc,resizeWidth,resizeHeight));setResizeW('');setResizeH('');setImageError('');}catch(e){setImageError(String(e));}}}}>Appliquer les dimensions</Button>
            </div>

            {importBusy&&<p role="status">Import en cours…</p>}

          </PanelSection>
          <PanelSection title={`Calques · ${(doc?.annotations.length ?? 0)+(doc?imageLayers(doc).length:0)}`} last>
            <p className="t-xs t-3">Images sous les annotations · glisser ou Alt+↑/↓ pour ordonner.</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {layers.map((a) => renaming?.id===a.id ? renameInput(a.id) : (
                <button key={a.id} type="button" draggable aria-pressed={a.id===selected} data-layer-id={a.id}
                  className={`ps-menu__item ed-layer${a.id === selected ? ' is-on' : ''}${layerDrop?.id===a.id?layerDrop.front?' ed-layer--front':' ed-layer--back':''}`}
                  onDragStart={e=>{if(!doc)return;layerDrag.current={id:a.id,base:doc};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',a.id);}}
                  onDragOver={e=>{if(layerDrag.current?.base!==doc)return;e.preventDefault();e.dataTransfer.dropEffect='move';const r=e.currentTarget.getBoundingClientRect();setLayerDrop({id:a.id,front:e.clientY<r.top+r.height/2});}}
                  onDrop={e=>{e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();dropLayer(a.id,e.clientY<r.top+r.height/2);}}
                  onDragEnd={()=>{layerDrag.current=null;setLayerDrop(null);}}
                  onKeyDown={e=>{if(e.key==='F2'){e.preventDefault();e.stopPropagation();beginRename(a.id,a.name??annotationName(a));}if(e.key==='Escape'){layerDrag.current=null;setLayerDrop(null);}if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)&&doc){e.preventDefault();e.stopPropagation();const i=doc.annotations.findIndex(x=>x.id===a.id),next=i+(e.key==='ArrowUp'?1:-1);if(next>=0&&next<doc.annotations.length)commit(reorderAnnotation(doc,a.id,next));}}}
                  onDoubleClick={()=>beginRename(a.id,a.name??annotationName(a))} onClick={() => setSelected(a.id)}>
                  <Icon name="grip" size={14}/>
                  <Icon name={annotationIcon(a)} size={14} /><span className="t-sm" style={{minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} title="Cliquer pour renommer" onClick={e=>{e.stopPropagation();setSelected(a.id);beginRename(a.id,a.name??annotationName(a));}}>{a.name??annotationName(a)}</span>
                  {a.id === selected && <span className="spec" style={{ marginLeft: 'auto' }}>sélectionné</span>}
                </button>
              ))}
              {!!doc && createWorkspace(doc).imageOrder.map(index=>{const source=imageLayers(doc)[index];return renaming?.id===`image:${index}`?renameInput(`image:${index}`):<button key={`image:${index}`} type="button" draggable
                onDragStart={e=>{layerDrag.current={id:`image:${index}`,base:doc};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',`image:${index}`);}}
                onDragOver={e=>{if(layerDrag.current?.base===doc&&layerDrag.current.id.startsWith('image:')){e.preventDefault();e.dataTransfer.dropEffect='move';}}}
                onDrop={e=>{e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();dropImage(index,e.clientY<r.top+r.height/2);}}
                onDragEnd={()=>{layerDrag.current=null;setLayerDrop(null);}}
                className={`ps-menu__item ed-layer ed-image-layer${selected===`image:${index}`?' is-on':''}`} data-image-index={index}
                aria-pressed={selected===`image:${index}`} onDoubleClick={()=>beginRename(`image:${index}`,source.name??`Image ${index+1}`)} onKeyDown={e=>{if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation();const order=createWorkspace(doc).imageOrder,next=order.indexOf(index)+(e.key==='ArrowUp'?1:-1);if(next>=0&&next<order.length)reorderImage(index,next);}if(e.key==='F2'){e.preventDefault();e.stopPropagation();beginRename(`image:${index}`,source.name??`Image ${index+1}`);}}} onClick={()=>{setTool('rect');setSelected(`image:${index}`);setEditingContent(true);}}>
                <Icon name="grip" size={14}/><Icon name="image" size={14}/><span className="t-sm" style={{minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} title="Cliquer pour renommer" onClick={e=>{e.stopPropagation();setSelected(`image:${index}`);beginRename(`image:${index}`,source.name??`Image ${index+1}`);}}>{source.name??`Image ${index+1}`}</span>
                {selected===`image:${index}`&&<span className="spec" style={{marginLeft:'auto'}}>sélectionné</span>}
              </button>;}).reverse()}
            </div>
          </PanelSection>
        </GooeyScroll></aside>}
      </div>
      <footer className="ed-status">
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <IconButton icon="minus" label="Dézoomer (Ctrl+−)" onClick={() => setZoom(nextZoom(z, -1))} />
          <button className="t-mono ps-btn ps-btn--ghost ps-btn--sm" title="Ajuster (Ctrl+0)" onClick={resetView}>{Math.round(z * 100)} %</button>
          <IconButton icon="plus" label="Zoomer (Ctrl++)" onClick={() => setZoom(nextZoom(z, 1))} />
        </div>
        <span className="t-mono t-3">{doc ? `${doc.w} × ${doc.h}` : ''}</span>
        <span className="t-mono t-3">{doc ? `${doc.annotations.length} annotations` : ''}</span>

        <span className="t-mono t-3" style={{ marginLeft: 'auto' }} role={imageError ? 'alert' : projectStatus ? 'status' : undefined}
          title={imageError || projectStatus || '.pshot v1 · annotations modifiables'}>
          {imageError || projectStatus || '.pshot v1 · annotations modifiables'}
        </span>
      </footer>
    </div>
  );
}
