// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocument } from './model/ops';
import { IDENTITY, type Annotation, type EditorDocument, type TextAnnotation } from './model/types';
import { historyReducer, previewDocument, type GestureSession } from './useEditorDocument';
import { lastRasterIndex, rasterAnnotationsOf } from './usePreviewComposite';
import { handleEditorKey, type EditorShortcuts } from './useEditorShortcuts';
import { useFrameBatch, type FrameBatch } from './editorHooks';

/** Axes 5 et 6 de l'audit : modules extraits d'Editor.tsx, vérifiés hors du composant. */
const rect = (id: string, extra: Partial<Annotation> = {}) => ({ id, type: 'rect', transform: IDENTITY, color: '#FF0000', thickness: 4, opacity: 1, x: 0, y: 0, w: 10, h: 10, ...extra }) as Annotation;
const blur = (id: string) => ({ id, type: 'blur', transform: IDENTITY, color: '#FF0000', thickness: 4, opacity: 1, x: 0, y: 0, w: 10, h: 10, radius: 16, mode: 'secure' }) as Annotation;
const base = (annotations: Annotation[]): EditorDocument => ({ ...createDocument({ w: 100, h: 50, ref: 'capture:1' }), annotations });
const idle: GestureSession = { liveImage: null, marginPreview: null, livePrivacy: null, styleDraft: null, textEdit: null };

describe('historique et session de geste', () => {
  it('le réducteur garde la sémantique commit / replace / undo / redo', () => {
    const a = base([]), b = base([rect('r')]), c = base([rect('r', { x: 5 } as Partial<Annotation>)]);
    let h = historyReducer(null, { type: 'init', doc: a });
    h = historyReducer(h, { type: 'commit', doc: b });
    h = historyReducer(h, { type: 'replace', doc: c });
    expect(h!.present).toBe(c); expect(h!.past).toEqual([a]);
    h = historyReducer(h, { type: 'undo' }); expect(h!.present).toBe(a);
    h = historyReducer(h, { type: 'redo' }); expect(h!.present).toBe(c);
    expect(historyReducer(null, { type: 'undo' })).toBeNull();
  });

  it('sans couche active, le document affiché est le présent lui-même', () => {
    const doc = base([rect('r')]);
    expect(previewDocument(doc, idle, [])).toBe(doc);
    expect(previewDocument(null, idle, [])).toBeNull();
  });

  it('les couches s’appliquent dans l’ordre et ignorent un document dépassé', () => {
    const doc = base([rect('r'), blur('b'), rect('h', { hidden: true } as Partial<Annotation>)]);
    const moved = { ...blur('b'), x: 30 } as Annotation;
    const text: TextAnnotation = { id: 't', type: 'text', transform: IDENTITY, color: '#FF0000', thickness: 4, opacity: 1, x: 0, y: 0, w: 20, h: 20, text: 'A', style: 'plain', fontSize: 16, fontFamily: 'Geist Variable', align: 'left' };
    const stale = base([]);
    const out = previewDocument(doc, { ...idle, livePrivacy: moved, textEdit: { id: 't', draft: text, created: true, auto: false }, liveImage: { base: stale, doc: stale } }, [])!;
    expect(out.annotations.map(a => a.id)).toEqual(['r', 'b', 't']);
    expect(out.annotations[1]).toBe(moved);
    expect(out.annotations[0]).toBe(doc.annotations[0]);
  });

  it('l’aperçu composé couvre jusqu’au dernier effet raster, pastille en cours comprise', () => {
    const doc = base([rect('a'), blur('b'), rect('c')]);
    expect(lastRasterIndex(rasterAnnotationsOf(doc, null))).toBe(1);
    expect(lastRasterIndex(rasterAnnotationsOf(base([rect('a')]), null))).toBe(-1);
    const counter = { id: 'draft', type: 'counter', transform: IDENTITY, color: '#FF0000', thickness: 4, opacity: 1, x: 1, y: 1, radius: 24, number: 1 } as Annotation;
    expect(lastRasterIndex(rasterAnnotationsOf(doc, counter))).toBe(3);
    expect(rasterAnnotationsOf(doc, rect('draft'))).toHaveLength(3);
  });
});

