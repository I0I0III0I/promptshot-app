import { useCallback, useMemo, useReducer, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createHistory, push, redo, undo, type History } from './model/history';
import type { Annotation, Background, EditorDocument, TextAnnotation } from './model/types';
import type { StyleControl, StyleValue } from './inspector';
import { visibleDocument } from './editorGestures';

export type HistoryAction =
  | { type: 'commit'; doc: EditorDocument }
  /** Remplace l'état présent sans nouvelle entrée (déplacements successifs aux flèches). */
  | { type: 'replace'; doc: EditorDocument }
  | { type: 'undo' } | { type: 'redo' };

export function historyReducer(h: History<EditorDocument> | null, a: HistoryAction | { type: 'init'; doc: EditorDocument }): History<EditorDocument> | null {
  if (a.type === 'init') return createHistory(a.doc);
  if (!h) return h;
  switch (a.type) {
    case 'commit': return push(h, a.doc);
    case 'replace': return h.past.length ? { ...h, present: a.doc, future: [] } : push(h, a.doc);
    case 'undo': return undo(h);
    case 'redo': return redo(h);
  }
}

/**
 * Session de geste : les couches d'aperçu posées sur le document courant pendant une
 * interaction, sans entrée d'historique. Chacune se rapporte au document sur lequel elle a
 * commencé (`base`) et s'efface d'elle-même si ce document n'est plus le présent.
 */
export interface GestureSession {
  /** Image déplacée ou transformée sur le canevas. */
  liveImage: { base: EditorDocument; doc: EditorDocument } | null;
  /** Marges / ombre essayées dans le panneau Arrière-plan. */
  marginPreview: { base: EditorDocument; background: Background; presentationShadow?: boolean } | null;
  /** Annotation déplacée en direct (floutage, pixellisation, poignées de flèche). */
  livePrivacy: Annotation | null;
  /** Curseur de l'inspecteur en cours de glisser. */
  styleDraft: { control: StyleControl; value: StyleValue } | null;
  /** E2 : texte en cours de saisie sur l'image (une seule entrée d'historique à la fin). */
  textEdit: { id: string; draft: TextAnnotation; created: boolean; auto: boolean } | null;
}
const EMPTY_SESSION: GestureSession = { liveImage: null, marginPreview: null, livePrivacy: null, styleDraft: null, textEdit: null };

/** Document affiché : le présent de l'historique, couches de la session de geste appliquées, calques masqués retirés. */
export function previewDocument(doc: EditorDocument | null, session: GestureSession, selection: readonly string[]): EditorDocument | null {
  const { liveImage, marginPreview, livePrivacy, styleDraft, textEdit } = session;
  const imageDoc = liveImage?.base === doc ? liveImage.doc : doc;
  const marginDoc = marginPreview?.base === doc && imageDoc ? { ...imageDoc, background: marginPreview.background, presentationShadow: marginPreview.presentationShadow ?? imageDoc.presentationShadow } : imageDoc;
  const privacyDoc = marginDoc && livePrivacy ? { ...marginDoc, annotations: marginDoc.annotations.map(a => a.id === livePrivacy.id ? livePrivacy : a) } : marginDoc;
  const styledPreview = privacyDoc && styleDraft && selection.length ? { ...privacyDoc, annotations: privacyDoc.annotations.map(a => selection.includes(a.id) && (styleDraft.control.types as readonly string[]).includes(a.type) ? (styleDraft.control.write as (a: Annotation, v: StyleValue) => Annotation)(a, styleDraft.value) : a) } : privacyDoc;
  const editDoc = styledPreview && textEdit ? { ...styledPreview, annotations: textEdit.created ? [...styledPreview.annotations, textEdit.draft] : styledPreview.annotations.map(a => a.id === textEdit.id ? textEdit.draft : a) } : styledPreview;
  // Calques masqués : ni affichés, ni exportés, ni reconnus.
  return editDoc ? visibleDocument(editDoc) : editDoc;
}

/**
 * Document de l'éditeur : historique (annuler / rétablir), session de geste et document
 * d'aperçu dérivé, recalculé seulement quand l'une de ses entrées change.
 */
export function useEditorDocument(selection: readonly string[]) {
  const [hist, dispatch] = useReducer(historyReducer, null);
  const doc = hist?.present ?? null;
  // Document courant pour les gestionnaires asynchrones (après un await, l'historique a pu avancer).
  const latestDoc = useRef(doc); latestDoc.current = doc;
  const [session, setSession] = useState<GestureSession>(EMPTY_SESSION);
  // Un setter par couche, à identité stable ; une valeur inchangée ne provoque aucun rendu.
  const setters = useMemo(() => {
    const field = <K extends keyof GestureSession>(key: K): Dispatch<SetStateAction<GestureSession[K]>> => value => setSession(s => {
      const next = typeof value === 'function' ? (value as (prev: GestureSession[K]) => GestureSession[K])(s[key]) : value;
      return Object.is(next, s[key]) ? s : { ...s, [key]: next };
    });
    return { setLiveImage: field('liveImage'), setMarginPreview: field('marginPreview'), setLivePrivacy: field('livePrivacy'), setStyleDraft: field('styleDraft'), setTextEdit: field('textEdit') };
  }, []);
  const previewDoc = useMemo(() => previewDocument(doc, session, selection), [doc, session, selection]);
  const commit = useCallback((d: EditorDocument) => dispatch({ type: 'commit', doc: d }), []);
  return { hist, doc, latestDoc, dispatch, commit, session, setters, previewDoc };
}
