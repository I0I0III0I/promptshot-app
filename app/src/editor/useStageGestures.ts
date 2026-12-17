import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type Konva from 'konva';
import { addAnnotation, updateAnnotation } from './model/ops';
import { IDENTITY, type Annotation, type ArrowAnnotation, type BoxAnnotation, type CounterAnnotation, type EditorDocument, type HexColor, type HighlighterAnnotation, type LineAnnotation, type Matrix, type PencilAnnotation, type Point, type Rect, type TextAnnotation, type TextStyle } from './model/types';
import { annotationFromNode, annotationNodeMatrix } from './annotationTransform';
import { annotationBounds } from './annotationBounds';
import { moveArrowHandle, type ArrowHandle } from './arrowEditing';
import { constrainPoint, intersects, snapRect, translateSelection, type Guide } from './editorGestures';
import { applyDefaults, type StyleValue } from './inspector';
import { imageLayers, placeImage, snapImage } from './imageLayers';
import { estimateTextHeight } from './strokeGeometry';
import { fitTextBox } from './TextEditor';
import { AVAILABLE, type ToolId } from './tools';
import { decompose, rectFrom } from './view';
import { worldCropGesture } from './workspace';
import { currentSeq, newId } from './annotationIds';
import { lastRasterIndex, rasterAnnotationsOf } from './usePreviewComposite';
import { useFrameBatch } from './editorHooks';
import type { GestureSession } from './useEditorDocument';

/** Tracé en cours de création (brouillon affiché pendant le glisser). */
export type Gesture = BoxAnnotation | LineAnnotation | ArrowAnnotation | TextAnnotation | CounterAnnotation | PencilAnnotation | HighlighterAnnotation | Extract<Annotation, { type: 'spotlight' | 'blur' | 'pixelate' }>;
export type Marquee = { x: number; y: number; w: number; h: number; additive: boolean };
type SetState<T> = Dispatch<SetStateAction<T>>;

export interface StageGestureOptions {
  doc: EditorDocument | null;
  latestDoc: MutableRefObject<EditorDocument | null>;
  previewDoc: EditorDocument | null;
  commit: (d: EditorDocument) => void;
  tool: ToolId;
  img: HTMLCanvasElement | null;
  selection: readonly string[];
  setSelection: SetState<readonly string[]>;
  setSelected: (id: string | null) => void;
  z: number;
  origin: Point;
  frame: Rect;
  pan: Point;
  setPan: SetState<Point>;
  styleDefaults: Record<string, StyleValue>;
  color: HexColor;
  thickness: number;
  highlighterThickness: number | null;
  textStyle: TextStyle;
  textFontFamily: string;
  cropRatio: number | null;
  textEdit: GestureSession['textEdit'];
  beginTextEdit: (a: TextAnnotation, created: boolean, auto?: boolean) => void;
  setLivePrivacy: SetState<Annotation | null>;
  setLiveImage: SetState<GestureSession['liveImage']>;
  nodes: MutableRefObject<Map<string, Konva.Node>>;
  /** Un glisser (annotation ou image) est en cours : la sortie attend sa fin. */
  dragging: MutableRefObject<boolean>;
  /** Début d'un déplacement d'annotation (mesure de fluidité des bancs de test). */
  onAnnotationDragStart: () => void;
}

/**
 * Gestes de la scène Konva : tracé des annotations, lasso, panoramique, recadrage, déplacement
 * et transformation (magnétisme, groupe, effets raster en direct), poignées de flèche, images.
 * Les mises à jour d'affichage des mouvements (brouillon, lasso, panoramique, guides) sont
 * regroupées par image (requestAnimationFrame) ; la position finale est toujours relue au relâchement.
 */
