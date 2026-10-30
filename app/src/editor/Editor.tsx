import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { Stage, Layer, Group, Line as KLine, Circle as KCircle, Text as KText, Image as KImage, Rect as KRect, Shape as KShape, Transformer } from 'react-konva';
import type Konva from 'konva';
import { Divider, FloatingBar, Icon, IconButton, Button, GooeyButton, Input, Segmented, Kbd, PanelSection, TitleBar, Slider } from '../ds/components';
import { addAnnotation, crop as setCrop, createDocument, removeAnnotation, updateAnnotation, rotate, flip, resize, appendImages } from './model/ops';
import { readDroppedImages } from './imageDrop';
import { annotationNodeMatrix, annotationFromNode } from './annotationTransform';
import { cropGesture } from './cropGesture';
import { Palette } from './Palette';
import { renderComposite } from './compositeDrawing';
import {exportRaster,rgbaBase64} from './exportRaster';
import { canRedo, canUndo, createHistory, push, redo, undo, type History } from './model/history';
import { receiveAssignment } from './assignment';
import { parse, serialize, type PshotFile } from './model/pshot';
import { arrowGeometry } from './arrowGeometry';
import { drawText } from './textDrawing';
import { smoothStroke, estimateTextHeight } from './strokeGeometry';

import { TEXT_STYLES, IDENTITY, RECT_RADIUS_MAX, type Point, type PencilAnnotation, type HighlighterAnnotation, type CounterAnnotation, type TextAnnotation, type TextStyle, type ArrowStyle, type ArrowAnnotation, type LineAnnotation, type Annotation, type BoxAnnotation, type EditorDocument, type HexColor } from './model/types';
import { AVAILABLE, TOOLS, annotationIcon, annotationName, toolByKey, type ToolId } from './tools';
import { decompose, fitZoom, nextZoom, rectFrom } from './view';
import './editor.css';

interface Info { id: number; w: number; h: number; bytes: number; at: number }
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
type Assignment = number | ProjectAssignment;
export function EditorWindow() {
  const [id, setId] = useState<Assignment | null>(null);
  const [error,setError]=useState('');
  useEffect(() => {
    return receiveAssignment(
      (receive) => listen<Assignment>('editor-load', (e) => receive(e.payload)).then(unlisten=>{
        startupMarks.listener_ready=performance.now();return unlisten;
      }),
      () => { startupMarks.pending_begin=performance.now();return invoke<Assignment | null>('editor_pending').then(id=>{
        startupMarks.pending_done=performance.now();return id;
      }); },
      (id) => { startupMarks.assignment_received=performance.now();setId((cur) => cur ?? id); },
      (error) => {setError(String(error));void invoke('editor_ready');},
    );
  }, []);
  return id !== null ? <Editor id={typeof id==='number'?id:0} project={typeof id==='number'?undefined:id} /> : error ? <p role="alert">{error}</p> : null;
}

