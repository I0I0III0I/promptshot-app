import type { MutableRefObject, RefObject } from 'react';
import { Stage, Layer, Group, Line as KLine, Image as KImage, Rect as KRect, Shape as KShape, Transformer } from 'react-konva';
import type Konva from 'konva';
import type { Annotation, EditorDocument, Point, TextAnnotation } from './model/types';
import { imageLayers } from './imageLayers';
import { createWorkspace, worldCropGesture } from './workspace';
import { annotationNodeMatrix } from './annotationTransform';
import { arrowHandlePoints, type ArrowHandle } from './arrowEditing';
import { handleAttrs, HANDLE_SIZE, HANDLE_RADIUS, HANDLE_STROKE, HANDLE_SHADOW, ROTATE_OFFSET, ROTATION_SNAPS } from './handleStyle';
import { decompose } from './view';
import type { ToolId } from './tools';
import { AnnotationNode, type AnnotationHandlers } from './AnnotationNode';
import type { CompositePreview } from './usePreviewComposite';
import type { useStageGestures } from './useStageGestures';
import type { ThemeColors } from './useThemeColors';

export interface EditorStageProps {
  doc: EditorDocument;
  previewDoc: EditorDocument;
  img: HTMLCanvasElement;
  sources: RefObject<Map<string, HTMLCanvasElement>>;
  view: { w: number; h: number };
  z: number;
  origin: Point;
  tool: ToolId;
  selection: readonly string[];
  selected: string | null;
  selectedImage: number | null;
  /** Annotation seule sélectionnée (null en sélection multiple). */
  sel: Annotation | null;
  livePrivacy: Annotation | null;
  cropRatio: number | null;
  preview: CompositePreview | null;
  /** Indice du dernier effet raster : les annotations jusque-là sont peintes par le compositeur. */
  lastPrivacy: number;
  colors: ThemeColors;
  /** Replis canvas quand une variable CSS est illisible (fond et ombre de page, guides). */
  fallbacks: Readonly<{ page: string; pageShadow: string; guide: string }>;
  gestures: ReturnType<typeof useStageGestures>;
  handlers: AnnotationHandlers;
  nodes: MutableRefObject<Map<string, Konva.Node>>;
  transformer: RefObject<Konva.Transformer>;
  textFrameBacking: RefObject<Konva.Transformer>;
  /** Double-clic sur un texte : saisie directe. */
  onEditText: (a: TextAnnotation) => void;
}

