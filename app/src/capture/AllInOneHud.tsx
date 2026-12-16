import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { listen } from '@tauri-apps/api/event';
import type { SelectionMessage } from './api';
import { Button, IconButton, NumberField, Segmented, Kbd, Divider } from '../ds/components';
import { captureApi, type Monitor, type ScrollAxis } from './api';
import { move, nudge, toPhys, type Handle, type Pt, type Rect } from './geometry';
import { RecognitionPanel, type FrozenRecognitionSnapshot } from '../editor/RecognitionPanel';
import '../editor/editor.css';
import './allInOneHud.css';
import { Loupe, Crosshair } from './Loupe';
import { pointerSelection, createSelection, captureRequest, rememberSelection, restoreSelection, selectMode, setDimension, setLocked, setRatio, type SelectionState, type RatioPreset } from './allInOne';

const handles: Array<[Handle, number, number, string]> = [
  ['nw', 0, 0, 'nwse-resize'], ['n', .5, 0, 'ns-resize'], ['ne', 1, 0, 'nesw-resize'],
  ['w', 0, .5, 'ew-resize'], ['e', 1, .5, 'ew-resize'],
  ['sw', 0, 1, 'nesw-resize'], ['s', .5, 1, 'ns-resize'], ['se', 1, 1, 'nwse-resize'],
];

// Overlay lifetime only: never writes settings or an unrelated persistent store.
const lastSelection = new Map<number, SelectionState>();
const modes = [{ value: 'area', label: 'Zone', icon: 'area' }, { value: 'window', label: 'Fenêtre', icon: 'window' }, { value: 'screen', label: 'Plein écran', icon: 'screen' }, { value: 'ocr', label: 'Texte', icon: 'ocr' }, { value: 'scroll', label: 'Défilement', icon: 'scroll' }] as const;
const ratios = [{ value: 'free', label: 'Libre' }, { value: '1:1', label: '1:1' }, { value: '4:3', label: '4:3' }, { value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }] as const;

