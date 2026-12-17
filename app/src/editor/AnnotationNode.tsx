import { memo, type MutableRefObject } from 'react';
import { Group, Rect as KRect, Shape as KShape } from 'react-konva';
import type Konva from 'konva';
import { IDENTITY, type Annotation } from './model/types';
import { annotationNodeMatrix } from './annotationTransform';
import { annotationBounds } from './annotationBounds';
import { arrowGeometry } from './arrowGeometry';
import { drawAnnotation, type LocalAnnotation } from './annotationDrawing';
import { smoothStroke } from './strokeGeometry';
import { decompose } from './view';
import type { ThemeColors } from './useThemeColors';

/** Gestionnaires de l'éditeur, à identité stable (useStableHandlers) pour que la mémoïsation tienne. */
export interface AnnotationHandlers {
  onDragStart(): void;
  /** Fin de déplacement : une entrée d'historique (le drapeau de glisser retombe d'abord). */
  onDragEnd(a: Annotation, node: Konva.Node): void;
  onTransformEnd(a: Annotation, node: Konva.Node): void;
  /** Aperçu composé en direct pendant le geste (effets raster). */
  onPrivacyGesture(a: Annotation, node: Konva.Node, resizing?: boolean): void;
}

export interface AnnotationNodeProps {
  annotation: Annotation;
  /** Tracé en cours : ni sélectionnable, ni déplaçable, absent de la table des nœuds. */
  draft?: boolean;
  /** Outil Recadrer actif (brouillon dessiné comme un cadre pointillé). */
  cropTool?: boolean;
  /** Peint par le compositeur : le nœud Konva ne sert plus qu'aux clics et aux gestes. */
  hit?: boolean;
  /** Annotation principale de la sélection (contour des zones de floutage). */
  selected?: boolean;
  zoom: number;
  docW: number;
  docH: number;
  colors: ThemeColors;
  handlers: AnnotationHandlers;
  nodes: MutableRefObject<Map<string, Konva.Node>>;
}

/**
 * Une annotation sur le canevas (React.memo) : re-rendue seulement quand ses propres données,
 * le zoom, le thème ou son état de sélection changent — pas à chaque mouvement de souris.
 */
export const AnnotationNode = memo(function AnnotationNode(props: AnnotationNodeProps) {
  const { annotation: a, hit, handlers } = props;
  const node = <AnnotationShape {...props} />;
  if (!hit) return node;
  return <Group opacity={0} onDragMove={(e) => handlers.onPrivacyGesture(a, e.target)} onTransform={(e) => handlers.onPrivacyGesture(a, e.target, true)}>
    {node}
  </Group>;
});