/** Canevas Konva de l'éditeur : images, aperçu composé, annotations, poignées, recadrage, guides et lasso. */
export function EditorStage({ doc, previewDoc, img, sources, view, z, origin, tool, selection, selected, selectedImage, sel, livePrivacy, cropRatio,
  preview, lastPrivacy, colors, fallbacks, gestures, handlers, nodes, transformer, textFrameBacking, onEditText }: EditorStageProps) {
  const { draft, marquee, guides, visibleCrop, pendingCrop, setCropPreview } = gestures;
  const selColor = colors.sel, textFrameColor = colors.accent;
  const multi = doc.annotations.filter(a => selection.includes(a.id)).length > 1;
  const imageOrder = createWorkspace(previewDoc).imageOrder, layers = imageLayers(previewDoc);
  const annotation = (a: Annotation, hit = false) => <AnnotationNode key={hit ? `hit-${a.id}` : a.id} annotation={a} hit={hit} selected={a.id === selected}
    zoom={z} docW={doc.w} docH={doc.h} colors={colors} handlers={handlers} nodes={nodes} />;
  return (
    <Stage className="ed-stage" width={view.w} height={view.h} onMouseDown={gestures.onDown} onMouseMove={gestures.onMove} onMouseUp={gestures.onUp}
      onDblClick={e=>{const id=e.target.getAttr('annId') as string|undefined;const a=id?doc.annotations.find(x=>x.id===id):undefined;if(a?.type==='text'&&!a.locked)onEditText(a);}}
      onDragStart={gestures.onStageDragStart} onDragMove={gestures.onStageDragMove} onDragEnd={gestures.onStageDragEnd}>
      {/* Image sur son propre calque : elle n'est pas redessinée pendant un déplacement. */}
      <Layer>
        <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z}>
          {/* E18 : l'image repose sur une ombre douce, comme une feuille posée sur le plan de travail. */}
          {!preview&&imageOrder.map(index=>{const source=layers[index];return <KRect key={`shadow:${index}`} {...decompose(source.transform)} width={source.w} height={source.h}
            fill={colors.s1||fallbacks.page} shadowColor={fallbacks.pageShadow} shadowBlur={colors.lightTheme?24:40} shadowOpacity={colors.lightTheme?0.16:0.55} shadowOffsetY={colors.lightTheme?6:14} shadowForStrokeEnabled={false} listening={false} perfectDrawEnabled={false}/>;})}
          {imageOrder.map(index=>{const source=layers[index];return <KImage key={`image:${index}`} image={index===0?img:sources.current?.get(source.ref)}
            {...decompose(source.transform)} width={source.w} height={source.h} opacity={preview?0:1}
            ref={node=>{if(node)nodes.current.set(`image:${index}`,node);else nodes.current.delete(`image:${index}`);}}
            annId={selectedImage!==null&&tool!=='crop'?`image:${index}`:undefined}
            listening={selectedImage!==null&&tool!=='crop'} draggable={selectedImage!==null&&tool!=='crop'}
            onDragStart={e=>gestures.beginImageGesture(index,e.target)} onDragMove={e=>gestures.moveImageGesture(e.target)} onDragEnd={e=>gestures.moveImageGesture(e.target,true)}
            onTransformStart={e=>gestures.beginImageGesture(index,e.target)} onTransform={e=>gestures.moveImageGesture(e.target)} onTransformEnd={e=>gestures.moveImageGesture(e.target,true)} />;})}
          {preview?.canvas && <KImage image={preview.canvas} x={preview.x} y={preview.y} width={preview.w} height={preview.h} listening={false}/> }
        </Group>
      </Layer>
      <Layer>
        <Group x={origin.x} y={origin.y} scaleX={z} scaleY={z}>
          {previewDoc.annotations.map((a,i) => annotation(a, i<=lastPrivacy))}
          {draft && draft.type!=='counter' && <AnnotationNode key={tool === 'crop' && 'w' in draft ? 'crop-draft' : draft.id} annotation={draft} draft cropTool={tool === 'crop'}
            zoom={z} docW={doc.w} docH={doc.h} colors={colors} handlers={handlers} nodes={nodes} />}
          {draft?.type==='text' && <>
            <KRect name="text-creation-backing" {...decompose(annotationNodeMatrix(draft))} width={draft.w} height={draft.h} stroke={colors.black} strokeWidth={3.5/z} listening={false}/>
            <KRect name="text-creation-outline" {...decompose(annotationNodeMatrix(draft))} width={draft.w} height={draft.h} stroke={textFrameColor} strokeWidth={1.5/z} listening={false}/>
          </>}
          {(sel?.type === 'arrow'||sel?.type === 'line') && Object.entries(arrowHandlePoints((livePrivacy?.type==='arrow'||livePrivacy?.type==='line')&&livePrivacy.id===sel.id?livePrivacy:sel)).map(([name, point]) => {
            const handle=name as ArrowHandle;
            const move=(e: Konva.KonvaEventObject<DragEvent>, finish=false) => { e.cancelBubble=true; gestures.moveArrowHandleDrag(() => e.target.position(), finish); };
            return <KRect key={`${sel.type}-handle-${handle}`} name={`${sel.type}-handle-${handle}`} annId={sel.id}
              {...handleAttrs(point.x,point.y,z,colors.white,colors.black)}
              cornerRadius={handle==='middle'?HANDLE_SIZE/2/z:HANDLE_RADIUS/z} draggable
              onMouseDown={e=>{e.cancelBubble=true;}}
              onDragStart={e=>{e.cancelBubble=true;gestures.beginArrowHandle(sel,handle);}}
              onDragMove={e=>move(e)} onDragEnd={e=>move(e,true)} />;
          })}
          {visibleCrop && <>
            <KShape listening={false} sceneFunc={(ctx) => {
              const c=visibleCrop;const native=ctx._context;
              native.save();native.fillStyle=colors.scrim;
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
              return <KRect key={corner} name={`crop-handle-${corner}`} {...handleAttrs(c.x+(right?c.w:0),c.y+(bottom?c.h:0),z,colors.white,colors.black)} draggable
                onMouseDown={e=>{e.cancelBubble=true;}}
                onDragMove={e=>{e.cancelBubble=true;const rect=worldCropGesture({x:c.x+(right?0:c.w),y:c.y+(bottom?0:c.h)},e.target.position(),cropRatio);if(rect)setCropPreview({base:doc,rect});}} />;
            })}
          </>}
        </Group>
        {sel?.type==='text' && <Transformer name="text-selection-backing" ref={textFrameBacking} listening={false} resizeEnabled={false} rotateEnabled={false} ignoreStroke
          borderStroke={colors.black} borderStrokeWidth={3.5} keepRatio={false}/>}
        <Transformer name="selection-transformer" ref={transformer} resizeEnabled={!multi && (selectedImage!==null || !!sel && 'w' in sel)}
          rotateEnabled={!multi && selectedImage===null && !!sel && ['rect','rectFill','ellipse','text'].includes(sel.type)} rotationSnaps={ROTATION_SNAPS} rotationSnapTolerance={6} rotateAnchorOffset={ROTATE_OFFSET}
          ignoreStroke anchorSize={HANDLE_SIZE} anchorCornerRadius={HANDLE_RADIUS}
          borderStroke={sel?.type==='text'?textFrameColor:selColor} borderStrokeWidth={sel?.type==='text'?1.5:1}
          anchorStroke={colors.black} anchorStrokeWidth={HANDLE_STROKE}
          anchorFill={colors.white} keepRatio={false}
          anchorStyleFunc={(anchor)=>{anchor.shadowColor(HANDLE_SHADOW.color);anchor.shadowBlur(HANDLE_SHADOW.blur);anchor.shadowOffsetY(HANDLE_SHADOW.offsetY);anchor.shadowForStrokeEnabled(false);
            if(anchor.hasName('rotater'))anchor.cornerRadius(HANDLE_SIZE/2);}} />
      </Layer>
      {/* Guides de magnétisme et lasso de sélection (coordonnées écran). */}
      <Layer listening={false}>
        {guides.map((g,i)=><KLine key={i} points={g.axis==='x'?[g.at,g.from-8,g.at,g.to+8]:[g.from-8,g.at,g.to+8,g.at]} stroke={colors.pink||fallbacks.guide} strokeWidth={1} />)}
        {marquee&&<KRect x={Math.min(marquee.x,marquee.x+marquee.w)} y={Math.min(marquee.y,marquee.y+marquee.h)} width={Math.abs(marquee.w)} height={Math.abs(marquee.h)}
          fill={colors.selSoft} stroke={selColor} strokeWidth={1} dash={[4,3]} />}
      </Layer>
    </Stage>
  );
}