describe('raccourcis clavier', () => {
  const shortcuts = (over: Partial<EditorShortcuts> = {}): EditorShortcuts => ({
    closePromptOpen: () => false, projectMenu: false, closeProjectMenu: vi.fn(), recognition: false, closeRecognition: vi.fn(),
    backgroundOpen: false, closeBackground: vi.fn(), loadError: false, save: vi.fn(), open: vi.fn(), textEditing: false,
    holdSpace: vi.fn(), releaseSpace: vi.fn(), undo: vi.fn(), redo: vi.fn(), zoom: vi.fn(), resetView: vi.fn(), selectAll: vi.fn(),
    copy: vi.fn(), canPaste: () => false, paste: vi.fn(), duplicate: vi.fn(), hasSelectedAnnotations: false, deleteSelection: vi.fn(),
    nudge: vi.fn(), confirmCrop: null, editSelectedText: null, escape: vi.fn(), chooseToolFromKey: vi.fn(), ...over,
  });
  const press = (s: EditorShortcuts, init: KeyboardEventInit, target: EventTarget = document.body) => {
    const e = new KeyboardEvent('keydown', { cancelable: true, ...init });
    Object.defineProperty(e, 'target', { value: target });
    handleEditorKey(e, s); return e;
  };
  it('chaque touche déclenche sa seule action', () => {
    const s = shortcuts({ hasSelectedAnnotations: true });
    expect(press(s, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(true); expect(s.undo).toHaveBeenCalledOnce();
    press(s, { key: 'z', ctrlKey: true, shiftKey: true }); expect(s.redo).toHaveBeenCalledOnce();
    press(s, { key: 'ArrowLeft', shiftKey: true }); expect(s.nudge).toHaveBeenCalledWith(-10, 0);
    press(s, { key: 's', ctrlKey: true, altKey: true }); expect(s.save).toHaveBeenCalledWith(true);
    press(s, { key: 'r' }); expect(s.chooseToolFromKey).toHaveBeenCalledWith('rect');
    press(s, { key: 'Escape' }); expect(s.escape).toHaveBeenCalledOnce();
  });
  it('un champ de saisie, la saisie de texte ou le dialogue de fermeture gardent le clavier', () => {
    const input = document.createElement('input');
    const s = shortcuts();
    press(s, { key: 'z', ctrlKey: true }, input); expect(s.undo).not.toHaveBeenCalled();
    press(shortcuts({ textEditing: true, undo: s.undo }), { key: 'z', ctrlKey: true }); expect(s.undo).not.toHaveBeenCalled();
    const closing = shortcuts({ closePromptOpen: () => true });
    press(closing, { key: 'Escape' }); expect(closing.escape).not.toHaveBeenCalled();
    const recognition = shortcuts({ recognition: true });
    press(recognition, { key: 'r' }); expect(recognition.chooseToolFromKey).not.toHaveBeenCalled();
  });
});

describe('regroupement par image des mouvements', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('un seul job par canal et par image, flush et annulation, image annulée au démontage', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const frames = new Map<number, FrameRequestCallback>(); let next = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++next, cb); return next; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
    let batch!: FrameBatch;
    const Probe = () => { batch = useFrameBatch(); return null; };
    const host = document.createElement('div'); const root = createRoot(host);
    await act(async () => root.render(<Probe />));
    const ran: string[] = [];
    batch.schedule('draft', () => ran.push('draft-1')); batch.schedule('draft', () => ran.push('draft-2')); batch.schedule('pan', () => ran.push('pan'));
    expect(frames.size).toBe(1);
    [...frames.values()][0](0); frames.clear();
    expect(ran).toEqual(['draft-2', 'pan']);
    batch.schedule('pan', () => ran.push('pan-final')); batch.flush('pan');
    expect(ran.at(-1)).toBe('pan-final'); expect(frames.size).toBe(0);
    batch.schedule('draft', () => ran.push('late')); batch.cancel('draft');
    expect(frames.size).toBe(0);
    batch.schedule('guides', () => ran.push('guides'));
    await act(async () => root.unmount());
    expect(frames.size).toBe(0); expect(ran).not.toContain('guides'); expect(ran).not.toContain('late');
  });
});
