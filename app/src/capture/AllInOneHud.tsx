import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { listen } from '@tauri-apps/api/event';
import type { SelectionMessage } from './api';
import { Button, Icon, IconButton, NumberField, Segmented, Kbd, Divider } from '../ds/components';
import { captureApi, type Monitor, type ScrollAxis } from './api';
import { contains, move, nudge, toEdge, toPhys, type Handle, type Pt, type Rect } from './geometry';
import { RecognitionPanel, type FrozenRecognitionSnapshot } from '../editor/RecognitionPanel';
import { getSettings } from '../settings/api';
import { reported } from '../ipc';
import type { OcrLanguageSetting } from '../settings/model';
import '../editor/editor.css';
import './allInOneHud.css';
import { Loupe, Crosshair } from './Loupe';
import type { Box } from './loupeGeometry';
import { SelectionBadge, GhostSelection } from './SelectionBadge';
import { friendly } from './messages';
import { pointerSelection, captureRequest, emptySelection, needsRect, rememberSelection, restoreSelection, selectMode, setDimension, setLocked, setRatio, type SelectionState, type RatioPreset } from './allInOne';

const handles: Array<[Handle, number, number, string]> = [
  ['nw', 0, 0, 'nwse-resize'], ['n', .5, 0, 'ns-resize'], ['ne', 1, 0, 'nesw-resize'],
  ['w', 0, .5, 'ew-resize'], ['e', 1, .5, 'ew-resize'],
  ['sw', 0, 1, 'nesw-resize'], ['s', .5, 1, 'ns-resize'], ['se', 1, 1, 'nwse-resize'],
];

// Overlay lifetime only: never writes settings or an unrelated persistent store.
const lastSelection = new Map<number, SelectionState>();
const modes = [{ value: 'area', label: 'Zone', icon: 'area' }, { value: 'window', label: 'Fenêtre', icon: 'window' }, { value: 'screen', label: 'Plein écran', icon: 'screen' }, { value: 'ocr', label: 'Texte', icon: 'ocr' }, { value: 'scroll', label: 'Défilante', icon: 'scroll' }] as const;
const ratios = [{ value: 'free', label: 'Libre' }, { value: '1:1', label: '1:1' }, { value: '4:3', label: '4:3' }, { value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }] as const;
/** C6 : le minuteur agit en Zone, Plein écran et Fenêtre ; en Texte et Défilante il est désactivé avec la raison. */
const timerReason: Record<string, string> = {
  ocr: 'Pas de minuteur en Texte : le texte est lu sur l’écran figé.',
  scroll: 'Pas de minuteur en Défilante : la capture démarre à votre premier coup de molette.',
};
/** S3 « Copier du texte » : messages humains, jamais le détail technique. */
const COPY_TEXT_FAILED: Record<string, string> = {
  no_text: 'Aucun texte reconnu dans cette zone. Tracez une autre zone.',
  language_unavailable: 'Aucune langue de reconnaissance n’est installée sur cette machine.',
  clipboard_unavailable: 'Le presse-papiers est occupé par une autre application. Réessayez.',
  busy: 'Une reconnaissance est déjà en cours. Réessayez dans un instant.',
  stale_selection: 'Cette sélection n’est plus active. Relancez la capture.',
  invalid_pixels: 'Zone trop grande pour la reconnaissance. Tracez une zone plus petite.',
};
export const copyTextFailure = (error: unknown) =>
  COPY_TEXT_FAILED[(error as { code?: string })?.code ?? ''] ?? 'La reconnaissance du texte a échoué. Réessayez.';
/** Durée du toast « Texte copié » avant la fin de la capture (le natif cache l'overlay à 1,6 s). */
export const COPY_TOAST_MS = 1500;

/** Un clic sans glisser (moins de 4 px CSS) ne crée pas de zone d'un pixel. */
const CLICK_SLOP = 4;

