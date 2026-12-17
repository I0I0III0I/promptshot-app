import { useState, useEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Badge, Button, Icon, Kbd, Segmented, Toggle } from '../ds/components';
import { friendly } from './messages';
import { useWindowCapture } from './useWindowCapture';
import { captureApi, type Monitor, type SelectionMessage } from './api';
import { toPhys } from './geometry';
import { reported } from '../ipc';
import './windowSelect.css';
import { windowAt, type WinInfo } from './windowHit';

/**
 * Mode fenêtre : choix opaque V1 par défaut ou acquisition WGC explicite.
 * Fond et ombre sont non destructifs dans Annoter ; Quick conserve l'original.
 */
type WindowSnapshot = { source: 'opaque' | 'transparent'; shadow: boolean; busy: boolean; consumed: boolean; error: string };
export function WindowSelect({ mon, windows, onEnd, sessionId, initialActive }: { mon: Monitor; windows: WinInfo[]; onEnd: () => void; sessionId?: string; initialActive?: number }) {
  const linked = !!sessionId && initialActive !== undefined;
  const [active, setActive] = useState(initialActive ?? mon.index);
  const activeRef = useRef(active); activeRef.current = active;
  const owner = !linked || active === mon.index;
  const live = useRef(true);
  const receiveState = useRef<(m: SelectionMessage) => void>(() => {});
  const claiming = useRef(false);
  const [relayReady, setRelayReady] = useState(false);
  const [relayError, setRelayError] = useState('');
  const [mirror, setMirror] = useState<WindowSnapshot | null>(null);
  const relay = (op: string, data?: unknown) => captureApi.selectionRelay(sessionId!, mon.index, op, data, ['read','claim','snapshot'].includes(op) ? undefined : activeRef.current);
  const remote = (op: string, data?: unknown) => {
    if (!linked || owner) return false;
    void relay(op, data).catch(e => { if(live.current)setRelayError(friendly(e, 'Action refusée : relancez la capture.')); }); return true;
  };
  const [hot, setHot] = useState<WinInfo | null>(null);
  const [source, setSource] = useState<'opaque' | 'transparent'>('opaque');
  // Reference winShadow=true applies only to a new Window selection UI,
  // never to legacy IPC, restored Quick items or existing projects.
  const [shadow, setShadow] = useState(true);
  const { capture: submit, cancel: abort, busy: localBusy, error: localError, consumed: localConsumed } = useWindowCapture(onEnd, sessionId);
  // C10 : une seule barre, sur l'écran actif (dernier cliqué) ; après admission, seule la barre initiatrice reste.
  const hud = !linked || mon.primary || (owner && localConsumed); // Point 9 du propriétaire : barre sur l’écran principal.
  const busy = !owner && mirror ? mirror.busy : localBusy;
  const consumed = !owner && mirror ? mirror.consumed : localConsumed;
  const error = relayError || (!owner && mirror ? mirror.error : localError);
  const dpr = window.devicePixelRatio;
  const actions = useRef<(message: SelectionMessage) => void>(() => {});
  actions.current = message => {
    if (message.active !== mon.index || activeRef.current !== mon.index) return;
    if (message.op === 'window-source' && !localBusy && !localConsumed && (message.data === 'opaque' || message.data === 'transparent')) setSource(message.data);
    if (message.op === 'window-shadow' && !localBusy && !localConsumed && typeof message.data === 'boolean') setShadow(message.data);
    if (message.op === 'cancel') void abort();
    if (message.op === 'confirm') capture(hot);
  };
  useEffect(() => {
    live.current = true;
    if (!linked) return () => { live.current = false; };
    let disposed = false;
    let revision = 0;
    const receive = (m: SelectionMessage) => {
      if (disposed || m.sessionId !== sessionId || m.revision <= revision) return;
      revision = m.revision; activeRef.current = m.active; setActive(m.active);
      const next = m.snapshot as WindowSnapshot | null;
      setMirror(next);
      if (next) { setSource(next.source); setShadow(next.shadow); }
      if (m.active !== mon.index) setHot(null);
    };
    receiveState.current = receive;
    const subscriptions = Promise.all([
      listen<SelectionMessage>('selection-state', ({payload}) => receive(payload)),
      listen<SelectionMessage>('selection-action', ({payload}) => { if (!disposed && payload.sessionId === sessionId) actions.current(payload); }),
    ]);
    void subscriptions.then(async () => {
      if (disposed) return;
      receive(await relay('read'));
      if (!disposed) setRelayReady(true);
    }).catch(e => { if (!disposed) setRelayError(friendly(e, 'La sélection entre écrans est indisponible. Relancez la capture.')); });
    return () => { disposed = true; live.current = false; void subscriptions.then(list => list.forEach(un => un())); };
  }, [linked, sessionId, mon.index]);
  useEffect(() => {
    if (!linked || !relayReady || !owner) return;
    void relay('snapshot', {source, shadow, busy:localBusy, consumed:localConsumed, error:localError}).catch(reported('relais de l’état de la sélection de fenêtre'));
  }, [linked, relayReady, owner, source, shadow, localBusy, localConsumed, localError]);

  const pick = (e: { clientX: number; clientY: number }) => {
    const [px, py] = toPhys(e.clientX, e.clientY, dpr, mon.w, mon.h);
    return windowAt(windows, px + mon.x, py + mon.y);
  };
  const cancel = () => { if (!remote('cancel')) void abort(); };
  const capture = (w: WinInfo | null) => { if (!owner || !w || busy || consumed) return; setHot(w); void submit(w.hwnd, source === 'transparent', shadow); };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!owner && !hud) return;
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      if (e.key === 'Enter' && !(e.target as HTMLElement)?.closest?.('button, input, textarea, [contenteditable="true"], [role="radiogroup"]')) { e.preventDefault(); if (!remote('confirm')) capture(hot); }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  });

  const onDown = async (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || busy || consumed || claiming.current || (linked && !relayReady)) return;
    const w = pick(e);
    if (!owner && linked) {
      claiming.current = true;
      try {
        const m = await relay('claim');
        receiveState.current(m);
        if (!live.current || m.active !== mon.index || activeRef.current !== mon.index) return;
        setHot(w);
        if (w) void submit(w.hwnd, source === 'transparent', shadow);
      } catch (err) { if (live.current) setRelayError(friendly(err, 'Cet écran n’est plus disponible pour la sélection.')); }
      finally { claiming.current = false; }
    } else capture(w);
  };
  const css = (v: number) => v / dpr;
  return (
    <div
      onPointerMove={(e) => { if (owner && !busy && !consumed) setHot(pick(e)); }} onPointerDown={onDown} onPointerLeave={() => { if (!busy && !consumed) setHot(null); }}
      style={{ position: 'fixed', inset: 0, cursor: 'pointer', userSelect: 'none', overflow: 'hidden' }}
    >
      {owner && hot ? (
        <>
          <div data-testid="window-hit" style={{
            position: 'absolute', left: css(hot.x - mon.x), top: css(hot.y - mon.y), width: css(hot.w), height: css(hot.h),
            boxShadow: '0 0 0 100vmax var(--scrim)', outline: '2px solid var(--sel)', outlineOffset: -2, pointerEvents: 'none',
          }} />
          <span style={{
            position: 'absolute', left: Math.max(0, css(hot.x - mon.x)),
            top: `max(0px, calc(${css(hot.y - mon.y)}px - var(--ps-s-8)))`, pointerEvents: 'none',
          }}>
            <Badge tone="accent" icon="window">{hot.title || 'Fenêtre'} · {hot.w} × {hot.h} px</Badge>
          </span>
        </>
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: 'var(--scrim)' }} />
      )}
      {hud && <div className="ps-float ws-hud ps-anim-float-in" onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
        <div className="ws-hud__row" role="toolbar" aria-label="Capture de fenêtre">
          <span className="t-sm ws-hud__title"><Icon name="window" size={14} />Cliquez sur une fenêtre</span>
          <span className="ps-divider" aria-hidden="true" />
          <fieldset disabled={busy || consumed} className="ws-hud__fieldset" data-tip={source === 'transparent' ? 'Coins arrondis et transparence conservés' : 'Pixels de l’écran tels qu’affichés'}>
            <Segmented ariaLabel="Fond de la fenêtre" options={[{ value: 'opaque', label: 'Opaque' }, { value: 'transparent', label: 'Transparente' }]} value={source} onChange={value => { if (!busy && !consumed && !remote('window-source', value)) setSource(value); }} />
          </fieldset>
          <span className="ws-hud__shadow t-sm" data-tip="Ombre ajoutée dans Annoter ; l’original reste intact">Ombre<Toggle label="Ombre" checked={shadow} disabled={busy || consumed} onChange={value => { if (!remote('window-shadow', value)) setShadow(value); }}/></span>
          <Button variant="ghost" size="sm" onClick={cancel}>{(consumed || error) && !busy ? 'Fermer' : <>Annuler<Kbd keys="Échap" /></>}</Button>
        </div>
        {busy && <div className="ps-help ws-hud__status" role="status">Capture de la fenêtre…</div>}
        {error && <div className="ps-help is-error ws-hud__status" role="alert">{error}</div>}
      </div>}
    </div>
  );
}