/** Functional HUD from the supplied All-In-One reference; all measurements are physical. */
export function AllInOne({ mon, onEnd, sessionId, initialActive, seconds = 3, showMagnifier = true, showCrosshair = true }: { initialActive?: number; sessionId?: string; seconds?: number; mon: Monitor; onEnd: () => void; showMagnifier?: boolean; showCrosshair?: boolean }) {
  const linked = !!sessionId && initialActive !== undefined;
  const [active, setActive] = useState(initialActive ?? mon.index);
  const activeRef = useRef(active); activeRef.current = active;
  const [mirror, setMirror] = useState<{state: SelectionState; dimensions: {w:string;h:string}; dimensionErrors: {w:string;h:string}; busy:boolean; error:string; timerOn:boolean; scrollAxis:ScrollAxis} | null>(null);
  const owner = !linked || active === mon.index;
  const hud = !linked || mon.primary;
  const relay = (op: string, data?: unknown) => captureApi.selectionRelay(sessionId!, mon.index, op, data, ['read','claim','snapshot'].includes(op) ? undefined : activeRef.current);
  const remote = (op: string, data?: unknown) => { if (!linked || owner) return false; void relay(op, data).catch(e => setError(String(e))); return true; };
  const [timerOn, setTimerOn] = useState(false);
  const [scrollAxis, setScrollAxis] = useState<ScrollAxis>('vertical');
  const previous = restoreSelection(mon, lastSelection.get(mon.index) ?? null);
  const [localState, setState] = useState(() => previous ?? createSelection(mon, {
    x: Math.floor((mon.w - Math.min(1280, mon.w)) / 2), y: Math.floor((mon.h - Math.min(720, mon.h)) / 2),
    w: Math.min(1280, mon.w), h: Math.min(720, mon.h),
  }));
  const state = !owner && mirror ? mirror.state : localState;
  const preset: RatioPreset = state.locked && state.ratio
    ? ratios.find(option => {
      if (option.value === 'free') return false;
      const [w, h] = option.value.split(':').map(Number);
      return state.ratio![0] * h === state.ratio![1] * w;
    })?.value ?? 'free' : 'free';
  const [recognition,setRecognition]=useState<FrozenRecognitionSnapshot>();
  const [error, setError] = useState('');
  const [dimensionErrors, setDimensionErrors] = useState({ w: '', h: '' });
  const dimensionError = [dimensionErrors.w, dimensionErrors.h].filter(Boolean).join(' · ');
  const [dimensions, setDimensions] = useState(() => ({ w: String(state.rect.w), h: String(state.rect.h) }));
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const live = useRef(true);
  const drag = useRef<{ id: number; kind: 'new' | 'move' | Handle; from: Pt; rect: Rect; state: SelectionState } | null>(null);
  const space = useRef<{ from: Pt; rect: Rect } | null>(null);
  const lastPointer = useRef<Pt>([0, 0]);
  const currentRect = useRef(state.rect); currentRect.current = state.rect;
  const [hover, setHover] = useState<{ p: Pt; css: Pt } | null>(null);
  const [overHud, setOverHud] = useState(false);
  const dpr = window.devicePixelRatio;
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const edit = (fn: () => SelectionState) => {
    if (submitting.current || recognition) return;
    try {
      const next = fn(); if (remote('edit', next)) return; setState(next);
      setDimensions(current => ({ w: dimensionErrors.w ? current.w : String(next.rect.w), h: dimensionErrors.h ? current.h : String(next.rect.h) }));
      setError('');
    } catch (e) { setError(String(e instanceof Error ? e.message : e)); }
  };
  const dimension = (axis: 'w' | 'h', text: string) => {
    if (remote('dimension', {axis,text})) return;
    if (submitting.current) return;
    setDimensions(current => ({ ...current, [axis]: text }));
    try {
      if (!/^[1-9][0-9]*$/.test(text)) throw new Error('Saisissez une dimension entière en pixels physiques');
      const next = setDimension(state, axis, Number(text));
      setState(next);
      setDimensions(current => ({ w: axis === 'w' || !dimensionErrors.w ? String(next.rect.w) : current.w, h: axis === 'h' || !dimensionErrors.h ? String(next.rect.h) : current.h }));
      setDimensionErrors(current => ({ ...current, [axis]: '' })); setError('');
    } catch (e) { setDimensionErrors(current => ({ ...current, [axis]: `${axis === 'w' ? 'Largeur' : 'Hauteur'} : ${String(e instanceof Error ? e.message : e)}` })); }
  };
  const confirm = async () => {
    if (remote('confirm')) return;
    if (submitting.current || dimensionError || recognition) return;
    if(state.mode==='ocr') {
      if(!sessionId){setError('Identité de sélection native indisponible. Relancez la capture.');return;}
      const request=captureRequest(state);
      setRecognition({capabilities:captureApi.ocrCapabilities,recognize:async language=>{
        const result=await captureApi.ocr(sessionId,request.index,request.rect,language);
        if(result.sessionId!==sessionId)throw new Error('Résultat de sélection étrangère');
        return result;
      }});
      return;
    }
    submitting.current = true; setBusy(true); setError('');
    try {
      const request = captureRequest(state);
      if (request.mode === 'scroll') {
        if (!sessionId) throw new Error('Identité de sélection indisponible. Relancez la capture.');
        await captureApi.scrollStart(sessionId, request.index, request.rect, scrollAxis);
        return; // Native scroll-started consumes selection; never clear its new HUD on late reply.
      }
      if (request.mode === 'area') {
        await captureApi.finish(request.index, request.rect);
        if (live.current) lastSelection.set(mon.index, rememberSelection(state));
      } else if(request.mode!=='ocr') await captureApi.choose(request.mode === 'screen' && timerOn ? 'timer' : request.mode, mon.index);
      if (live.current) onEnd();
    } catch (e) { if (live.current) setError(String(e)); }
    finally { submitting.current = false; if (live.current) setBusy(false); }
  };
  const cancel = async () => {
    if (remote('cancel')) return;
    // finish_area/choose consume or transition the native session synchronously.
    // cancel_capture has no session token: sending it after dispatch could cancel
    // a newer session. Pending IPC is therefore an irreversible boundary, not a
    // promise that Escape can undo an already queued delivery.
    if (submitting.current) {
      if (busy) setError('Demande déjà transmise : annulation native non garantie. Attendez la réponse ; aucune nouvelle session ne sera annulée.');
      return;
    }
    submitting.current = true;
    try { await (sessionId?captureApi.cancelSelection(sessionId):captureApi.cancel()); if (live.current) onEnd(); }
    catch (e) { if (live.current) setError(String(e)); }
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
  const updatePointer = (e: RPointerEvent<HTMLDivElement>) => {
    const p = phys(e);
    setHover({ p, css: [e.clientX, e.clientY] });
    const current = drag.current;
    if (!current || current.id !== e.pointerId || submitting.current || (linked && activeRef.current !== mon.index)) return;
    lastPointer.current = p;
    const s = space.current;
    const drawing = e.shiftKey && current.kind === 'new' ? { ...current.state, locked: true, ratio: [1, 1] as [number, number] } : current.state;
    const rect = s ? move(s.rect, p[0] - s.from[0], p[1] - s.from[1], mon.w, mon.h)
      : current.kind === 'move' ? move(current.rect, p[0] - current.from[0], p[1] - current.from[1], mon.w, mon.h)
      : pointerSelection(drawing, current.rect, current.from, p, current.kind === 'new' ? undefined : current.kind);
    currentRect.current = rect;
    edit(() => ({ ...current.state, rect }));
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || submitting.current || recognition || !['area','ocr','scroll'].includes(state.mode) || drag.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    lastPointer.current = phys(e);
    if (!owner) {
      const next = {...createSelection(mon, {x:phys(e)[0],y:phys(e)[1],w:1,h:1}),mode:state.mode};
      activeRef.current = mon.index; setActive(mon.index); setState(next); setMirror(null);
      drag.current = {id:e.pointerId,kind:'new',from:phys(e),rect:next.rect,state:next};
      void relay('claim').catch(async err => { drag.current=null; setError(String(err)); const current=await relay('read'); if(live.current){activeRef.current=current.active;setActive(current.active);setMirror(current.snapshot as typeof mirror);} });
      return;
    }
    const target = (e.target as HTMLElement).dataset;
    const kind = target.handle as Handle | undefined ?? (target.testid === 'aio-selection' ? 'move' : 'new');
    drag.current = { id: e.pointerId, kind, from: phys(e), rect: state.rect, state };
    if (kind === 'new') updatePointer(e);
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    updatePointer(e); drag.current = null; space.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const abortPointer = (e: RPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== e.pointerId) return;
    drag.current = null; space.current = null;
    edit(() => current.state);
    if (e.type !== 'lostpointercapture') e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const actions = useRef<(message: SelectionMessage) => void>(()=>{});
  actions.current = message => {
    if (message.active !== mon.index || activeRef.current !== mon.index) return;
    const data = message.data;
    switch(message.op) {
      case 'edit': edit(()=>{const next=data as SelectionState; createSelection(mon,next.rect); return {...next,monitor:mon};}); break;
      case 'dimension': {const d=data as {axis:'w'|'h';text:string}; dimension(d.axis,d.text);break;}
      case 'timer': setTimerOn(Boolean(data));break;
      case 'axis': if(data==='vertical'||data==='horizontal')setScrollAxis(data);break;
      case 'previous': if(previous)edit(()=>previous);break;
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
      setMirror(m.snapshot as typeof mirror);
      if(m.active!==mon.index){drag.current=null;space.current=null;}
    };
    const subscriptions=Promise.all([
      listen<SelectionMessage>('selection-state',({payload})=>receive(payload)),
      listen<SelectionMessage>('selection-action',({payload})=>{if(!disposed&&payload.sessionId===sessionId)actions.current(payload);}),
    ]);
    void subscriptions.then(async()=>{if(disposed)return;const m=await relay('read');if(m)receive(m);if(!disposed)setRelayReady(true);}).catch(e=>{if(!disposed)setError(String(e));});
    return()=>{disposed=true;void subscriptions.then(list=>list.forEach(un=>un()));};
  },[linked,sessionId,mon.index]);
  useEffect(()=>{
    if(!linked||!relayReady||!owner)return;
    void relay('snapshot',{state:localState,dimensions,dimensionErrors,busy,error,timerOn,scrollAxis,recognition:!!recognition}).catch(()=>{});
  },[linked,relayReady,owner,localState,dimensions,dimensionErrors,busy,error,timerOn,scrollAxis,recognition]);

  const displayBusy=!owner&&mirror?mirror.busy:busy;
  const displayTimer=!owner&&mirror?mirror.timerOn:timerOn;
  const displayError=error || (!owner&&mirror?mirror.error:'');
  const displayDimensionError=!owner&&mirror?Object.values(mirror.dimensionErrors).filter(Boolean).join(' · '):dimensionError;
  const r = state.rect;
  return <div onPointerDown={down} onPointerMove={updatePointer} onPointerUp={up}
    onPointerCancel={abortPointer} onLostPointerCapture={abortPointer} onPointerLeave={() => setHover(null)}
    style={{ position: 'fixed', inset: 0, userSelect: 'none', touchAction: 'none', cursor: 'crosshair', overflow: 'hidden' }}>
    {owner && <div data-testid="aio-selection" style={{
      position: 'absolute', left: r.x / dpr, top: r.y / dpr, width: r.w / dpr, height: r.h / dpr,
      boxShadow: '0 0 0 100vmax var(--scrim)', outline: '1.5px solid var(--sel)', outlineOffset: -1.5, cursor: 'move',
    }} />}
    {owner && !recognition && ['area','ocr','scroll'].includes(state.mode) && handles.map(([h, fx, fy, cursor]) => <span key={h} className="ann-handle" data-handle={h}
      style={{ left: (r.x + fx * (r.w - 1)) / dpr, top: (r.y + fy * (r.h - 1)) / dpr, cursor }} />)}
    {!recognition && ['area','ocr','scroll'].includes(state.mode) && hover && !overHud && <>
      {showCrosshair && <Crosshair p={hover.p} dpr={dpr} />}
      {showMagnifier && <Loupe index={mon.index} p={hover.p} cursorCss={hover.css} />}
    </>}
    {recognition ? <RecognitionPanel snapshot={recognition} onClose={()=>setRecognition(undefined)}/> : hud && <div className="ps-glass aio-hud" onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}
      onPointerEnter={() => setOverHud(true)} onPointerLeave={() => setOverHud(false)}>
      <div className="aio-hud__row" role="group" aria-label="Modes et actions de capture">
        <Segmented options={modes} value={state.mode} onChange={mode => edit(() => selectMode(state, mode))} ariaLabel="Mode de capture" />
        <Divider />
        <Button variant="ghost" size="sm" icon="timer" aria-pressed={displayTimer} disabled={displayBusy} onClick={() => {if(!remote('timer',!displayTimer))setTimerOn(on=>!on);}}>Minuteur : {displayTimer ? `${seconds}s` : 'off'}</Button>
        <Button variant="ghost" size="sm" disabled={owner && !previous || displayBusy} onClick={() => {if(!remote('previous')&&previous)edit(()=>previous);}}>Dernière sélection</Button>
        <Button variant="ghost" size="sm" disabled={displayBusy} onClick={() => void cancel()}>Annuler<Kbd keys="Échap" /></Button>
        <Button variant="primary" size="sm" disabled={displayBusy || !!displayDimensionError || linked&&!owner&&!mirror} onClick={() => void confirm()}>{state.mode==='ocr'?'Reconnaître le texte':'Capturer'}<Kbd keys="↵" /></Button>
      </div>
      <div className="aio-hud__row aio-hud__dimensions" role="group" aria-label="Dimensions et ratio">
        <div className="aio-dimension" onInputCapture={e => dimension('w', (e.target as HTMLInputElement).value)} onBlurCapture={() => dimension('w', String(state.rect.w))}>
          <NumberField label="Largeur" hideLabel min={1} max={state.monitor.w} value={state.rect.w} disabled={!['area','ocr','scroll'].includes(state.mode) || displayBusy} unit="px" onChange={v => flushSync(() => dimension('w', String(v)))} />
        </div>
        <span className="t-3">×</span>
        <div className="aio-dimension" onInputCapture={e => dimension('h', (e.target as HTMLInputElement).value)} onBlurCapture={() => dimension('h', String(state.rect.h))}>
          <NumberField label="Hauteur" hideLabel min={1} max={state.monitor.h} value={state.rect.h} disabled={!['area','ocr','scroll'].includes(state.mode) || displayBusy} unit="px" onChange={v => flushSync(() => dimension('h', String(v)))} />
        </div>
        <IconButton icon="lock" size="sm" label="Ratio verrouillé" active={state.locked} disabled={busy} onClick={() => edit(() => setLocked(state, !state.locked))} />
        <Segmented options={ratios} value={preset} ariaLabel="Ratio" onChange={ratio => edit(() => setRatio(state, ratio))} />
      </div>
      {state.mode === 'scroll' && <Segmented options={[{value:'vertical',label:'Vertical'},{value:'horizontal',label:'Horizontal'}]} value={!owner&&mirror?mirror.scrollAxis:scrollAxis} ariaLabel="Axe de défilement" onChange={axis => { if (!submitting.current&&!remote('axis',axis)) setScrollAxis(axis); }} />}

      {displayBusy && <span className="ps-help" role="status">Demande transmise au natif : Échap ne peut plus garantir l’annulation après cet envoi.</span>}
      {(displayDimensionError || displayError) && <span className="ps-help is-error" role="alert">{displayDimensionError || displayError}</span>}
    </div>}
  </div>;
}
