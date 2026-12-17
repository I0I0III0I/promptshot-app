import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getSettings as readEditorDefaults } from '../settings/api';
import type { OcrLanguageSetting } from '../settings/model';
import { call, exportPixels, reported } from '../ipc';
import type { useOptionalToast } from '../ds/components';
import { createDocument, updateAnnotation } from './model/ops';
import { parse, serialize, type PshotFile } from './model/pshot';
import type { Background, EditorDocument, Matrix, Rect, TextStyle } from './model/types';
import { createWorkspace, workspaceBounds, workspaceDocumentForSave, addWorkspaceImages } from './workspace';
import { exportWorkspaceRaster } from './workspaceExport';
import { readDroppedImages } from './imageDrop';
import { readBackgroundAsset } from './backgroundAsset';
import { DEFAULT_BACKGROUND } from './BackgroundPanel';
import { initialBackground } from './defaultBackground';
import { FONT_CHOICES, LocalFonts, missingLocalFonts } from './localFonts';
import { friendlyError, visibleDocument } from './editorGestures';
import type { CloseChoice } from './ConfirmClose';
import type { OpeningTrace } from './openingTrace';
import type { CaptureInfo, ProjectAssignment } from './editorIpc';
import type { HistoryAction } from './useEditorDocument';
import { startupMarks } from './editorInstrumentation';
import { useLatest } from './editorHooks';

type Toast = NonNullable<ReturnType<typeof useOptionalToast>>;
/** Message éphémère (toast) ; sans toast monté, rien n'est affiché. */
export type Notify = (text: string, opts?: Parameters<Toast['show']>[1]) => void;

export interface EditorIOOptions {
  id: number;
  project?: ProjectAssignment;
  openingTrace?: OpeningTrace;
  doc: EditorDocument | null;
  latestDoc: MutableRefObject<EditorDocument | null>;
  dispatch: Dispatch<HistoryAction | { type: 'init'; doc: EditorDocument }>;
  commit: (d: EditorDocument) => void;
  /** Largeur de la zone de canevas (la fenêtre n'est montrée qu'une fois l'image dessinée). */
  viewWidth: number;
  /** Cadre affiché : les images déposées se rangent à sa droite. */
  frame: Rect;
  setCameraFrame: (frame: Rect) => void;
  setOcrLanguage: (language: OcrLanguageSetting) => void;
  notify: Notify;
  /** Confirmation par toast disponible (le pied de page ne la répète pas). */
  hasToast: boolean;
  ink: { light: string; dark: string };
  root: RefObject<HTMLElement>;
  /** Animation de sortie de la fenêtre, attendue avant la fermeture. */
  animateClose: () => Promise<void>;
  /** Un tracé ou un glisser est en cours sur le canevas. */
  gestureBusy: () => boolean;
  /** Révision des imports d'actifs (fond) : un import dépassé est ignoré. */
  assetEpoch: MutableRefObject<number>;
  changeBackground: (background: Background | undefined, shadow?: boolean) => void;
  localFonts: MutableRefObject<LocalFonts | undefined>;
  selected: string | null;
  textStyle: TextStyle;
  setTextStyle: (style: TextStyle) => void;
  setTextFontFamily: (family: string) => void;
  setFontChoices: Dispatch<SetStateAction<typeof FONT_CHOICES>>;
}

/**
 * Entrées / sorties de l'éditeur : chargement d'une capture ou d'un projet, signal « prête »,
 * enregistrement du projet, sortie de l'image (copier, enregistrer, glisser), imports (images,
 * fond, police) et fermeture protégée. Une seule opération longue à la fois.
 */