function AnnotationShape({ annotation: a, draft: isDraft = false, cropTool, selected, zoom: z, docW, docH, colors, handlers, nodes }: AnnotationNodeProps) {
  const selColor = colors.sel;
  if (isDraft && cropTool && 'w' in a) return <KRect x={a.x} y={a.y} width={a.w} height={a.h}
    stroke={selColor} strokeWidth={1/z} dash={[6/z,4/z]} listening={false} />;
  // Every visible annotation is painted by drawAnnotation, the painter the export
  // compositor uses: preview and PNG are the same pixels. hitFunc keeps the
  // previous hit regions (strokes with a screen-sized margin, filled boxes).
  const paint = (local: LocalAnnotation) => (ctx: Konva.Context) => drawAnnotation(ctx._context, local, colors.ink);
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
    onDragStart: handlers.onDragStart, onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => handlers.onDragEnd(a, e.target),
  };
  const onTransformEnd = (e: Konva.KonvaEventObject<Event>) => { handlers.onTransformEnd(a, e.target); };
  if (a.type === 'pencil' || a.type === 'highlighter') return <KShape {...decompose(a.transform)} {...common}
    stroke={a.color} strokeWidth={a.thickness} hitStrokeWidth={Math.max(a.thickness,12/z)} lineCap="round" lineJoin="round"
    sceneFunc={paint(a)}
    hitFunc={(ctx, shape) => { const pts = a.type === 'pencil' ? smoothStroke(a.points, a.smoothing) : a.points;
      if (!pts.length) return; ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); pts.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
      if (pts.length === 1) ctx.lineTo(pts[0].x + 0.01, pts[0].y); ctx.strokeShape(shape); }} />;
  if (a.type === 'counter') return <Group {...decompose(annotationNodeMatrix(a))} {...common}>
    <KShape annId={isDraft ? undefined : a.id} x={-a.radius} y={-a.radius} width={a.radius*2} height={a.radius*2} fill={a.color}
      sceneFunc={paint({ ...a, x: a.radius, y: a.radius })}
      hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.arc(a.radius, a.radius, a.radius, 0, Math.PI * 2); ctx.fillStrokeShape(shape); }} />
  </Group>;
  if (a.type === 'text') return <KShape {...decompose(annotationNodeMatrix(a))} {...common}
    width={a.w} height={a.h} fill={a.color}
    onTransformEnd={onTransformEnd}
    hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.rect(0, 0, a.w, a.h); ctx.fillStrokeShape(shape); }}
    sceneFunc={paint({ ...a, x: 0, y: 0 })} />;
  if (a.type === 'line' || a.type === 'arrow') return <KShape {...decompose(a.transform)} {...common}
    fill={a.color} stroke={a.color} lineCap="round" lineJoin="round" strokeWidth={a.type === 'arrow' ? arrowGeometry(a).strokeWidth : a.thickness}
    hitStrokeWidth={Math.max(a.thickness, 12 / z)}
    sceneFunc={paint(a)}
    hitFunc={(ctx, shape) => {
      const g = arrowGeometry(a);
      ctx.beginPath(); ctx.moveTo(g.points[0].x, g.points[0].y); g.points.slice(1).forEach(p => ctx.lineTo(p.x, p.y)); ctx.strokeShape(shape);
      if (g.outline.length) { ctx.beginPath(); ctx.moveTo(g.outline[0].x, g.outline[0].y); g.outline.slice(1).forEach(p => ctx.lineTo(p.x, p.y)); ctx.closePath(); ctx.fillShape(shape); }
      for (const h of g.heads) { ctx.beginPath(); ctx.moveTo(h.points[0].x, h.points[0].y); ctx.lineTo(h.points[1].x, h.points[1].y); ctx.lineTo(h.points[2].x, h.points[2].y); ctx.closePath(); ctx.fillShape(shape); }
    }} />;
  if (a.type === 'spotlight') return <KRect {...decompose(annotationNodeMatrix(a))}
    width={a.w} height={a.h} opacity={a.dimOpacity}
    ref={(n)=>{if(n&&!isDraft)nodes.current.set(a.id,n);}} annId={isDraft?undefined:a.id}
    draggable={!isDraft} listening={!isDraft} onDragStart={handlers.onDragStart}
    onDragEnd={(e)=>handlers.onDragEnd(a,e.target)}
    onTransformEnd={onTransformEnd}
    fill={colors.black}
    sceneFunc={(ctx)=>{const n=ctx._context;n.save();n.fillStyle=colors.black;
      n.beginPath();n.rect(-docW*3,-docH*3,docW*7,docH*7);n.rect(0,0,a.w,a.h);n.fill('evenodd');n.restore();}}
    hitFunc={(ctx,shape)=>{ctx.beginPath();ctx.rect(0,0,a.w,a.h);ctx.fillStrokeShape(shape);}} />;
  if (a.type === 'blur' || a.type === 'pixelate') return <KRect {...decompose(annotationNodeMatrix(a))}
    width={a.w} height={a.h}
    ref={(n)=>{if(n&&!isDraft)nodes.current.set(a.id,n);}} annId={isDraft?undefined:a.id}
    fill="transparent" stroke={isDraft||selected?selColor:undefined} strokeWidth={1/z}
    draggable={!isDraft} listening={!isDraft} onDragStart={handlers.onDragStart}
    onDragMove={(e)=>handlers.onPrivacyGesture(a,e.target)} onTransform={(e)=>handlers.onPrivacyGesture(a,e.target,true)}
    onDragEnd={(e)=>handlers.onDragEnd(a,e.target)}
    onTransformEnd={onTransformEnd} />;
  if (a.type !== 'rect' && a.type !== 'rectFill' && a.type !== 'ellipse') return null;
  return (
    <KShape {...decompose(annotationNodeMatrix(a))} {...common}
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
      onTransformEnd={onTransformEnd} />
  );
}