export function Editor({ id, project }: { id: number; project?: ProjectAssignment }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const [hist, dispatch] = useReducer(reducer, null);
  const [tool, setTool] = useState<ToolId>('rect');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosenColor, setChosenColor] = useState<HexColor | null>(null);
  const [thickness, setThickness] = useState(4);
  const [rectRadius, setRectRadius] = useState(0);
  const [highlighterThickness, setHighlighterThickness] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [resizeW, setResizeW] = useState('');
  const [resizeH, setResizeH] = useState('');
  const [view, setView] = useState({ w: 0, h: 0 });
  const [draft, setDraft] = useState<Gesture | null>(null);
  const [livePrivacy, setLivePrivacy] = useState<Annotation | null>(null);
  const privacyFrame = useRef<number | null>(null);
  const pendingPrivacy = useRef<Annotation | null>(null);
  const strokePoints = useRef<Point[]>([]);
  const strokeWidth = useRef(20);

  const [arrowStyle, setArrowStyle] = useState<ArrowStyle>('standard');
  const [textStyle, setTextStyle] = useState<TextStyle>('plain');
  const [cropRatio, setCropRatio] = useState<number | null>(null);
  const main = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const tr = useRef<Konva.Transformer>(null);
  const nodes = useRef(new Map<string, Konva.Node>());
  const start = useRef<{ x: number; y: number } | null>(null);
  const frames = useRef<number[]>([]);
  const doc = hist?.present ?? null;
  const latestDoc=useRef(doc);latestDoc.current=doc;
  const sourceCanvases=useRef(new Map<string,HTMLCanvasElement>());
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
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const previewDoc = doc && livePrivacy ? { ...doc, annotations: doc.annotations.map(a=>a.id===livePrivacy.id?livePrivacy:a) } : doc;
  // Source et annotations antérieures au dernier effet raster plein canevas : même ordre de peinture.
  // Spotlight also uses the compositor: a finite dim rectangle in local space
  // cannot cover the document after arbitrary annotation/image resizes.
  const lastPrivacy = doc?.annotations.reduce((last,a,i)=>a.type==='blur'||a.type==='pixelate'||a.type==='spotlight'?i:last,-1) ?? -1;
  const privacyKey = JSON.stringify(previewDoc?.annotations.slice(0,lastPrivacy+1) ?? []);
  const preview = useMemo(() => {
    if(!doc || !img || lastPrivacy<0)return null;
    const canvas=document.createElement('canvas');canvas.width=doc.w;canvas.height=doc.h;
    const ctx=canvas.getContext('2d')!;
    renderComposite(ctx,{...previewDoc!,annotations:previewDoc!.annotations.slice(0,lastPrivacy+1)},img,
      {light:cssVar(root.current,'--ps-white'),dark:cssVar(root.current,'--ps-black')},ref=>sourceCanvases.current.get(ref));
    return canvas;
  }, [img, privacyKey, doc?.image, doc?.sources, doc?.w, doc?.h]);
  const marks = useRef<Record<string, number>>({ ...startupMarks, script: performance.now(), editor_render: performance.now() });

  // Chargement : infos + image d'origine (PNG plein format).
  useEffect(() => {
    let disposed=false;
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
          if(disposed)return;
          await invoke('project_accept');
          if(disposed)return;
          original.current=file.image;savedDoc.current=file.document;sourceCanvases.current=sources;
          setImg(image);dispatch({type:'init',doc:file.document});setProjectStatus(`Projet ouvert : ${project.path}`);
        }catch(e){if(!disposed){setImageError(String(e));void invoke('project_reject');void invoke('editor_ready');}}
      })();
      return ()=>{disposed=true;};
    }
    // Infos et image demandées en parallèle ; l'image est décodée avant d'être montrée.
    const im = new window.Image();
    im.crossOrigin = 'anonymous';
    marks.current.image_request=performance.now();
    im.src = `http://quick.localhost/${id}/full`;
    const decoded = im.decode().then(() => {
      marks.current.image = performance.now();marks.current.decoded_width=im.naturalWidth;marks.current.decoded_height=im.naturalHeight;
    });
    marks.current.info_request=performance.now();
    const infoPromise=invoke<Info | null>('quick_info', { id }).then(i=>{marks.current.info_received=performance.now();return i;});
    Promise.all([infoPromise, decoded]).then(([i]) => {
      if (!i || disposed) return;
      marks.current.info = performance.now();
      setInfo(i);
      // Même source Canvas pour l'affichage et les effets : évite le changement
      // de rééchantillonnage GPU de l'élément Image après sa première lecture raster.
      marks.current.source_canvas_begin=performance.now();
      const source=document.createElement('canvas');source.width=i.w;source.height=i.h;
      source.getContext('2d')!.drawImage(im,0,0);marks.current.source_canvas_done=performance.now();setImg(source);

      dispatch({ type: 'init', doc: createDocument({ w: i.w, h: i.h, ref: `capture:${i.id}` }) });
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

  const fit = doc && view.w ? fitZoom(doc.w, doc.h, view.w, view.h) : 1;
  const z = zoom ?? fit;
  const origin = doc ? { x: Math.round((view.w - doc.w * z) / 2), y: Math.round((view.h - doc.h * z) / 2) } : { x: 0, y: 0 };

  // Fenêtre montée seulement quand l'image est dessinée.
  const shown = useRef(false);
  useEffect(() => {
    if (!img || !doc || !view.w || shown.current) return;
    shown.current = true;
    marks.current.ready_effect=performance.now();marks.current.page_hidden=document.hidden?1:0;
    requestAnimationFrame(() => {
      marks.current.raf_1=performance.now();
      requestAnimationFrame(() => {
        marks.current.painted = performance.now();
        invoke('editor_ready', { marks: marks.current });
      });
    });
  }, [img, doc, view.w]);

  // Poignées de transformation sur la sélection.
  useEffect(() => {
    const n = selected ? nodes.current.get(selected) : undefined;
    tr.current?.nodes(n ? [n] : []);
    tr.current?.getLayer()?.batchDraw();
  }, [selected, doc]);

  const commit = useCallback((d: EditorDocument) => dispatch({ type: 'commit', doc: d }), []);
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
      await document.fonts?.ready;
      if(!mounted.current)return;
      const raster=exportRaster(current,source,colors,ref=>sources.get(ref));
      const result=await invoke<{status:string;path?:string}>('editor_export',{action,w:raster.w,h:raster.h,rgba:rgbaBase64(raster.rgba)});
      if(!mounted.current)return;
      setProjectStatus(result.status==='saved'?`PNG enregistré : ${result.path}`:result.status==='copied'?'Image copiée':result.status==='dropped'?'Image déposée':'Sortie annulée');
    }catch(e){if(mounted.current){setImageError(String(e));setProjectStatus('Échec de la sortie');}}
    finally{exporting.current=false;}
  };
  const openProject=async()=>{try{setImageError('');const opened=await invoke<boolean>('project_open');if(!opened)setProjectStatus('Ouverture annulée');}catch(e){setImageError(String(e));}};
  const closing=useRef(false),allowClose=useRef(false);
  const requestClose=async()=>{
    if(closing.current)return;closing.current=true;
    try{
      if(importing.current||saving.current||exporting.current){setImageError('Attendez la fin de l’opération en cours');return;}
      if(latestDoc.current&&latestDoc.current!==savedDoc.current){
        const choice=await invoke<string>('project_confirm_close');
        if(choice==='cancel'||!choice)return;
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
      const next=appendImages(latestDoc.current,loaded.map(s=>s.image));
      loaded.forEach(s=>sourceCanvases.current.set(s.image.ref,s.canvas));
      commit(next);
    }catch(error){if(mounted.current)setImageError(error instanceof Error?error.message:'Import impossible');}
    finally{importing.current=false;if(mounted.current)setImportBusy(false);}
  };
  const color = (chosenColor ?? cssVar(root.current, '--ps-red')) as HexColor;
  const selColor = cssVar(root.current, '--sel');

  // Clavier : outils (lettres du design), annuler/rétablir, suppression, Échap.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();void saveProject(e.altKey);return;}
      if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();void openProject();return;}
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'z' && !e.shiftKey) { e.preventDefault(); dispatch({ type: 'undo' }); return; }
      if (e.ctrlKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); dispatch({ type: 'redo' }); return; }
      if (e.ctrlKey && (k === '+' || k === '=')) { e.preventDefault(); setZoom(nextZoom(z, 1)); return; }
      if (e.ctrlKey && k === '-') { e.preventDefault(); setZoom(nextZoom(z, -1)); return; }
      if (e.ctrlKey && k === '0') { e.preventDefault(); setZoom(null); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && doc) {
        e.preventDefault(); commit(removeAnnotation(doc, selected)); setSelected(null); return;
      }
      if (e.key === 'Escape') { setSelected(null); return; }
      if (!e.ctrlKey && !e.altKey) {
        const t = toolByKey(e.key);
        if (t && AVAILABLE.has(t.id)) { setTool(t.id); setSelected(null); }
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [doc, selected, z, commit]);

  // Pointeur -> coordonnées du document (pixels de l'image).
  const toDoc = (stage: Konva.Stage) => {
    const p = stage.getPointerPosition()!;
    return { x: (p.x - origin.x) / z, y: (p.y - origin.y) / z };
  };
  const onDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const target = e.target;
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
      ...start.current!, radius: 24, number: (doc?.annotations.filter((a) => a.type === 'counter').length ?? 0) + 1 };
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
      ...r, text: 'Texte', style: textStyle, fontSize: 48, fontFamily: 'Geist Variable', align: 'left' };
    return { id: 'draft', type: tool === 'rectFill' ? 'rectFill' : tool === 'ellipse' ? 'ellipse' : 'rect', transform: IDENTITY, color, thickness: tool === 'rectFill' ? 4 : thickness, opacity: 1, ...r, ...(tool === 'rect' && rectRadius > 0 ? { radius: rectRadius } : {}) };
  };
  const onMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (start.current) {
      if (tool === 'pencil' || tool === 'highlighter') strokePoints.current.push(toDoc(e.target.getStage()!));
      setDraft(box(e.target.getStage()!));
    }
  };
  // Fin du tracé : position lue au relâchement (pas celle du dernier mouvement rendu).
  const onUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (start.current && doc) {
      if (tool === 'crop') {
        const rect = cropGesture(start.current, toDoc(e.target.getStage()!), { w: doc.w, h: doc.h }, { ratio: cropRatio, snap: 8 });
        if (rect) commit(setCrop(doc, rect));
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
    frames.current = [];
    let last = performance.now();
    const loop = (t: number) => { frames.current.push(t - last); last = t; if (dragging.current) requestAnimationFrame(loop); };
    dragging.current = true;
    requestAnimationFrame(loop);
  };
  const dragging = useRef(false);

  // État publié pour les bancs de test.
  useEffect(() => {
    if (!doc || !main.current) return;
    const r = main.current.getBoundingClientRect();
    const f = frames.current.slice(1).sort((a, b) => a - b);
    invoke('editor_report', { data: {
      w: doc.w, h: doc.h, crop: doc.crop, zoom: z, stage: [r.left, r.top], origin: [origin.x, origin.y], selected,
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
      annId={isDraft ? undefined : a.id} fill={a.color} stroke={a.color} strokeWidth={a.type === 'arrow' ? arrowGeometry(a).strokeWidth : a.thickness} opacity={a.opacity}
      hitStrokeWidth={Math.max(a.thickness, 12 / z)} draggable={!isDraft} listening={!isDraft}
      onDragStart={onDragStart} onDragEnd={(e) => { dragging.current = false; onDragEnd(a, e.target); }}
      sceneFunc={(ctx, shape) => {
        if (a.type === 'line') {
          ctx.beginPath(); ctx.moveTo(a.start.x, a.start.y); ctx.lineTo(a.end.x, a.end.y); ctx.strokeShape(shape);
        } else {
          const g = arrowGeometry(a);
          ctx.beginPath(); ctx.moveTo(g.points[0].x, g.points[0].y);
          g.points.slice(1).forEach((p) => ctx.lineTo(p.x, p.y)); ctx.strokeShape(shape);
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
        cornerRadius={a.type === 'rect' ? Math.min(a.radius ?? 0, a.w / 2, a.h / 2) : 0}
        stroke={a.color} strokeWidth={a.thickness} opacity={a.opacity}
        hitStrokeWidth={Math.max(a.thickness, 12 / z)} strokeEnabled={a.type !== 'rectFill'} fillEnabled={a.type === 'rectFill'} fill={a.color}
        draggable={!isDraft} listening={!isDraft}
        onDragStart={onDragStart}
        onDragEnd={(e) => { dragging.current = false; onDragEnd(a,e.target); }}
        onTransformEnd={(e) => { onTransformEnd(a,e.target); }} />
    );
  };

  const layers = useMemo(() => [...(doc?.annotations ?? [])].reverse(), [doc]);
  return (
    <div className="ed-root" ref={root}>
      <TitleBar title={title} icon="image"
        actions={<><IconButton icon="folder" label="Ouvrir un projet (Ctrl+O)" onClick={()=>void openProject()} /><IconButton icon="save" label="Enregistrer le projet (Ctrl+S)" disabled={!doc} onClick={()=>void saveProject()} /><IconButton icon="file" label="Enregistrer le projet sous (Ctrl+Alt+S)" disabled={!doc} onClick={()=>void saveProject(true)} /><Button size="sm" variant="ghost" icon="grip" disabled={!doc||importBusy} onMouseDown={e=>{if(e.button===0&&e.buttons===1){e.preventDefault();void output('drag');}}} title="Maintenez le bouton gauche pendant la préparation, puis glissez vers une application">Glisser</Button><Button size="sm" icon="share" onClick={()=>void output('save')}>Exporter</Button><GooeyButton label="Copier" icon="copy" onClick={()=>void output('copy')} secondaryIcon="save" secondaryLabel="Enregistrer en PNG" onSecondary={()=>void output('save')} /></>}
        meta={<span className="ed-project-meta t-sm t-3" title={projectStatus}>{doc ? doc !== savedDoc.current ? 'modifié' : 'Enregistré' : ''}</span>}
        onMinimize={() => win.minimize()} onMaximize={() => win.toggleMaximize()} onClose={() => void requestClose()} />
      <div className="ed-body">
        <main className="ed-main" ref={main} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';}}
          onDrop={e=>{e.preventDefault();void dropImages(Array.from(e.dataTransfer.files));}}>
          <div className="ed-toolbar" tabIndex={0} role="region" aria-label="Défilement des outils"
            onFocusCapture={e => {
              if (e.target !== e.currentTarget) e.target.scrollIntoView({block:'nearest',inline:'nearest'});
            }}
            onKeyDown={e => {
              if (e.target !== e.currentTarget) return;
              if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                e.preventDefault();
                e.currentTarget.scrollLeft = e.key === 'Home' ? 0 : e.key === 'End' ? e.currentTarget.scrollWidth : e.currentTarget.scrollLeft + (e.key === 'ArrowLeft' ? -1 : 1) * e.currentTarget.clientWidth / 2;
              }
            }}>
            <FloatingBar ariaLabel="Outils d’annotation">
              {TOOLS.map((t) => (
                <span key={t.id} style={{ display: 'contents' }}>
                  {t.sep && <Divider />}
                  <IconButton icon={t.icon} label={`${t.label} (${t.key})`} size="sm" active={tool === t.id}
                    disabled={!AVAILABLE.has(t.id)} onClick={() => { setTool(t.id); setSelected(null); }} />
                </span>
              ))}
              <Divider />
              <IconButton icon="undo" label="Annuler (Ctrl+Z)" size="sm" disabled={!hist || !canUndo(hist)} onClick={() => dispatch({ type: 'undo' })} />
              <IconButton icon="redo" label="Rétablir (Ctrl+Y)" size="sm" disabled={!hist || !canRedo(hist)} onClick={() => dispatch({ type: 'redo' })} />
            </FloatingBar>
          </div>
          {view.w > 0 && doc && img && (
            <Stage className="ed-stage" width={view.w} height={view.h} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp}>
              {/* Image sur son propre calque : elle n'est pas redessinée pendant un déplacement. */}
              <Layer listening={false}>
                <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z}>
                  {preview ? <KImage image={preview} width={doc.w} height={doc.h} /> :
                    <><KImage image={img} {...decompose(doc.image.transform)} width={doc.image.w} height={doc.image.h} />
                      {doc.sources?.map((s,i)=><KImage key={i} image={sourceCanvases.current.get(s.ref)} {...decompose(s.transform)} width={s.w} height={s.h} />)}</>}
                </Group>
              </Layer>
              <Layer>
                <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z} clipX={0} clipY={0} clipWidth={doc.w} clipHeight={doc.h}>
                  {doc.annotations.map((a,i) => i<=lastPrivacy ?
                    <Group key={`hit-${a.id}`} opacity={0}
                      onDragMove={(e)=>onPrivacyGesture(a,e.target)} onTransform={(e)=>onPrivacyGesture(a,e.target,true)}>
                      {renderAnn(a)}
                    </Group> : renderAnn(a))}
                  {draft && renderAnn(draft, true)}
                  {doc.crop && <>
                    <KShape listening={false} sceneFunc={(ctx) => {
                      const c=doc.crop!;const native=ctx._context;
                      native.save();native.fillStyle=cssVar(root.current,'--scrim');
                      native.beginPath();native.rect(0,0,doc.w,doc.h);native.rect(c.x,c.y,c.w,c.h);native.fill('evenodd');native.restore();
                    }} />
                    <KRect {...{x:doc.crop.x,y:doc.crop.y,width:doc.crop.w,height:doc.crop.h}} stroke={selColor} strokeWidth={1/z} listening={false} />
                  </>}
                </Group>
                <Transformer ref={tr} resizeEnabled={!!sel && 'w' in sel} rotateEnabled={false} ignoreStroke anchorSize={8} anchorCornerRadius={2}
                  borderStroke={selColor} anchorStroke={selColor} keepRatio={false} />
              </Layer>
            </Stage>
          )}
        </main>
        <aside className="ps-panel ed-panel">
          <PanelSection>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--ps-s-2)' }}>
              <Icon name={cur.icon} /><span className="t-h3">{cur.label}</span><span style={{ marginLeft: 'auto' }}><Kbd keys={cur.key} /></span>
            </div>
            <p className="t-sm t-3">{sel ? `Sélection : ${annotationName(sel)}${'w' in sel ? ` · ${sel.w} × ${sel.h}` : ''}` : 'Aucune sélection'}</p>
          </PanelSection>
          <PanelSection title="Style">
            {hasThickness ? <Slider label="Épaisseur" min={1} max={thicknessMax} step={1}
              value={currentThickness} format={v => `${v} px`}
              onChange={value => {
                // The .pshot schema requires positive widths; Canvas ignores lineWidth=0.
                if (!Number.isInteger(value) || value < 1 || value > thicknessMax) return;
                if (styledType === 'highlighter') setHighlighterThickness(value); else setThickness(value);
                if (doc && sel && (sel.thickness !== value || (sel.type === 'highlighter' && sel.autoSize)))
                  commit(updateAnnotation(doc, sel.id, sel.type === 'highlighter' ? { ...sel, thickness: value, autoSize: false } : { ...sel, thickness: value }));
              }} /> : <p className="t-sm t-3">Épaisseur non applicable à cet outil.</p>}
            {styledType === 'rect' && <Slider label="Rayon" min={0} max={RECT_RADIUS_MAX} step={1}
              value={sel?.type === 'rect' ? sel.radius ?? 0 : rectRadius} format={v => `${v} px`}
              onChange={value => {
                if (!Number.isInteger(value) || value < 0 || value > RECT_RADIUS_MAX) return;
                setRectRadius(value);
                if (doc && sel?.type === 'rect' && (sel.radius ?? 0) !== value)
                  commit(updateAnnotation(doc, sel.id, { ...sel, radius: value }));
              }} />}
            {styledType === 'highlighter' && <Button size="sm" variant="ghost" aria-label="Taille automatique"
              onClick={() => {
                setHighlighterThickness(null);
                if (doc && sel?.type === 'highlighter' && !sel.autoSize) commit(updateAnnotation(doc, sel.id, { ...sel, autoSize: true }));
              }}>Taille automatique</Button>}
          </PanelSection>
          {styledType === 'arrow' && <PanelSection title="Style de flèche">
            <Segmented<ArrowStyle> ariaLabel="Style de flèche" value={sel?.type === 'arrow' ? sel.style : arrowStyle}
              options={[{ value: 'standard', label: 'Simple' }, { value: 'curved', label: 'Courbe' },
                { value: 'double', label: 'Double' }, { value: 'thin', label: 'Fine' }]}
              onChange={(style) => {
                setArrowStyle(style);
                if (doc && sel?.type === 'arrow') commit(updateAnnotation(doc, sel.id, { ...sel, style }));
              }} />
            {sel?.type === 'arrow' && sel.style === 'curved' && <>
              <Input type="number" label="Courbure X" value={sel.control.x} onChange={(e) => {
                const x = Number(e.target.value); if (doc && Number.isFinite(x)) commit(updateAnnotation(doc, sel.id, { ...sel, control: { ...sel.control, x } }));
              }} />
              <Input type="number" label="Courbure Y" value={sel.control.y} onChange={(e) => {
                const y = Number(e.target.value); if (doc && Number.isFinite(y)) commit(updateAnnotation(doc, sel.id, { ...sel, control: { ...sel.control, y } }));
              }} />
            </>}
          </PanelSection>}
          {styledType === 'crop' && <PanelSection title="Recadrage">
            <Segmented<string> ariaLabel="Ratio de recadrage" value={cropRatio===null?'free':String(cropRatio)}
              options={[{value:'free',label:'Libre'},{value:'1',label:'1:1'},{value:String(16/9),label:'16:9'},{value:String(4/3),label:'4:3'}]}
              onChange={(v)=>setCropRatio(v==='free'?null:Number(v))} />
            <Input type="number" label="Ratio largeur / hauteur" min={0.01} step={0.01} value={cropRatio??''}
              onChange={(e)=> { const n=Number(e.target.value);setCropRatio(Number.isFinite(n)&&n>0?n:null); }} />
          </PanelSection>}
          {styledType === 'text' && <PanelSection title="Texte">
            <Segmented<TextStyle> ariaLabel="Style de texte" value={sel?.type === 'text' ? sel.style : textStyle}
              options={TEXT_STYLES.map((style, i) => ({ value: style, label: String(i + 1), ariaLabel: style }))}
              onChange={(style) => {
                setTextStyle(style);
                if (doc && sel?.type === 'text') commit(updateAnnotation(doc, sel.id, { ...sel, style }));
              }} />
            {sel?.type === 'text' && <>
              <Input label="Contenu" value={sel.text} onChange={(e) => { if (doc) commit(updateAnnotation(doc, sel.id, { ...sel, text: e.target.value })); }} />
              <Input label="Taille du texte" type="number" min={1} max={500} value={sel.fontSize} onChange={(e) => {
                const fontSize = Number(e.target.value);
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
            <div className="ed-image-actions">
            <IconButton icon="rotate" label="Rotation 90°" disabled={!doc} onClick={()=>doc&&commit(rotate(doc))} />
            <IconButton icon="flip" label="Retournement horizontal" disabled={!doc} onClick={()=>doc&&commit(flip(doc,'horizontal'))} />
            <IconButton icon="flip" label="Retournement vertical" disabled={!doc} onClick={()=>doc&&commit(flip(doc,'vertical'))} />
            </div>
            <div className="ed-image-size">
            <Input label="Largeur image" aria-label="Largeur image" type="number" min={1} max={16384} value={resizeW || doc?.w || ''} onChange={e=>setResizeW(e.target.value)} />
            <Input label="Hauteur image" aria-label="Hauteur image" type="number" min={1} max={16384} value={resizeH || doc?.h || ''} onChange={e=>setResizeH(e.target.value)} />
            <IconButton icon="resize" label="Redimensionner" disabled={!doc || ![Number(resizeW || doc.w),Number(resizeH || doc.h)].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384) || Number(resizeW || doc.w)*Number(resizeH || doc.h)>67108864}
              onClick={()=>{if(doc){commit(resize(doc,Number(resizeW || doc.w),Number(resizeH || doc.h)));setResizeW('');setResizeH('');}}} />
            </div>

            <p className="t-sm t-3">Le PNG et la copie sont aplatis. Le projet .pshot conserve les originaux et reste confidentiel. Un masque insuffisant peut rester lisible.</p>
            <p className="t-sm t-3">{importBusy?'Import en cours…':'Déposez des images ici pour les ajouter à droite (PNG, JPEG, WebP). Le recadrage sera retiré ; Annuler le restaure.'}</p>

          </PanelSection>
          <PanelSection title={`Calques · ${doc?.annotations.length ?? 0}`} last>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {layers.map((a) => (
                <button key={a.id} className={`ps-menu__item ed-layer${a.id === selected ? ' is-on' : ''}`} onClick={() => setSelected(a.id)}>
                  <Icon name={annotationIcon(a)} size={14} /><span className="t-sm">{annotationName(a)}</span>
                  {a.id === selected && <span className="spec" style={{ marginLeft: 'auto' }}>sélectionné</span>}
                </button>
              ))}
            </div>
          </PanelSection>
        </aside>
      </div>
      <footer className="ed-status">
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <IconButton icon="minus" label="Dézoomer (Ctrl+−)" onClick={() => setZoom(nextZoom(z, -1))} />
          <button className="t-mono ps-btn ps-btn--ghost ps-btn--sm" title="Ajuster (Ctrl+0)" onClick={() => setZoom(null)}>{Math.round(z * 100)} %</button>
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
