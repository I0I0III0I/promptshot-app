// Inspecteur extensible (E7, E8, E9) : chaque réglage de style est une ligne déclarative.
// Ajouter un réglage d'annotation (ombre, contour…) = ajouter une entrée à STYLE_CONTROLS :
// l'éditeur l'affiche pour les types concernés, l'applique à toute la sélection en une seule
// entrée d'historique, et s'en sert comme valeur par défaut des prochains tracés.
import { RECT_RADIUS_MAX, type Annotation, type ArrowStyle } from './model/types';
import { hasShadow } from './annotationStyle';

export type StyleValue = number | string | boolean;
export type StyleTarget = Annotation['type'];

interface Base<V extends StyleValue> {
  /** Identifiant stable (clé des valeurs par défaut). */
  readonly id: string;
  readonly label: string;
  /** Types d'annotation (= outils de tracé) concernés. */
  readonly types: readonly StyleTarget[];
  readonly read: (a: Annotation) => V;
  readonly write: (a: Annotation, value: V) => Annotation;
  /** Valeur des prochains tracés tant que l'utilisateur ne l'a pas changée. */
  readonly fallback: V;
}
export interface SliderControl extends Base<number> {
  readonly kind: 'slider'; readonly min: number; readonly max: number; readonly step?: number;
  readonly format?: (v: number) => string;
}
export interface ToggleControl extends Base<boolean> { readonly kind: 'toggle' }
export interface ChoiceControl extends Base<string> {
  readonly kind: 'choice';
  readonly options: readonly { value: string; label: string; icon?: import('../ds/components').IconName }[];
}
export type StyleControl = SliderControl | ToggleControl | ChoiceControl;

const px = (v: number) => `${Math.round(v)} px`;
const has = <K extends string>(a: Annotation, key: K): a is Annotation & Record<K, number> => key in a;

export const STYLE_CONTROLS: readonly StyleControl[] = [
  {
    id: 'arrowStyle', kind: 'choice', label: 'Pointes', types: ['arrow'], fallback: 'standard',
    options: [{ value: 'standard', label: 'Simple' }, { value: 'double', label: 'Double' }],
    read: a => a.type === 'arrow' && a.style === 'double' ? 'double' : 'standard',
    write: (a, style) => a.type === 'arrow' ? { ...a, style: style as ArrowStyle, curved: a.style === 'curved' || a.curved === true, thickness: a.thickness * (a.style === 'thin' ? 0.5 : 1) } : a,
  },
  {
    id: 'thickness', kind: 'slider', label: 'Épaisseur', types: ['rect', 'ellipse', 'line', 'arrow', 'pencil'], min: 1, max: 32, fallback: 4, format: px,
    read: a => a.thickness, write: (a, thickness) => ({ ...a, thickness }),
  },
  {
    id: 'radius', kind: 'slider', label: 'Coins', types: ['rect', 'rectFill'], min: 0, max: RECT_RADIUS_MAX, fallback: 0, format: px,
    read: a => (a.type === 'rect' || a.type === 'rectFill') ? a.radius ?? 0 : 0,
    write: (a, radius) => (a.type === 'rect' || a.type === 'rectFill') ? { ...a, radius } : a,
  },
  {
    id: 'counterSize', kind: 'slider', label: 'Taille', types: ['counter'], min: 16, max: 160, step: 2, fallback: 48, format: px,
    read: a => a.type === 'counter' ? a.radius * 2 : 48, write: (a, d) => a.type === 'counter' ? { ...a, radius: d / 2 } : a,
  },
  {
    id: 'fontSize', kind: 'slider', label: 'Taille', types: ['text'], min: 8, max: 200, fallback: 32, format: px,
    read: a => a.type === 'text' ? a.fontSize : 32, write: (a, fontSize) => a.type === 'text' ? { ...a, fontSize } : a,
  },
  {
    id: 'dim', kind: 'slider', label: 'Voile', types: ['spotlight'], min: 10, max: 90, step: 5, fallback: 60, format: v => `${v} %`,
    read: a => a.type === 'spotlight' ? Math.round(a.dimOpacity * 100) : 60, write: (a, v) => a.type === 'spotlight' ? { ...a, dimOpacity: v / 100 } : a,
  },
  {
    id: 'blur', kind: 'slider', label: 'Intensité', types: ['blur'], min: 4, max: 64, fallback: 16, format: px,
    read: a => a.type === 'blur' ? a.radius : 16, write: (a, radius) => a.type === 'blur' ? { ...a, radius: Math.round(radius) } : a,
  },
  {
    id: 'blockSize', kind: 'slider', label: 'Blocs', types: ['pixelate'], min: 4, max: 64, fallback: 16, format: px,
    read: a => has(a, 'blockSize') ? a.blockSize : 16, write: (a, blockSize) => a.type === 'pixelate' ? { ...a, blockSize: Math.round(blockSize) } : a,
  },
  {
    id: 'blurMode', kind: 'choice', label: 'Mode', types: ['blur'], fallback: 'secure',
    options: [{ value: 'soft', label: 'Doux' }, { value: 'secure', label: 'Masquage sûr' }],
    read: a => a.type === 'blur' ? a.mode : 'secure', write: (a, mode) => a.type === 'blur' ? { ...a, mode: mode === 'soft' ? 'soft' : 'secure' } : a,
  },
  {
    id: 'shadow', kind: 'toggle', label: 'Ombre', types: ['rect', 'rectFill', 'ellipse', 'line', 'arrow', 'pencil', 'counter', 'text'], fallback: true,
    read: a => hasShadow(a), write: (a, shadow) => ({ ...a, shadow }),
  },
];

export function controlsFor(type: string | null | undefined, controls: readonly StyleControl[] = STYLE_CONTROLS): StyleControl[] {
  return type ? controls.filter(c => (c.types as readonly string[]).includes(type)) : [];
}

/** Réglages communs à toute une sélection (types mélangés : intersection). */
export function commonControls(types: readonly string[], controls: readonly StyleControl[] = STYLE_CONTROLS): StyleControl[] {
  if (!types.length) return [];
  return controls.filter(c => types.every(t => (c.types as readonly string[]).includes(t)));
}

/** Réglages affichés pour une sélection (E8/E9) : un seul type → tous ses réglages ; types
 * mélangés → réglages partagés par au moins deux des types (ombre, épaisseur…), jamais un
 * réglage propre à un seul type. */
export function selectionControls(types: readonly string[], controls: readonly StyleControl[] = STYLE_CONTROLS): StyleControl[] {
  if (types.length <= 1) return commonControls(types, controls);
  return controls.filter(c => types.filter(t => (c.types as readonly string[]).includes(t)).length >= 2);
}

/** Valeurs par défaut des prochains tracés, appliquées à l'annotation créée. */
export function applyDefaults<A extends Annotation>(a: A, defaults: Readonly<Record<string, StyleValue>>, controls: readonly StyleControl[] = STYLE_CONTROLS): A {
  let out: Annotation = a;
  for (const c of controlsFor(a.type, controls)) {
    const v = defaults[c.id];
    // Valeur jamais réglée : l'annotation garde sa forme d'origine (pas de champ ajouté au .pshot).
    if (v === undefined) continue;
    out = (c.write as (a: Annotation, v: StyleValue) => Annotation)(out, v);
  }
  return out as A;
}

/** Types sans couleur : la palette n'est pas proposée (E9). */
export const COLORLESS = new Set<string>(['crop', 'select', 'blur', 'pixelate', 'spotlight']);
