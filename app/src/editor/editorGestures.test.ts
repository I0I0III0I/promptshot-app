import { describe, expect, it } from 'vitest';
import { IDENTITY, type Annotation, type EditorDocument } from './model/types';
import { captureTitle, constrainPoint, friendlyError, intersects, pasteAnnotations, removeSelection, snapRect, translateSelection, visibleDocument } from './editorGestures';
import { applyDefaults, COLORLESS, commonControls, controlsFor, selectionControls, STYLE_CONTROLS, type StyleControl } from './inspector';

const base = { transform: IDENTITY, color: '#123456' as const, thickness: 2, opacity: 1 };
const rect = (id: string, x = 0, extra: Partial<Annotation> = {}): Annotation => ({ ...base, id, type: 'rect', x, y: 0, w: 10, h: 10, ...extra } as Annotation);
const counter = (id: string, number: number): Annotation => ({ ...base, id, type: 'counter', x: 0, y: 0, radius: 24, number });
const doc = (annotations: Annotation[]): EditorDocument => ({ w: 100, h: 100, image: { w: 100, h: 100, ref: 'original', transform: IDENTITY }, crop: null, annotations });

describe('gestes de l’éditeur (E6)', () => {
  it('Maj contraint au carré et aux angles de 45°', () => {
    expect(constrainPoint({ x: 0, y: 0 }, { x: 30, y: -10 }, 'box')).toEqual({ x: 30, y: -30 });
    const p = constrainPoint({ x: 0, y: 0 }, { x: 100, y: 10 }, 'angle');
    expect(p.y).toBeCloseTo(0); expect(p.x).toBeCloseTo(Math.hypot(100, 10));
    const d = constrainPoint({ x: 0, y: 0 }, { x: 50, y: 40 }, 'angle');
    expect(d.x).toBeCloseTo(d.y);
  });

  it('déplace la sélection sans toucher aux calques verrouillés, en une seule version', () => {
    const d = doc([rect('a'), rect('b', 20, { locked: true })]);
    const moved = translateSelection(d, new Set(['a', 'b']), 1, 10);
    const [a, b] = moved.annotations as Array<Annotation & { x: number }>;
    expect(a.transform[4]).toBe(1); expect(a.transform[5]).toBe(10);
    expect(b).toBe(d.annotations[1]);
    expect(translateSelection(d, new Set(), 1, 1)).toBe(d);
  });

  it('supprime plusieurs annotations et renumérote les compteurs', () => {
    const d = doc([counter('c1', 1), counter('c2', 2), counter('c3', 3)]);
    const next = removeSelection(d, new Set(['c1']));
    expect(next.annotations.map(a => a.type === 'counter' && a.number)).toEqual([1, 2]);
  });

  it('colle des copies décalées, déverrouillées, au premier plan, avec de nouveaux identifiants', () => {
    let n = 0;
    const d = doc([counter('c1', 1), rect('r', 0, { locked: true, hidden: true })]);
    const { doc: out, ids } = pasteAnnotations(d, [d.annotations[0], d.annotations[1]], 16, () => `n${++n}`);
    expect(ids).toEqual(['n1', 'n2']);
    expect(out.annotations).toHaveLength(4);
    const [copyCounter, copyRect] = out.annotations.slice(2);
    expect(copyCounter.type === 'counter' && copyCounter.number).toBe(2);
    expect(copyRect.locked).toBeUndefined(); expect(copyRect.hidden).toBeUndefined();
    expect(copyRect.transform[4]).toBe(16);
  });

  it('aimante les bords et centres et décrit les guides', () => {
    const snap = snapRect({ x: 103, y: 40, w: 20, h: 20 }, [{ x: 0, y: 0, w: 100, h: 30 }], 6);
    expect(snap.dx).toBe(-3); expect(snap.dy).toBe(0);
    expect(snap.guides).toEqual([{ axis: 'x', at: 100, from: 0, to: 60 }]);
    expect(snapRect({ x: 200, y: 200, w: 5, h: 5 }, [{ x: 0, y: 0, w: 10, h: 10 }], 6)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('lasso : intersection stricte', () => {
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true);
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBe(false);
  });

  it('les calques masqués ne sortent pas', () => {
    const d = doc([rect('a'), rect('b', 0, { hidden: true })]);
    expect(visibleDocument(d).annotations.map(a => a.id)).toEqual(['a']);
    const plain = doc([rect('a')]);
    expect(visibleDocument(plain)).toBe(plain);
  });
});

describe('textes lisibles (E11, X1)', () => {
  it('titre de capture sans horodatage brut', () => {
    const now = new Date(2026, 11, 16, 15, 0).getTime();
    expect(captureTitle(new Date(2026, 11, 16, 10, 42).getTime(), now)).toBe('Capture d’aujourd’hui, 10:42');
    expect(captureTitle(new Date(2026, 2, 3, 9, 5).getTime(), now)).toBe('Capture du 3 mars, 09:05');
  });

  it('remplace le jargon technique, garde les messages rédigés', () => {
    const fallback = 'Le projet n’a pas pu être ouvert.';
    expect(friendlyError(new Error('Écriture impossible : disque plein'), fallback)).toBe('Écriture impossible : disque plein.');
    expect(friendlyError('disque plein', fallback)).toBe('disque plein.');
    expect(friendlyError(new TypeError('Cannot read properties of undefined'), fallback)).toBe(fallback);
    expect(friendlyError('os error 112', fallback)).toBe(fallback);
    expect(friendlyError('Invalid .pshot: version 2', fallback)).toBe(fallback);
    expect(friendlyError('failed to open file', fallback)).toBe(fallback);
    expect(friendlyError({ code: 5 }, fallback)).toBe(fallback);
    expect(friendlyError('indisponible', fallback)).toBe(fallback);
    expect(friendlyError('x'.repeat(200), fallback)).toBe(fallback);
  });
});

describe('inspecteur extensible (E7, E9)', () => {
  it('ne propose que les réglages communs à toute la sélection', () => {
    expect(commonControls(['rect']).map(c => c.id)).toEqual(['thickness', 'radius', 'shadow']);
    expect(commonControls(['rect', 'arrow']).map(c => c.id)).toEqual(['thickness', 'shadow']);
    expect(commonControls(['rect', 'blur'])).toEqual([]);
    expect(commonControls([])).toEqual([]);
    expect(controlsFor('counter').map(c => c.id)).toEqual(['counterSize', 'shadow']);
  });

  it('E8/E9 : multi-sélection mélangée → réglages partagés, jamais vide pour des tracés', () => {
    expect(selectionControls(['arrow', 'line', 'pencil', 'highlighter']).map(c => c.id)).toEqual(['thickness', 'shadow']);
    expect(selectionControls(['arrow', 'rect']).map(c => c.id)).toEqual(['thickness', 'shadow']);
    expect(selectionControls(['text', 'counter']).map(c => c.id)).toEqual(['shadow']);
    expect(selectionControls(['arrow']).map(c => c.id)).toEqual(commonControls(['arrow']).map(c => c.id));
  });

  it('accepte des descripteurs ajoutés par un autre lot sans modifier l’éditeur', () => {
    const shadow: StyleControl = { id: 'shadow', kind: 'toggle', label: 'Ombre', types: ['rect'], fallback: false,
      read: (a: Annotation) => (a as { shadow?: boolean }).shadow ?? false, write: (a: Annotation, v: boolean) => ({ ...a, shadow: v }) as unknown as Annotation };
    const controls = [...STYLE_CONTROLS, shadow];
    expect(commonControls(['rect'], controls).map(c => c.id)).toContain('shadow');
    expect((applyDefaults(rect('a'), { shadow: true }, controls) as { shadow?: boolean }).shadow).toBe(true);
  });

  it('n’écrit que les valeurs réglées par l’utilisateur (pas de champ ajouté au .pshot)', () => {
    const a = rect('a');
    expect(applyDefaults(a, {})).toEqual(a);
    expect(applyDefaults(a, { radius: 8, thickness: 6 })).toMatchObject({ radius: 8, thickness: 6 });
  });

  it('pas de palette pour les outils sans couleur', () => {
    for (const t of ['crop', 'blur', 'pixelate', 'spotlight']) expect(COLORLESS.has(t)).toBe(true);
    expect(COLORLESS.has('arrow')).toBe(false);
  });
});
describe('X1 : jamais de chemin système, de jargon ni d’anglais à l’écran', () => {
  const fallback = 'Action impossible.';
  it.each([
    'Accès refusé : C:\\Users\\SYNTH\\Pictures\\x.png',
    'dossier \\\\serveur\\partage : refusé',
    'lecture /home/synth/x.png impossible',
    'WGC : identité indisponible',
    'Worker QR indisponible',
    'Dimensions must be positive integer physical pixels',
    'Crop must be inside the canvas',
  ])('%s → repli', raw => expect(friendlyError(new Error(raw), fallback)).toBe(fallback));
});