export function useEditorIO(o: EditorIOOptions) {
  const { id, project, latestDoc, dispatch, commit, notify } = o;
  const [info, setInfo] = useState<CaptureInfo | null>(null);
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [projectPath, setProjectPath] = useState(project?.path ?? '');
  const [projectStatus, setProjectStatus] = useState('');
  const [imageError, setImageError] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [fontBusy, setFontBusy] = useState(false);
  const [closePrompt, setClosePrompt] = useState(false);
  const sourceCanvases = useRef(new Map<string, HTMLCanvasElement>());
  const original = useRef<PshotFile['image'] | null>(null);
  const savedDoc = useRef<EditorDocument | null>(null);
  // E5 : état d'ouverture d'une capture. Tant que le document y est identique, rien n'est « modifié ».
  const pristine = useRef<EditorDocument | null>(null);
  const saving = useRef(false);
  const exporting = useRef(false);
  const importing = useRef(false);
  const mounted = useRef(true);
  const closeAnswer = useRef<((choice: CloseChoice) => void) | null>(null);
  const closing = useRef(false), allowClose = useRef(false);
  const marks = useRef<Record<string, number>>({ ...startupMarks, script: performance.now(), editor_render: performance.now() });
  // Trace d'ouverture et capture du dernier rendu, relues par les effets sans les relancer.
  const trace = useLatest(o.openingTrace);
  const currentId = useLatest(id);
  const initialTrace = useRef(o.openingTrace);
  // Destinataires du chargement : relus à la fin du chargement, sans le relancer.
  const loaded = useLatest({ setCameraFrame: o.setCameraFrame, setOcrLanguage: o.setOcrLanguage });
  const win = getCurrentWindow();

  useEffect(() => { const disposeTrace = initialTrace.current; mounted.current = true; return () => { mounted.current = false; disposeTrace?.dispose(); }; }, []);
  useEffect(() => () => closeAnswer.current?.('cancel'), []);
  useLayoutEffect(() => {
    const openingTrace = o.openingTrace;
    if (!openingTrace) return;
    if (!openingTrace.isCurrent(id)) { openingTrace.dispose(); return; }
    openingTrace.mark('initial_layout_commit');
    if (img && o.doc) openingTrace.mark('source_layout_commit');
  }, [o.openingTrace, id, img, o.doc]);

  // Chargement : infos + image d'origine (PNG plein format).
  useEffect(() => {
    let disposed = false;
    const openingTrace = trace.current?.isCurrent(id) ? trace.current : undefined;
    openingTrace?.mark('load_effect');
    // Canvas text does not itself await CSS font loading. Admit both local faces
    // before the document's first paint, so display and export use the same face.
    const fontsReady = Promise.all(['Geist Variable', 'Geist Mono Variable'].map(family => document.fonts?.load(`16px "${family}"`)));
    if (project) {
      void (async () => {
        try {
          // Native IO checks encoded dimensions before any raster decode.
          const file = parse(project.json);
          const decode = async (ref: string, w: number, h: number) => {
            const im = new Image(); im.src = ref; await im.decode();
            if (im.naturalWidth !== w || im.naturalHeight !== h) throw new Error('Dimensions source incohérentes');
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const ctx = c.getContext('2d'); if (!ctx) throw new Error('Canevas indisponible'); ctx.drawImage(im, 0, 0); return c;
          };
          const image = await decode(`data:image/png;base64,${file.image.png}`, file.image.w, file.image.h);
          const sources = new Map<string, HTMLCanvasElement>();
          for (const s of file.document.sources ?? []) sources.set(s.ref, await decode(s.ref, s.w, s.h));
          const fill = file.document.background?.fill;
          if (fill?.type === 'image' && !sources.has(fill.ref)) sources.set(fill.ref, await decode(fill.ref, fill.w, fill.h));
          if (disposed) return;
          await fontsReady;
          if (disposed) return;
          await call('project_accept');
          if (disposed) return;
          original.current = file.image; savedDoc.current = file.document; sourceCanvases.current = sources;
          loaded.current.setCameraFrame(file.document.crop ?? workspaceBounds(createWorkspace(file.document))); setImg(image); dispatch({ type: 'init', doc: file.document }); setProjectStatus(`Projet ouvert : ${project.path}`);
        } catch (e) { if (!disposed) { setLoadError(friendlyError(e, 'Ce projet est illisible ou provient d’une version plus récente de PromptShot.')); void call('project_reject'); void call('editor_ready', {}); } }
      })();
      return () => { disposed = true; };
    }
    // Infos et image demandées en parallèle ; l'image est décodée avant d'être montrée.
    const im = new window.Image();
    im.crossOrigin = 'anonymous';
    marks.current.image_request = performance.now();
    im.src = `http://quick.localhost/${id}/full`;
    openingTrace?.mark('image_src_assigned');
    openingTrace?.mark('decode_called');
    const decoded = im.decode().then(() => {
      if (!disposed) openingTrace?.mark('decode_resolved');
      marks.current.image = performance.now(); marks.current.decoded_width = im.naturalWidth; marks.current.decoded_height = im.naturalHeight;
    });
    marks.current.info_request = performance.now();
    const infoPromise = call('quick_info', { id }).then(i => { marks.current.info_received = performance.now(); return i; });
    // Réglages > Arrière-plan : relus à chaque nouvelle capture (fenêtre réutilisée), jamais pour un projet.
    // Réglages illisibles : la capture s'ouvre quand même, sans fond par défaut (erreur journalisée).
    const preferences = readEditorDefaults().catch(e => { reported('éditeur : réglages à l’ouverture')(e); return null; });
    Promise.all([infoPromise, decoded, fontsReady, preferences]).then(([i, , , prefs]) => {
      if (disposed) return;
      if (!i) { setLoadError('La capture a expiré ou n’est plus disponible.'); void call('editor_ready', {}); return; }
      marks.current.info = performance.now();
      setInfo(i);
      // Même source Canvas pour l'affichage et les effets : évite le changement
      // de rééchantillonnage GPU de l'élément Image après sa première lecture raster.
      marks.current.source_canvas_begin = performance.now();
      openingTrace?.mark('source_canvas_begin');
      const source = document.createElement('canvas'); source.width = i.w; source.height = i.h;
      source.getContext('2d')!.drawImage(im, 0, 0); marks.current.source_canvas_done = performance.now(); setImg(source);
      openingTrace?.mark('source_canvas_done');

      if (prefs) loaded.current.setOcrLanguage(prefs.ocrLanguage);
      const created = { ...createDocument({ w: i.w, h: i.h, ref: `capture:${i.id}` }), ...(typeof i.presentationShadow === 'boolean' ? { presentationShadow: i.presentationShadow } : {}) };
      // Fond par défaut : fait partie de l'état initial (pas une modification à enregistrer ni à annuler).
      const background = prefs ? initialBackground(created, prefs) : undefined;
      const initial = background ? { ...created, background } : created;
      pristine.current = initial;
      dispatch({ type: 'init', doc: initial });
    }).catch(e => { if (!disposed) { setLoadError(friendlyError(e, 'La capture a expiré ou n’est plus disponible.')); void call('editor_ready', {}); } });
    return () => { disposed = true; };
    // Rechargé seulement pour une autre capture ou un autre projet (les autres entrées sont stables).
  }, [id, project, trace, loaded, dispatch]);

  // Fenêtre montrée seulement quand l'image est dessinée (deux images plus tard).
  const shown = useRef(false);
  const readyFrames = useRef<number[]>([]);
  useEffect(() => () => { readyFrames.current.forEach(cancelAnimationFrame); readyFrames.current = []; }, []);
  const hasDoc = !!o.doc;
  useEffect(() => {
    if (!img || !hasDoc || !o.viewWidth || shown.current) return;
    shown.current = true;
    const shownId = currentId.current;
    const openingTrace = trace.current?.isCurrent(shownId) ? trace.current : undefined;
    openingTrace?.mark('ready_effect');
    marks.current.ready_effect = performance.now(); marks.current.page_hidden = document.hidden ? 1 : 0;
    readyFrames.current.push(requestAnimationFrame(() => {
      openingTrace?.mark('raf_1');
      marks.current.raf_1 = performance.now();
      readyFrames.current.push(requestAnimationFrame(() => {
        openingTrace?.mark('raf_2');
        marks.current.painted = performance.now();
        void call('editor_ready', { marks: marks.current, ...(openingTrace ? { openingTrace: openingTrace.snapshot(shownId) } : {}) });
      }));
    }));
  }, [img, hasDoc, o.viewWidth, currentId, trace]);

  const busyMessage = () => setImageError('Attendez la fin de l’opération en cours');
  const saveProject = async (saveAs = false): Promise<boolean> => {
    if (saving.current || importing.current || exporting.current) { busyMessage(); return false; }
    if (!latestDoc.current) return false;
    saving.current = true; setImageError(''); setProjectStatus('Enregistrement…');
    try {
      if (!original.current) {
        // Immutable native snapshot bytes, never Canvas.toDataURL/composite.
        const png = await call('project_original');
        const d = latestDoc.current!; original.current = { w: d.image.w, h: d.image.h, png };
      }
      const d = latestDoc.current!;
      const json = serialize({ format: 'pshot', version: 1, image: original.current, document: d });
      const path = await call('project_save', { json, saveAs });
      if (!path) { setProjectStatus('Enregistrement annulé'); return false; }
      savedDoc.current = d; setProjectPath(path); setProjectStatus(`Projet enregistré : ${path}`); notify('Projet enregistré'); return true;
    } catch (e) { const m = friendlyError(e, 'Le projet n’a pas pu être enregistré.'); setImageError(m); setProjectStatus('Échec de l’enregistrement'); notify(m, { tone: 'danger' }); return false; }
    finally { saving.current = false; }
  };
  const output = async (action: 'copy' | 'save' | 'drag') => {
    if (exporting.current || importing.current || saving.current || o.gestureBusy()) { busyMessage(); return; }
    const current = latestDoc.current;
    if (!current || !img) { setImageError('Image de sortie indisponible'); return; }
    // Model is immutable: freeze identity, loaded source map and DS colors BEFORE any await.
    const sources = new Map(sourceCanvases.current), source = img;
    const colors = { light: o.ink.light, dark: o.ink.dark };
    exporting.current = true; setImageError(''); setProjectStatus('Préparation de la sortie…');
    try {
      if (missingLocalFonts(current.annotations, new Set(o.localFonts.current?.choices.map(f => f.family))).length) throw Error('Police locale manquante : réimportez le même fichier avant l’export.');
      await document.fonts?.ready;
      if (!mounted.current) return;
      const raster = exportWorkspaceRaster(createWorkspace(visibleDocument(current)), source, colors, ref => sources.get(ref));
      const result = await exportPixels({ action, w: raster.w, h: raster.h }, raster.rgba);
      if (!mounted.current) return;
      // Avec le toast, le pied de page ne répète pas la confirmation (sans toast : statut accessible).
      if (o.hasToast && (result.status === 'copied' || result.status === 'saved')) setProjectStatus('');
      else setProjectStatus(result.status === 'saved' ? `PNG enregistré : ${result.path}` : result.status === 'copied' ? 'Image copiée' : result.status === 'dropped' ? 'Image déposée' : 'Sortie annulée');
      if (result.status === 'copied') notify('Image copiée dans le presse-papiers');
      else if (result.status === 'saved') notify(`Image enregistrée · ${result.path?.split(/[\\/]/).at(-1) ?? 'PNG'}`);
      return result.status;
    } catch (e) { if (mounted.current) { const m = friendlyError(e, 'L’image n’a pas pu être préparée. Réessayez.'); setImageError(m); setProjectStatus('Échec de la sortie'); notify(m, { tone: 'danger', duration: 6000 }); } }
    finally { exporting.current = false; }
  };
  // Opening creates another editor in the native project route, never replaces this work.
  const openProject = async () => { try { setImageError(''); const opened = await call('project_open'); if (!opened) setProjectStatus('Ouverture annulée'); } catch (e) { setImageError(friendlyError(e, 'Ce projet n’a pas pu être ouvert.')); } };

  const answerClose = (choice: CloseChoice) => { setClosePrompt(false); const resolve = closeAnswer.current; closeAnswer.current = null; resolve?.(choice); };
  const requestClose = async () => {
    if (closing.current) return; closing.current = true;
    try {
      if (importing.current || saving.current || exporting.current) { busyMessage(); return; }
      if (latestDoc.current && latestDoc.current !== savedDoc.current && latestDoc.current !== pristine.current) {
        const choice = await new Promise<CloseChoice>(resolve => { closeAnswer.current = resolve; setClosePrompt(true); });
        if (choice !== 'save' && choice !== 'discard') return;
        if (choice === 'save' && (!await saveProject() || latestDoc.current !== savedDoc.current)) return;
      }
      await o.animateClose();
      allowClose.current = true; await win.close();
    } catch (e) { allowClose.current = false; o.root.current?.classList.remove('ps-anim-pop-out'); setImageError(friendlyError(e, 'La fenêtre n’a pas pu être fermée.')); }
    finally { closing.current = false; }
  };
  const closeHandler = useLatest(requestClose);
  useEffect(() => {
    let disposed = false; let stop: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested?.(e => { if (!allowClose.current) { e.preventDefault(); void closeHandler.current(); } }).then(s => { if (disposed) s(); else stop = s; });
    return () => { disposed = true; stop?.(); };
  }, [closeHandler]);

  const dropImages = async (files: File[]) => {
    if (importing.current || exporting.current || !latestDoc.current) { busyMessage(); return; }
    importing.current = true; setImportBusy(true); setImageError('');
    try {
      const loaded = await readDroppedImages(files);
      if (!mounted.current || !latestDoc.current) return;
      // Read the latest history AFTER decode: edits/undo during import must not be lost.
      const held = latestDoc.current;
      const placed = loaded.map((s, i) => ({ ...s.image, transform: [1, 0, 0, 1, o.frame.x + o.frame.w + i * 24, o.frame.y + i * 24] as Matrix }));
      const next = workspaceDocumentForSave(addWorkspaceImages(createWorkspace(held), placed));
      loaded.forEach(s => sourceCanvases.current.set(s.image.ref, s.canvas));
      commit(next);
    } catch (error) { if (mounted.current) setImageError(friendlyError(error, 'Image non importée : formats acceptés PNG, JPEG et WebP.')); }
    finally { importing.current = false; if (mounted.current) setImportBusy(false); }
  };
  const importBackground = async (file: File) => {
    if (importing.current || saving.current || exporting.current || !latestDoc.current) return;
    const held = latestDoc.current, ticket = ++o.assetEpoch.current;
    importing.current = true; setImportBusy(true); setImageError('');
    try {
      const resident = held.image.w * held.image.h + Array.from(sourceCanvases.current.values()).reduce((n, c) => n + c.width * c.height, 0);
      const encoded = Array.from(sourceCanvases.current.keys()).reduce((n, ref) => n + ref.length, 0);
      const asset = await readBackgroundAsset(file, resident, encoded, sourceCanvases.current.size);
      if (!mounted.current || latestDoc.current !== held || ticket !== o.assetEpoch.current) return;
      sourceCanvases.current.set(asset.fill.ref, asset.canvas);
      o.changeBackground({ ...held.background ?? DEFAULT_BACKGROUND, fill: asset.fill });
    } catch { if (mounted.current && latestDoc.current === held && ticket === o.assetEpoch.current) setImageError('Import PNG impossible : image trop lourde ou illisible (16 Mo et 16 mégapixels au maximum).'); }
    finally { importing.current = false; if (mounted.current) setImportBusy(false); }
  };
  const importFont = async (file: File) => {
    if (importing.current || saving.current || exporting.current) return;
    importing.current = true; setFontBusy(true); setImageError('');
    try {
      const held = latestDoc.current, heldSelected = o.selected;
      o.localFonts.current ??= new LocalFonts();
      const asset = await o.localFonts.current.import(file); if (!mounted.current) return;
      o.setFontChoices([...FONT_CHOICES, ...o.localFonts.current.choices]); o.setTextFontFamily(asset.family);
      const d = latestDoc.current, a = d === held ? d?.annotations.find(a => a.id === heldSelected) : undefined;
      if (d && a?.type === 'text') commit(updateAnnotation(d, a.id, { ...a, fontFamily: asset.family, style: a.style === 'mono' ? 'plain' : a.style }));
      if (o.textStyle === 'mono') o.setTextStyle('plain');
      setProjectStatus('Police importée pour cette session'); notify('Police importée pour cette session · elle n’est pas enregistrée dans le projet');
    } catch (e) { if (mounted.current) setImageError(friendlyError(e, 'Cette police n’a pas pu être importée.')); }
    finally { importing.current = false; if (mounted.current) setFontBusy(false); }
  };

  return {
    info, img, loadError, projectPath, projectStatus, setProjectStatus, imageError, setImageError, importBusy, fontBusy, closePrompt,
    sourceCanvases, savedDoc, pristine, exporting, closeAnswer, win,
    saveProject, output, openProject, requestClose, answerClose, dropImages, importBackground, importFont,
  };
}