/** Capture tout-en-un : écran vierge où l'on trace partout (C1), badge de mesure collé à la zone (C2). */
export function AllInOne({ mon, onEnd, sessionId, initialActive, initialMode, copyText = false, seconds = 3, showMagnifier = true, showCrosshair = true }: { initialActive?: number; initialMode?: 'scroll' | 'ocr'; copyText?: boolean; sessionId?: string; seconds?: number; mon: Monitor; onEnd: () => void; showMagnifier?: boolean; showCrosshair?: boolean }) {
  const linked = !!sessionId && initialActive !== undefined;
  const [active, setActive] = useState(initialActive ?? mon.index);
  const activeRef = useRef(active); activeRef.current = active;
  const [mirror, setMirror] = useState<{state: SelectionState; dimensions: {w:string;h:string}; dimensionErrors: {w:string;h:string}; busy:boolean; error:string; timerOn:boolean; scrollAxis:ScrollAxis} | null>(null);
  const owner = !linked || active === mon.index;
  // C10 : une seule barre, sur l'écran où l'on travaille (le dernier cliqué), jamais dupliquée.
  const hud = !linked || mon.primary; // Retour propriétaire 4 nov. (point 9) : une seule barre, sur l’écran principal.
  const relay = (op: string, data?: unknown) => captureApi.selectionRelay(sessionId!, mon.index, op, data, ['read','claim','snapshot'].includes(op) ? undefined : activeRef.current);
  const remote = (op: string, data?: unknown) => { if (!linked || owner) return false; void relay(op, data).catch(e => setError(friendly(e, 'Action refusée : relancez la capture.'))); return true; };
  const [timerOn, setTimerOn] = useState(false);
  const [scrollAxis, setScrollAxis] = useState<ScrollAxis>('vertical');
  const previous = restoreSelection(mon, lastSelection.get(mon.index) ?? null);
  // S3 : le menu de notification peut ouvrir directement Défilement ou Texte (copie directe).
  const [localState, setState] = useState(() => initialMode ? selectMode(emptySelection(mon), initialMode) : emptySelection(mon));
  const [copied, setCopied] = useState<number | null>(null);
  const state = !owner && mirror ? mirror.state : localState;
  const preset: RatioPreset = state.locked && state.ratio
    ? ratios.find(option => {
      if (option.value === 'free') return false;
      const [w, h] = option.value.split(':').map(Number);
      return state.ratio![0] * h === state.ratio![1] * w;
    })?.value ?? 'free' : 'free';
  const [recognition,setRecognition]=useState<FrozenRecognitionSnapshot>();
  // Réglages > Reconnaissance de texte : lu une fois par session (lecture seule).
  const [ocrLanguage,setOcrLanguage]=useState<OcrLanguageSetting>('auto');
  useEffect(()=>{let live=true;getSettings().then(s=>{if(live)setOcrLanguage(s.ocrLanguage);}).catch(reported('langue OCR des réglages (langue par défaut conservée)'));return()=>{live=false;};},[]);
  const [error, setError] = useState('');
  const [dimensionErrors, setDimensionErrors] = useState({ w: '', h: '' });
  const dimensionError = [dimensionErrors.w, dimensionErrors.h].filter(Boolean).join(' · ');
  const [dimensions, setDimensions] = useState(() => ({ w: String(state.rect.w), h: String(state.rect.h) }));
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const live = useRef(true);
  const drag = useRef<{ id: number; kind: 'new' | 'move' | Handle; from: Pt; css: Pt; rect: Rect; state: SelectionState; ghost: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const space = useRef<{ from: Pt; rect: Rect } | null>(null);
  const lastPointer = useRef<Pt>([0, 0]);
  const currentRect = useRef(state.rect); currentRect.current = state.rect;
  const [hover, setHover] = useState<{ p: Pt; css: Pt } | null>(null);
  const [overHud, setOverHud] = useState(false);
  const hudRef = useRef<HTMLDivElement>(null);
  const [hudBox, setHudBox] = useState<Box | null>(null);
  const dpr = window.devicePixelRatio;
  const empty = !!state.empty && needsRect(state.mode);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const edit = (fn: () => SelectionState) => {
    if (submitting.current || recognition) return;
    try {
      const next = fn(); if (remote('edit', next)) return; setState(next);
      setDimensions(current => ({ w: dimensionErrors.w ? current.w : String(next.rect.w), h: dimensionErrors.h ? current.h : String(next.rect.h) }));
      setError('');
    } catch (e) { setError(friendly(e, 'Cette zone ne tient pas sur l’écran.')); }
  };
  const dimension = (axis: 'w' | 'h', text: string) => {
    if (remote('dimension', {axis,text})) return;
    if (submitting.current) return;
    setDimensions(current => ({ ...current, [axis]: text }));
    const name = axis === 'w' ? 'Largeur' : 'Hauteur';
    const max = axis === 'w' ? state.monitor.w : state.monitor.h;
    try {
      if (!/^[1-9][0-9]*$/.test(text)) throw new Error(`${name} : nombre entier de pixels attendu.`);
      const value = Number(text);
      if (value > max) throw new Error(`${name} : ${max} px au plus sur cet écran.`);
      const next = setDimension(state, axis, value);
      setState(next);
      setDimensions(current => ({ w: axis === 'w' || !dimensionErrors.w ? String(next.rect.w) : current.w, h: axis === 'h' || !dimensionErrors.h ? String(next.rect.h) : current.h }));
      setDimensionErrors(current => ({ ...current, [axis]: '' })); setError('');
    } catch (e) {
      const message = e instanceof Error && e.message.startsWith(name) ? e.message
        : `${name} : incompatible avec le ratio verrouillé.`;
      setDimensionErrors(current => ({ ...current, [axis]: message }));
    }
  };
  const reuse = () => { if (previous) edit(() => previous); };
  const confirm = async () => {
    if (remote('confirm')) return;
    if (submitting.current || dimensionError || recognition) return;
    if (state.empty && needsRect(state.mode)) { if (previous) reuse(); return; }
    if(state.mode==='ocr' && copyText) {
      if(!sessionId){setError('Cette sélection n’est plus active. Relancez la capture.');return;}
      submitting.current = true; setBusy(true); setError('');
      try {
        const request = captureRequest(state);
        const result = await captureApi.copyText(sessionId, request.index, request.rect);
        if (result.sessionId !== sessionId) throw { code: 'stale_selection' };
        // Le natif a terminé la capture ; cet overlay ne garde que le toast, puis se ferme.
        if (live.current) { setCopied(result.lines); window.setTimeout(() => { if (live.current) onEnd(); }, COPY_TOAST_MS); }
        return; // submitting reste levé : plus aucune action sur cette sélection.
      } catch (e) {
        submitting.current = false;
        if (live.current) { setBusy(false); setError(copyTextFailure(e)); }
      }
      return;
    }
    if(state.mode==='ocr') {
      if(!sessionId){setError('Cette sélection n’est plus active. Relancez la capture.');return;}
      const request=captureRequest(state);
      setRecognition({capabilities:captureApi.ocrCapabilities,recognize:async language=>{
        const result=await captureApi.ocr(sessionId,request.index,request.rect,language);
        if(result.sessionId!==sessionId)throw new Error('Cette sélection n’est plus active. Relancez la capture.');
        return result;
      }});
      return;
    }
    submitting.current = true; setBusy(true); setError('');
    try {
      const request = captureRequest(state);
      if (request.mode === 'scroll') {
        if (!sessionId) throw new Error('Sélection périmée');
        await captureApi.scrollStart(sessionId, request.index, request.rect, scrollAxis);
        return; // Native scroll-started consumes selection; never clear its new HUD on late reply.
      }
      if (request.mode === 'area' && timerOn) {
        await captureApi.choose('timer', mon.index, request.rect);
        if (live.current) lastSelection.set(mon.index, rememberSelection(state));
      } else if (request.mode === 'area') {
        await captureApi.finish(request.index, request.rect);
        if (live.current) lastSelection.set(mon.index, rememberSelection(state));
      } else if(request.mode!=='ocr') await captureApi.choose(request.mode === 'screen' && timerOn ? 'timer' : request.mode, mon.index);
      if (live.current) onEnd();
    } catch (e) { if (live.current) setError(friendly(e, 'La capture n’a pas pu être prise. Réessayez.')); }
    finally { submitting.current = false; if (live.current) setBusy(false); }
  };
  // C7 : choisir « Fenêtre » bascule tout de suite sur le survol des fenêtres (pas de cadre de zone résiduel).
  const pickMode = (mode: string) => {
    if (mode === 'window' && !submitting.current && !recognition) {
      // La barre vit sur l'écran principal : le survol des fenêtres démarre sur l'écran actif.
      // C6 : minuteur actif → compte à rebours, puis la fenêtre sous le curseur (menu ouvert compris).
      submitting.current = true; setBusy(true); setError('');
      const index = owner || !linked ? mon.index : activeRef.current;
      void (timerOn ? captureApi.choose('timer', index, undefined, 'window') : captureApi.choose('window', index))
        .then(() => { if (live.current) onEnd(); })
        .catch(e => { if (live.current) setError(friendly(e, 'Le mode Fenêtre est indisponible. Réessayez.')); })
        .finally(() => { submitting.current = false; if (live.current) setBusy(false); });
      return;
    }
    edit(() => selectMode(state, mode));
  };
  const cancel = async () => {
    if (remote('cancel')) return;
    // finish_area/choose consume or transition the native session synchronously.
    // cancel_capture has no session token: sending it after dispatch could cancel
    // a newer session. Pending IPC is therefore an irreversible boundary, not a
    // promise that Escape can undo an already queued delivery.
    if (submitting.current) {
      if (busy) setError('La capture est déjà partie : elle ne peut plus être annulée.');
      return;
    }
    submitting.current = true;
    try { await (sessionId?captureApi.cancelSelection(sessionId):captureApi.cancel()); if (live.current) onEnd(); }
    catch (e) { if (live.current) setError(friendly(e, 'Annulation impossible. Réessayez.')); }
    finally { submitting.current = false; }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if(recognition || (!owner && !hud))return;
      if (event.key === 'Escape') { event.preventDefault(); void cancel(); return; }
      const target = event.target as HTMLElement;
      if (target?.closest?.('button, [role="radiogroup"], [role="scrollbar"]')) return;
      if (target?.closest?.('textarea, [contenteditable="true"]')) return;
      if (event.key === 'Enter') { event.preventDefault(); void confirm(); return; }
      if (target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (event.key === ' ' && drag.current?.kind === 'new' && !space.current) {
        event.preventDefault(); space.current = { from: lastPointer.current, rect: currentRect.current }; return;
      }
      if (state.empty) return;
      // Alt resize while locked is handled by the physical dimensions, never breaks the ratio.
      if (event.altKey && state.locked) return;
      const next = nudge(state.rect, event.key, event.shiftKey, event.altKey, state.monitor.w, state.monitor.h);
      if (next) { event.preventDefault(); edit(() => ({ ...state, rect: next })); }
    };
    const up = (event: KeyboardEvent) => {
      const d = drag.current, s = space.current;
      if (event.key !== ' ' || !d || !s) return;
      // Translate the original drawing anchor by the actual bounded movement.
      d.from = [d.from[0] + currentRect.current.x - s.rect.x, d.from[1] + currentRect.current.y - s.rect.y];
      space.current = null;
    };
    window.addEventListener('keydown', key); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', up); };
  });
  const phys = (e: { clientX: number; clientY: number }) => toPhys(e.clientX, e.clientY, dpr, mon.w, mon.h);
  const edge = (e: { clientX: number; clientY: number }) => toEdge(e.clientX, e.clientY, dpr, mon.w, mon.h);
  const updatePointer = (e: RPointerEvent<HTMLDivElement>) => {
    setHover({ p: phys(e), css: [e.clientX, e.clientY] });
    const current = drag.current;
    if (!current || current.id !== e.pointerId || submitting.current || (linked && activeRef.current !== mon.index)) return;
    const p = current.kind === 'move' ? phys(e) : edge(e);
    lastPointer.current = p;
    const s = space.current;
    const drawing = e.shiftKey && current.kind === 'new' ? { ...current.state, locked: true, ratio: [1, 1] as [number, number] } : current.state;
    const rect = s ? move(s.rect, p[0] - s.from[0], p[1] - s.from[1], mon.w, mon.h)
      : current.kind === 'move' ? move(current.rect, p[0] - current.from[0], p[1] - current.from[1], mon.w, mon.h)
      : pointerSelection(drawing, current.rect, current.from, p, current.kind === 'new' ? undefined : current.kind);
    currentRect.current = rect;
    edit(() => ({ ...current.state, rect, empty: false }));
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || submitting.current || recognition || !needsRect(state.mode) || drag.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    lastPointer.current = edge(e);
    if (!owner) {
      const from = edge(e);
      const next: SelectionState = { ...emptySelection(mon), mode: state.mode };
      activeRef.current = mon.index; setActive(mon.index); setState(next); setMirror(null);
      drag.current = { id: e.pointerId, kind: 'new', from, css: [e.clientX, e.clientY], rect: next.rect, state: next, ghost: false };
      setDragging(true);
      void relay('claim').catch(async err => { drag.current=null; setDragging(false); setError(friendly(err, 'Cet écran n’est plus disponible pour la sélection.')); const current=await relay('read'); if(live.current){activeRef.current=current.active;setActive(current.active);setMirror(current.snapshot as typeof mirror);} });
      return;
    }
    const target = (e.target as HTMLElement).dataset;
    const handle = !state.empty ? target.handle as Handle | undefined : undefined;
    const inside = !state.empty && target.testid === 'aio-selection';
    const kind = handle ?? (inside ? 'move' : 'new');
    const ghost = !!state.empty && !!previous && contains(previous.rect, phys(e));
    drag.current = { id: e.pointerId, kind, from: kind === 'move' ? phys(e) : edge(e), css: [e.clientX, e.clientY], rect: state.rect, state, ghost };
    setDragging(true);
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.id !== e.pointerId) return;
    const click = Math.hypot(e.clientX - current.css[0], e.clientY - current.css[1]) < CLICK_SLOP && !space.current;
    if (click && current.kind === 'new') {
      // C1 : un clic sur la dernière sélection (pointillés) la reprend ; ailleurs, rien n'est tracé.
      drag.current = null; space.current = null; setDragging(false);
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      if (current.ghost && previous) edit(() => previous);
      else edit(() => current.state);
      return;
    }
    updatePointer(e); drag.current = null; space.current = null; setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const abortPointer = (e: RPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== e.pointerId) return;
    drag.current = null; space.current = null; setDragging(false);
    edit(() => current.state);
    if (e.type !== 'lostpointercapture') e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  // C14 : clic droit = annule le tracé en cours, efface la zone, puis quitte la capture.
  const context = (e: RMouseEvent) => {
    e.preventDefault();
    if (submitting.current || recognition) return;
    const current = drag.current;
    if (current) { drag.current = null; space.current = null; setDragging(false); edit(() => current.state); return; }
    if (!state.empty && needsRect(state.mode)) { edit(() => ({ ...emptySelection(mon), mode: state.mode })); return; }
    void cancel();
  };
  const actions = useRef<(message: SelectionMessage) => void>(()=>{});
  actions.current = message => {
    if (message.active !== mon.index || activeRef.current !== mon.index) return;
    const data = message.data;
    switch(message.op) {
      case 'edit': edit(()=>{const next=data as SelectionState; return {...next,monitor:mon};}); break;
      case 'dimension': {const d=data as {axis:'w'|'h';text:string}; dimension(d.axis,d.text);break;}
      case 'timer': setTimerOn(Boolean(data));break;
      case 'axis': if(data==='vertical'||data==='horizontal')setScrollAxis(data);break;
      case 'previous': reuse();break;
      case 'confirm': void confirm();break;
      case 'cancel': void cancel();break;
    }
  };
  const [relayReady,setRelayReady]=useState(false);
  const revision=useRef(0);
  useEffect(()=>{
    if(!linked)return;
    let disposed=false;
    const receive=(m:SelectionMessage)=>{
      if(disposed || m.sessionId!==sessionId || m.revision<=revision.current)return;
      revision.current=m.revision; activeRef.current=m.active;setActive(m.active);
      const snap=m.snapshot as typeof mirror;
      setMirror(snap);
      // C10 : la barre suit l'écran actif ; ses options (minuteur, axe) la suivent aussi.
      if(snap){setTimerOn(snap.timerOn);setScrollAxis(snap.scrollAxis);}
      if(m.active!==mon.index){drag.current=null;space.current=null;setDragging(false);}
    };
    const subscriptions=Promise.all([
      listen<SelectionMessage>('selection-state',({payload})=>receive(payload)),
      listen<SelectionMessage>('selection-action',({payload})=>{if(!disposed&&payload.sessionId===sessionId)actions.current(payload);}),
    ]);
    void subscriptions.then(async()=>{if(disposed)return;const m=await relay('read');if(m)receive(m);if(!disposed)setRelayReady(true);}).catch(e=>{if(!disposed)setError(friendly(e, 'La sélection entre écrans est indisponible. Relancez la capture.'));});
    return()=>{disposed=true;void subscriptions.then(list=>list.forEach(un=>un()));};
  },[linked,sessionId,mon.index]);
  useEffect(()=>{
    if(!linked||!relayReady||!owner)return;
    void relay('snapshot',{state:localState,dimensions,dimensionErrors,busy,error,timerOn,scrollAxis,recognition:!!recognition}).catch(reported('relais de l’état du HUD'));
  },[linked,relayReady,owner,localState,dimensions,dimensionErrors,busy,error,timerOn,scrollAxis,recognition]);

  const r = state.rect;
  // HUD en bas, sauf si la zone occupe le bas de l'écran et laisse le haut libre (on ne masque jamais la zone).
  const vh = window.innerHeight;
  const hudTop = !empty && needsRect(state.mode) && (r.y + r.h) / dpr > vh - 150 && r.y / dpr > 150;
  useLayoutEffect(() => {
    const el = hudRef.current;
    if (!el) { setHudBox(null); return; }
    // Mise en page seule (offset*), jamais getBoundingClientRect : l'animation d'entrée ne doit pas boucler.
    // `| 0` : entiers garantis (jamais NaN), sinon la comparaison ci-dessous ne se stabiliserait pas.
    const w = el.offsetWidth | 0, h = el.offsetHeight | 0, top = el.offsetTop | 0;
    const left = (el.offsetLeft | 0) - (w >> 1); // `translate: -50% 0`
    const next = { left: left - 8, top: top - 8, right: left + w + 8, bottom: top + h + 8 };
    setHudBox(current => current && current.left === next.left && current.top === next.top && current.right === next.right && current.bottom === next.bottom ? current : next);
    // Mesuré seulement quand le contenu de la barre change (jamais à chaque rendu : pas de boucle possible).
  }, [hudTop, empty, state.mode, busy, error, dimensionError, timerOn, !!recognition, owner, window.innerWidth]);

  const displayBusy=!owner&&mirror?mirror.busy:busy;
  const displayError=error || (!owner&&mirror?mirror.error:'');
  const displayDimensionError=!owner&&mirror?Object.values(mirror.dimensionErrors).filter(Boolean).join(' · '):dimensionError;
  const timerUsable = !(state.mode in timerReason);
  const showGhost = owner && empty && !!previous && !recognition;
  // S3 : confirmation « Texte copié » (la fenêtre est réduite au toast côté natif, l'écran est rendu).
  if (copied !== null) return <div className="aio-toast-host">
    <div className="ps-float aio-toast ps-anim-float-in" role="status"><Icon name="check" />Texte copié{copied > 1 ? ` · ${copied} lignes` : ''}</div>
  </div>;
  return <div data-testid="aio-surface" onPointerDown={down} onPointerMove={updatePointer} onPointerUp={up} onContextMenu={context}
    onPointerCancel={abortPointer} onLostPointerCapture={abortPointer} onPointerLeave={() => setHover(null)}
    style={{ position: 'fixed', inset: 0, userSelect: 'none', touchAction: 'none', cursor: needsRect(state.mode) ? 'crosshair' : 'default', overflow: 'hidden' }}>
    {/* Écran inactif, ou rien de tracé : voile uniforme (l'écran figé reste lisible). */}
    {(!owner || empty) && <div data-testid="aio-scrim" style={{ position: 'absolute', inset: 0, background: 'var(--scrim)', pointerEvents: 'none' }} />}
    {owner && state.mode === 'screen' && <div data-testid="aio-screen" style={{ position: 'absolute', inset: 0, outline: '2px solid var(--sel)', outlineOffset: -2, pointerEvents: 'none' }} />}
    {showGhost && <GhostSelection rect={previous!.rect} dpr={dpr} />}
    {owner && !empty && needsRect(state.mode) && <>
      <div data-testid="aio-selection" style={{
        position: 'absolute', left: r.x / dpr, top: r.y / dpr, width: r.w / dpr, height: r.h / dpr,
        boxShadow: '0 0 0 100vmax var(--scrim)', outline: '1.5px solid var(--sel)', outlineOffset: -1.5, cursor: 'move',
      }} />
      {!recognition && !dragging && handles.map(([h, fx, fy, cursor]) => <span key={h} className="ann-handle aio-handle" data-handle={h}
        style={{ left: (r.x + fx * r.w) / dpr, top: (r.y + fy * r.h) / dpr, cursor }} />)}
      {!recognition && <SelectionBadge rect={r} dpr={dpr} locked={state.locked} ratio={preset === 'free' ? null : preset} avoid={hudBox} />}
    </>}
    {!recognition && needsRect(state.mode) && owner && hover && !overHud && <>
      {showCrosshair && <Crosshair p={hover.p} dpr={dpr} />}
      {showMagnifier && <Loupe index={mon.index} p={hover.p} cursorCss={hover.css} avoid={hudBox} />}
    </>}
    {recognition ? <RecognitionPanel snapshot={recognition} preferredLanguage={ocrLanguage} onClose={()=>setRecognition(undefined)}/> : hud && <div ref={hudRef} className={`ps-float aio-hud ps-anim-float-in${hudTop ? ' is-top' : ''}`} onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()}
      onPointerEnter={() => setOverHud(true)} onPointerLeave={() => setOverHud(false)}>
      <div className="aio-hud__row" role="group" aria-label="Modes et actions de capture">
        <Segmented options={modes} value={state.mode} onChange={pickMode} ariaLabel="Mode de capture" />
        <Divider />
        <span className="aio-tip-host" data-tip={timerUsable ? (timerOn ? `Capture ${seconds} s après validation, ou choisissez Fenêtre pour ouvrir un menu pendant le compte` : `Attendre ${seconds} s avant de capturer (Zone, Plein écran ou Fenêtre)`) : timerReason[state.mode]}>
          <Button variant="ghost" size="sm" icon="timer" aria-pressed={timerOn && timerUsable} disabled={displayBusy || !timerUsable} onClick={() => {if(!remote('timer',!timerOn))setTimerOn(on=>!on);}}>
            {timerOn && timerUsable ? `Minuteur ${seconds} s` : 'Minuteur'}
          </Button>
        </span>
        <span className="aio-tip-host" data-tip={previous ? 'Reprendre la dernière zone capturée sur cet écran' : 'Aucune zone capturée sur cet écran pour l’instant'} data-tip-keys={previous ? 'Entrée' : undefined}>
          <Button variant="ghost" size="sm" icon="restore" disabled={!previous || displayBusy || !needsRect(state.mode)} onClick={() => {if(!remote('previous'))reuse();}}>Dernière sélection</Button>
        </span>
        <Button variant="ghost" size="sm" disabled={displayBusy} onClick={() => void cancel()}>Annuler<Kbd keys="Échap" /></Button>
        <Button variant="primary" size="sm" disabled={displayBusy || !!displayDimensionError || empty || linked&&!owner&&!mirror} onClick={() => void confirm()}>{state.mode==='ocr'?(copyText?'Copier le texte':'Reconnaître le texte'):'Capturer'}<Kbd keys="↵" /></Button>
      </div>
      {needsRect(state.mode) && (empty
        ? <div className="aio-hud__row aio-hud__hint" role="group" aria-label="Dimensions et ratio">
          <Segmented options={ratios} value="free" ariaLabel="Ratio" onChange={ratio => edit(() => setRatio(state, ratio))} />
          <span className="t-sm t-2 aio-hint">Tracez une zone<span className="aio-hint__sep" /><Kbd keys="Maj" />carré<span className="aio-hint__sep" /><Kbd keys="Espace" />déplacer{previous && <><span className="aio-hint__sep" /><Kbd keys="↵" />dernière zone</>}</span>
        </div>
        : <div className="aio-hud__row aio-hud__dimensions" role="group" aria-label="Dimensions et ratio">
          <div className="aio-dimension" onInputCapture={e => dimension('w', (e.target as HTMLInputElement).value)} onBlurCapture={() => dimension('w', String(state.rect.w))}>
            <NumberField label="Largeur" hideLabel min={1} max={state.monitor.w} value={state.rect.w} disabled={displayBusy} unit="px" onChange={v => flushSync(() => dimension('w', String(v)))} />
          </div>
          <span className="t-3">×</span>
          <div className="aio-dimension" onInputCapture={e => dimension('h', (e.target as HTMLInputElement).value)} onBlurCapture={() => dimension('h', String(state.rect.h))}>
            <NumberField label="Hauteur" hideLabel min={1} max={state.monitor.h} value={state.rect.h} disabled={displayBusy} unit="px" onChange={v => flushSync(() => dimension('h', String(v)))} />
          </div>
          <IconButton icon="lock" size="sm" label={state.locked ? 'Déverrouiller le ratio' : 'Verrouiller le ratio'} active={state.locked} disabled={busy} onClick={() => edit(() => setLocked(state, !state.locked))} />
          <Segmented options={ratios} value={preset} ariaLabel="Ratio" onChange={ratio => edit(() => setRatio(state, ratio))} />
        </div>)}
      {state.mode === 'screen' && <div className="aio-hud__row aio-hud__hint"><span className="t-sm t-2 aio-hint">Plein écran · {mon.w} × {mon.h} px{mon.primary ? ' · écran principal' : ''}</span></div>}
      {state.mode === 'scroll' && <Segmented options={[{value:'vertical',label:'Vertical'},{value:'horizontal',label:'Horizontal'}]} value={!owner&&mirror?mirror.scrollAxis:scrollAxis} ariaLabel="Axe de défilement" onChange={axis => { if (!submitting.current&&!remote('axis',axis)) setScrollAxis(axis); }} />}

      {displayBusy && <span className="ps-help" role="status">{state.mode === 'ocr' && copyText ? 'Reconnaissance du texte…' : 'Capture en cours…'}</span>}
      {(displayDimensionError || displayError) && <span className="ps-help is-error" role="alert">{displayDimensionError || displayError}</span>}
    </div>}
  </div>;
}