export function useStageGestures(o: StageGestureOptions) {
  const { doc, latestDoc, commit, tool, img, selection, setSelection, setSelected, z, origin, frame, cropRatio } = o;
  const [draft, setDraft] = useState<Gesture | null>(null);
  const [marquee, setMarquee] = useState<Marquee | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [cropPreview, setCropPreview] = useState<{ base: EditorDocument; rect: Rect } | null>(null);
  const start = useRef<Point | null>(null);
  const strokePoints = useRef<Point[]>([]);
  const strokeWidth = useRef(20);
  const panStart = useRef<{ x: number; y: number; pan: Point } | null>(null);
  const arrowDrag = useRef<{ annotation: ArrowAnnotation | LineAnnotation; handle: ArrowHandle } | null>(null);
  const privacyFrame = useRef<number | null>(null);
  const pendingPrivacy = useRef<Annotation | null>(null);
  const groupDrag = useRef<{ id: string; others: Map<string, { node: Konva.Node; x: number; y: number }>; x: number; y: number } | null>(null);
  const dragOrigin = useRef<{ node: Konva.Node; x: number; y: number } | null>(null);
  const imageGesture = useRef<{ base: EditorDocument; index: number; node: Konva.Node } | null>(null);
  const batch = useFrameBatch();

  const pendingCrop = cropPreview?.base === doc ? cropPreview.rect : null;
  const visibleCrop = pendingCrop ?? doc?.crop;
  /** Abandonne le brouillon affiché (et sa mise à jour en attente). */
  const clearDraft = () => { batch.cancel('draft'); setDraft(null); };
  useEffect(() => { setCropPreview(null); start.current = null; batch.cancel('draft'); setDraft(null); }, [doc, tool, batch]);

  // Pointeur -> coordonnées du document (pixels de l'image).
  const toDoc = (stage: Konva.Stage) => {
    const p = stage.getPointerPosition()!;
    return { x: (p.x - origin.x) / z, y: (p.y - origin.y) / z };
  };
  /** Boîte d'une annotation à l'écran (coordonnées de la scène), décalée de (dx, dy) en unités du document. */
  const screenBounds = (a: Annotation, dx = 0, dy = 0) => {
    const b = annotationBounds(a); if (!b) return null;
    return { x: origin.x + (b.x + dx) * z, y: origin.y + (b.y + dy) * z, w: b.w * z, h: b.h * z };
  };

  const onDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const target = e.target;
    if (e.evt.button === 2) return;
    if (o.textEdit) return; // le clic hors du texte valide la saisie (blur), sans créer autre chose
    const stage = target.getStage()!;
    if (spaceHeld || e.evt.button === 1) { e.evt.preventDefault(); const p = stage.getPointerPosition()!; panStart.current = { x: p.x, y: p.y, pan: o.pan }; return; }
    if (target.getAttr('name')?.startsWith('crop-')) return;
    const hitId = target.getAttr('annId') as string | undefined;
    const hit = hitId ? doc?.annotations.find(a => a.id === hitId) : undefined;
    if (tool !== 'crop' && hitId && !hit?.locked) {
      if (e.evt.shiftKey) setSelection(s => s.includes(hitId) ? s.filter(x => x !== hitId) : [...s.filter(x => !x.startsWith('image:')), hitId]);
      else if (!selection.includes(hitId)) setSelected(hitId);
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
  const rawBox = (stage: Konva.Stage, shift: boolean): Gesture => {
    const { color, thickness } = o;
    let p = toDoc(stage);
    // Maj : carré / cercle pour les cadres, pas de 45° pour les traits (E6).
    if (shift && start.current && !['pencil','highlighter','counter','crop'].includes(tool)) p = constrainPoint(start.current, p, tool === 'line' || tool === 'arrow' ? 'angle' : 'box');
    if (tool === 'pencil' || tool === 'highlighter') {
      const base = { id: 'draft', transform: IDENTITY, color, points: [...strokePoints.current, p] };
      return tool === 'pencil' ? { ...base, type: 'pencil', thickness, opacity: 1, smoothing: 0.5 }
        : { ...base, type: 'highlighter', thickness: o.highlighterThickness ?? strokeWidth.current, opacity: 0.35, autoSize: o.highlighterThickness === null };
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
    if (tool === 'pixelate') return { id: 'draft', type: 'pixelate', transform: IDENTITY, color, thickness: 4, opacity: 1, blockSize: 16, seed: currentSeq(), ...r };
    if (tool === 'text') return { id: 'draft', type: 'text', transform: IDENTITY, color, thickness: 4, opacity: 1,
      ...r, text: '', style: o.textStyle, fontSize: 32, fontFamily: o.textFontFamily, align: 'left' };
    return { id: 'draft', type: tool === 'rectFill' ? 'rectFill' : tool === 'ellipse' ? 'ellipse' : 'rect', transform: IDENTITY, color, thickness: tool === 'rectFill' ? 4 : thickness, opacity: 1, ...r };
  };
  const box = (stage: Konva.Stage, shift = false): Gesture => applyDefaults(rawBox(stage, shift), o.styleDefaults);
  const onMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage()!;
    if (panStart.current) { const p = stage.getPointerPosition()!, s0 = panStart.current; batch.schedule('pan', () => o.setPan({ x: s0.pan.x + p.x - s0.x, y: s0.pan.y + p.y - s0.y })); return; }
    if (marquee) { const p = stage.getPointerPosition()!; batch.schedule('marquee', () => setMarquee(m => m && { ...m, w: p.x - m.x, h: p.y - m.y })); return; }
    // Curseurs adaptés (E6) : déplacement au survol d'une annotation, sinon celui de l'outil.
    if (!start.current) { const id = e.target.getAttr('annId') as string | undefined; const a = id ? doc?.annotations.find(x => x.id === id) : undefined; stage.container().style.cursor = a && !a.locked ? 'move' : ''; }
    if (start.current) {
      if (tool === 'crop' && doc) {
        // Le cadre de recadrage suit le pointeur sans attendre l'image suivante (poignées et validation en dépendent).
        const rect = worldCropGesture(start.current, toDoc(e.target.getStage()!), cropRatio);
        if(rect)setCropPreview({base:doc,rect});
        return;
      }
      if (tool === 'pencil' || tool === 'highlighter') strokePoints.current.push(toDoc(e.target.getStage()!));
      const next = box(e.target.getStage()!, e.evt.shiftKey);
      batch.schedule('draft', () => setDraft(next));
    }
  };
  // Fin du tracé : position lue au relâchement (pas celle du dernier mouvement rendu).
  const onUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (panStart.current) { panStart.current = null; batch.flush('pan'); return; }
    if (marquee) {
      batch.cancel('marquee');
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
      const fontSize = click ? Number(o.styleDefaults.fontSize ?? Math.round(Math.min(200, Math.max(12, 24 / z)))) : Math.round(Math.min(200, Math.max(8, Math.abs(p.y - s0.y) / 1.25)));
      const base = box(e.target.getStage()!, e.evt.shiftKey) as TextAnnotation;
      const a: TextAnnotation = { ...base, id: newId(), fontSize, ...(click ? { x: s0.x, y: s0.y - fontSize * 0.6, w: fontSize, h: fontSize * 1.2 } : {}) };
      start.current = null; clearDraft();
      o.beginTextEdit(fitTextBox(a, click), true, click);
      return;
    }
    if (start.current && doc) {
      if (tool === 'crop') {
        const rect = worldCropGesture(start.current, toDoc(e.target.getStage()!), cropRatio);
        if (rect) setCropPreview({base:doc,rect});
        start.current = null; clearDraft(); return;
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
    clearDraft();
  };

  // Fin de déplacement / transformation : l'annotation reçoit la nouvelle géométrie (une entrée d'historique).
  const clearPrivacyGesture = () => {
    if(privacyFrame.current!==null)cancelAnimationFrame(privacyFrame.current);
    privacyFrame.current=null;pendingPrivacy.current=null;o.setLivePrivacy(null);
  };
  useEffect(()=>()=>{if(privacyFrame.current!==null)cancelAnimationFrame(privacyFrame.current);},[]);
  const onPrivacyGesture = (a: Annotation, n: Konva.Node) => {
    if(lastRasterIndex(rasterAnnotationsOf(o.previewDoc, draft))<0)return;
    pendingPrivacy.current=annotationFromNode(a,n.getTransform().getMatrix() as unknown as Matrix);
    if(privacyFrame.current===null)privacyFrame.current=requestAnimationFrame(()=>{
      privacyFrame.current=null;o.setLivePrivacy(pendingPrivacy.current);
    });
  };
  const onDragEnd = (a: Annotation, n: Konva.Node) => {
    o.dragging.current = false;
    if (!doc) return;
    clearPrivacyGesture();
    const moved = annotationFromNode(a,n.getTransform().getMatrix() as unknown as Matrix);
    if (selection.length > 1 && selection.includes(a.id)) {
      // Déplacement de groupe : une seule entrée d'historique pour toute la sélection.
      const before = annotationNodeMatrix(a), after = annotationNodeMatrix(moved);
      commit(translateSelection(doc, new Set(selection), after[4] - before[4], after[5] - before[5]));
      return;
    }
    commit(updateAnnotation(doc, a.id, moved));
  };
  const onTransformEnd = (a: Annotation, n: Konva.Node) => {
    if (!doc || !('w' in a)) return;
    clearPrivacyGesture();
    const moved = annotationFromNode(a,n.getTransform().getMatrix() as unknown as Matrix);
    // Un cadre de texte redimensionné ne tronque jamais : il regagne la hauteur du contenu.
    const next = moved.type === 'text' ? fitTextBox(moved, false) : moved;
    commit(updateAnnotation(doc, a.id, next));
  };
  // Mesure de fluidité pendant un déplacement (bancs de test) : intervalles entre images.
  const onDragStart = () => { o.dragging.current = true; o.onAnnotationDragStart(); };

  const nodeId = (n: Konva.Node) => { for (const [id, node] of o.nodes.current) if (node === n) return id; return undefined; };
  /** Magnétisme et déplacement de groupe, au niveau de la scène (les événements de glisser remontent). */
  const onStageDragStart = (e: Konva.KonvaEventObject<DragEvent>) => {
    const id = nodeId(e.target); groupDrag.current = null;
    dragOrigin.current = { node: e.target, x: e.target.x(), y: e.target.y() };
    if (!id || id.startsWith('image:') || selection.length < 2 || !selection.includes(id)) return;
    const others = new Map<string, { node: Konva.Node; x: number; y: number }>();
    for (const other of selection) { const n = other !== id ? o.nodes.current.get(other) : undefined; if (n) others.set(other, { node: n, x: n.x(), y: n.y() }); }
    groupDrag.current = { id, others, x: e.target.x(), y: e.target.y() };
  };
  const onStageDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    const t = e.target, id = nodeId(t);
    if (!id || id.startsWith('image:') || /handle|crop-/.test(t.name())) return;
    if (!e.evt.altKey && selection.length <= 1 && doc) {
      // Même boîte géométrique que le lasso, pour les autres annotations et pour celle qu'on déplace.
      const others = doc.annotations.filter(a => a.id !== id && !a.hidden).map(a => screenBounds(a)).filter((r): r is NonNullable<typeof r> => !!r && (r.w > 0 || r.h > 0));
      others.push({ x: origin.x + frame.x * z, y: origin.y + frame.y * z, w: frame.w * z, h: frame.h * z });
      const moving = doc.annotations.find(a => a.id === id), d0 = dragOrigin.current;
      const c = t.getClientRect();
      const r = moving && d0?.node === t ? screenBounds(moving, t.x() - d0.x, t.y() - d0.y) : { x: c.x, y: c.y, w: c.width, h: c.height };
      const snap = r ? snapRect(r, others, 6) : { dx: 0, dy: 0, guides: [] };
      if (snap.dx || snap.dy) { const p = t.absolutePosition(); t.absolutePosition({ x: p.x + snap.dx, y: p.y + snap.dy }); }
      batch.schedule('guides', () => setGuides(snap.guides));
    }
    const g = groupDrag.current;
    if (g && g.id === id) { const dx = t.x() - g.x, dy = t.y() - g.y; g.others.forEach(other => other.node.position({ x: other.x + dx, y: other.y + dy })); }
  };
  const onStageDragEnd = () => { groupDrag.current = null; dragOrigin.current = null; batch.cancel('guides'); setGuides([]); };

  // Images du plan de travail : déplacement / transformation avec magnétisme, une entrée d'historique à la fin.
  const cancelImageGesture=()=>{
    const g=imageGesture.current;imageGesture.current=null;o.dragging.current=false;o.setLiveImage(null);
    if(g){g.node.stopDrag();g.node.setAttrs(decompose((imageLayers(latestDoc.current??g.base)[g.index]??imageLayers(g.base)[g.index]).transform));}
  };
  const cancelImage = useRef(cancelImageGesture); cancelImage.current = cancelImageGesture;
  useEffect(()=>{if(imageGesture.current)cancelImage.current();},[doc,tool]);
  const beginImageGesture=(index:number,node:Konva.Node)=>{
    const base=latestDoc.current;if(!base||tool==='crop')return;
    imageGesture.current={base,index,node};o.dragging.current=true;setSelected(`image:${index}`);
  };
  const moveImageGesture=(node:Konva.Node,finish=false)=>{
    const g=imageGesture.current;if(!g)return;
    if(latestDoc.current!==g.base){cancelImageGesture();return;}
    try{
      const matrix=snapImage(g.base,g.index,node.getTransform().getMatrix() as unknown as Matrix,6/z);
      const next=placeImage(g.base,g.index,matrix);node.setAttrs(decompose(matrix));
      if(finish){imageGesture.current=null;o.dragging.current=false;o.setLiveImage(null);if(next!==g.base)commit(next);}
      else o.setLiveImage({base:g.base,doc:next});
    }catch{cancelImageGesture();}
  };

  // Poignées d'extrémité et de courbure des flèches et des lignes.
  const beginArrowHandle = (annotation: ArrowAnnotation | LineAnnotation, handle: ArrowHandle) => { arrowDrag.current = { annotation, handle }; };
  const moveArrowHandleDrag = (position: () => Point, finish = false) => {
    const active=arrowDrag.current;
    if(!active)return;
    try {
      const next=moveArrowHandle(active.annotation,active.handle,position());
      if(finish){arrowDrag.current=null;o.setLivePrivacy(null);const current=latestDoc.current;if(current&&current.annotations.includes(active.annotation)&&JSON.stringify(next)!==JSON.stringify(active.annotation))commit(updateAnnotation(current,next.id,next));}
      else o.setLivePrivacy(next);
    } catch {arrowDrag.current=null;o.setLivePrivacy(null);}
  };

  /** Échap : tout geste en cours est abandonné, sans entrée d'historique. */
  const cancelGestures = () => {
    cancelImageGesture(); setCropPreview(null); start.current = null; clearDraft(); arrowDrag.current = null;
    o.setLivePrivacy(null); batch.cancel('marquee'); setMarquee(null);
  };
  /** Abandon du recadrage en attente (bouton Annuler de l'inspecteur). */
  const cancelCrop = () => { setCropPreview(null); start.current = null; clearDraft(); };
  /** Barre d'espace maintenue : panoramique au glisser ; relâchée (ou fenêtre quittée) : fin du panoramique. */
  const holdSpace = () => setSpaceHeld(true);
  const releaseSpace = () => { setSpaceHeld(false); panStart.current = null; };
  /** Un tracé ou un glisser est en cours (la sortie attend sa fin). */
  const busy = () => !!start.current || o.dragging.current;

  return {
    draft, marquee, guides, spaceHeld, pendingCrop, visibleCrop, setCropPreview,
    onDown, onMove, onUp, onDragStart, onDragEnd, onTransformEnd, onPrivacyGesture,
    onStageDragStart, onStageDragMove, onStageDragEnd,
    beginImageGesture, moveImageGesture, beginArrowHandle, moveArrowHandleDrag,
    cancelGestures, cancelCrop, holdSpace, releaseSpace, busy,
  };
}
