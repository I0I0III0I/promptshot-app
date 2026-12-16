import type { IconName } from '../ds/components';
import type { Annotation } from './model/types';

/** Outils de la barre (ordre, libellés, icônes et touches du design « Annotate »). */
export type ToolId = 'select' | 'crop' | 'arrow' | 'line' | 'rect' | 'rectFill' | 'ellipse' | 'text' | 'counter' | 'pencil' | 'highlighter' | 'blur' | 'pixelate' | 'spotlight';
export interface ToolDef { id: ToolId; label: string; icon: IconName; key: string; sep: boolean }

export const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Sélection', icon: 'cursor', key: 'V', sep: false },
  { id: 'crop', label: 'Recadrer', icon: 'crop', key: 'C', sep: false },
  { id: 'arrow', label: 'Flèche', icon: 'arrow', key: 'A', sep: true },
  { id: 'line', label: 'Ligne', icon: 'line', key: 'L', sep: false },
  { id: 'rect', label: 'Rectangle', icon: 'rect', key: 'R', sep: false },
  { id: 'rectFill', label: 'Rectangle plein', icon: 'rectfill', key: 'F', sep: false },
  { id: 'ellipse', label: 'Ellipse', icon: 'ellipse', key: 'E', sep: false },
  { id: 'text', label: 'Texte', icon: 'text', key: 'T', sep: true },
  { id: 'counter', label: 'Compteur', icon: 'counter', key: 'N', sep: false },
  { id: 'pencil', label: 'Crayon', icon: 'pencil', key: 'P', sep: false },
  { id: 'highlighter', label: 'Surligneur', icon: 'highlighter', key: 'H', sep: false },
  { id: 'blur', label: 'Flou', icon: 'blur', key: 'B', sep: true },
  { id: 'pixelate', label: 'Pixeliser', icon: 'pixelate', key: 'X', sep: false },
  { id: 'spotlight', label: 'Projecteur', icon: 'spotlight', key: 'S', sep: false },
];

/** Outils livrés à ce stade (les autres arrivent un par un à l'étape 7). */
export const AVAILABLE = new Set<ToolId>(['select', 'crop', 'rect', 'rectFill', 'ellipse', 'line', 'arrow', 'text', 'counter', 'pencil', 'highlighter', 'spotlight', 'blur', 'pixelate']);

export function toolByKey(key: string): ToolDef | undefined {
  return TOOLS.find((t) => t.key === key.toUpperCase());
}

const NAMES: Record<Annotation['type'], string> = {
  rect: 'Rectangle', rectFill: 'Rectangle plein', ellipse: 'Ellipse', line: 'Ligne', arrow: 'Flèche',
  pencil: 'Crayon', highlighter: 'Surligneur', text: 'Texte', counter: 'Compteur', spotlight: 'Projecteur',
  blur: 'Flou', pixelate: 'Pixelisation',
};
const ICONS: Record<Annotation['type'], IconName> = {
  rect: 'rect', rectFill: 'rectfill', ellipse: 'ellipse', line: 'line', arrow: 'arrow', pencil: 'pencil',
  highlighter: 'highlighter', text: 'text', counter: 'counter', spotlight: 'spotlight', blur: 'blur', pixelate: 'pixelate',
};
export const annotationName = (a: Annotation) => NAMES[a.type];
export const annotationIcon = (a: Annotation) => ICONS[a.type];
