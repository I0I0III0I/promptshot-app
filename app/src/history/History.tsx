import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button, Divider, EmptyState, FloatingBar, GooeyScroll, Skeleton, TitleBar, type IconName } from '../ds/components';
import { createHistoryApi, historyError, type HistoryApi, type HistoryRecord } from './api';
import { useHistory } from './useHistory';
import { scheduleThumbnail } from './thumbnailQueue';
const filters: { value: string; label: string; icon: IconName }[] = [
  { value: 'all', label: 'Tout', icon: 'apps' }, { value: 'area', label: 'Zone', icon: 'area' },
  { value: 'window', label: 'Fenêtre', icon: 'window' }, { value: 'screen', label: 'Plein écran', icon: 'screen' },
  { value: 'timer', label: 'Minuteur', icon: 'timer' },
  { value: 'scroll', label: 'Défilement', icon: 'scroll' },
];
import './history.css';

/** Isolated UI, intentionally not imported by main/route. Mount under PsRoot.
 * The future native owner must authorize the exact window label `history`. */
export function History({ onClose, onMinimize, onMaximize }: { onClose: () => void; onMinimize?: () => void; onMaximize?: () => void }) {
  const [api] = useState(createHistoryApi);
  const paused = useRef(false);
  const { records, loading, error, status, refresh } = useHistory(api, paused);
  const [filter, setFilter] = useState('all');
  const visible = records.filter(r => filter === 'all' || r.mode === filter);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const selection = visible.find(r => r.entry_id === selected);
  const inFlight = useRef(false);
  const lifetime = useRef<AbortController>();
  const container = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const repairFocus = useRef(false);
  paused.current = busy || confirm;
  useEffect(() => { const c = new AbortController(); lifetime.current = c; return () => c.abort(); }, []);
  function focusCard() {
    const cards = Array.from(container.current?.querySelectorAll<HTMLButtonElement>('[data-history-card]') ?? []);
    (cards.find(c => c.dataset.historyCard === selected) ?? cards[0] ?? refreshButton.current)?.focus();
  }
  useLayoutEffect(() => { if (confirm) cancelButton.current?.focus(); }, [confirm]);
  useLayoutEffect(() => {
    if (loading) return;
    if (selected && !selection) { setSelected(null); setConfirm(false); repairFocus.current = true; }
    if (repairFocus.current) { repairFocus.current = false; focusCard(); }
  }, [loading, records, filter, selected, selection, confirm, busy]);
  function cancelDelete() { repairFocus.current = true; setConfirm(false); paused.current = false; }
  function changeFilter(value: string) {
    if (inFlight.current) return;
    setFilter(value); setSelected(null); setConfirm(false); setActionError(''); setMessage(''); paused.current = false;
  }
  async function run(action: 'restore' | 'delete') {
    const signal = lifetime.current?.signal;
    if (!selection || inFlight.current || loading || error || !signal || signal.aborted) return;
    inFlight.current = true; paused.current = true; setBusy(true); setActionError(''); setMessage('');
    try {
      const result = await api[action](selection.entry_id, signal);
      if (signal.aborted) return;
      if (action === 'restore') setMessage('Capture restaurée dans Quick Access.');
      else {
        setSelected(null); repairFocus.current = true;
        setMessage(result === 'purge_deferred' ? 'Entrée retirée. Suppression physique différée ; les fichiers privés restent en attente.' : result === 'absent' ? 'Cette capture n’est plus dans l’historique.' : 'Capture supprimée de l’historique.');
      }
      repairFocus.current = true; paused.current = false; refresh();
    } catch (e) {
      if (!signal.aborted) setActionError(`${action === 'restore' ? 'Restauration impossible' : 'Suppression impossible'} : ${historyError(e)}`);
    } finally {
      inFlight.current = false;
      if (!signal.aborted) { repairFocus.current = true; setBusy(false); setConfirm(false); paused.current = false; }
    }
  }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (inFlight.current) { setMessage('Opération native en cours ; elle ne peut pas être annulée.'); return; }
      if (confirm) cancelDelete(); else { setSelected(null); focusCard(); }
      return;
    }
    if (!(e.target instanceof HTMLElement) || !e.target.matches('[data-history-card]')) return;
    if (e.key === 'Delete' && selection && !busy) { e.preventDefault(); setConfirm(true); return; }
    const cards = Array.from(container.current?.querySelectorAll<HTMLButtonElement>('[data-history-card]') ?? []);
    const index = cards.indexOf(e.target as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? cards.length - 1 : e.key === 'ArrowRight' ? index + 1 : e.key === 'ArrowLeft' ? index - 1 : -1;
    if (next >= 0 && next < cards.length) { e.preventDefault(); cards[next].focus(); }
  }
  const canAct = !!selection && !loading && !error;
  return <div ref={container} className="history-window" onKeyDown={onKey}>
    <TitleBar title="Historique" icon="history" onMinimize={onMinimize} onMaximize={onMaximize} onClose={() => { if (inFlight.current) setMessage('Veuillez attendre la fin de l’opération native.'); else if (confirm) cancelDelete(); else onClose(); }} />
    <div className="history-layout">
      <nav aria-label="Filtrer par type"><GooeyScroll className="history-nav" ariaLabel="Types de capture"><p className="t-cap">Type</p>{filters.map(f => <Button key={f.value} icon={f.icon} disabled={busy} variant={filter === f.value ? 'secondary' : 'ghost'} aria-pressed={filter === f.value} onClick={() => changeFilter(f.value)}>{f.label}</Button>)}<div className="history-retention"><p>Conservation · 30 jours</p><p className="t-sm t-3">Les projets .pshot ne sont jamais supprimés.</p></div></GooeyScroll></nav>
      <main className="history-main" aria-busy={loading || busy}>
        <GooeyScroll className="history-scroll" ariaLabel="Captures récentes">
        <div className="history-heading"><h1 className="t-h3">Récentes <span className="t-mono t-3">30 jours</span></h1><Button ref={refreshButton} size="sm" disabled={busy || confirm} onClick={refresh}>Actualiser</Button></div>
        {loading && <><p role="status">Chargement…</p><Skeleton height={100} /></>}
        {error && <p role="alert" className="t-sm" style={{ color: 'var(--danger)' }}>Historique indisponible : {historyError(error)}</p>}
        {!loading && status && <div aria-label="État du stockage historique" className="t-sm t-2">
          {status.initialization_error && <p role="alert">{historyError(status.initialization_error)}</p>}
          {!status.ready && !status.initialization_error && <p role="status">Initialisation de l’historique en cours…</p>}
          {status.last_capture?.state === 'pending' && <p role="status">Dernière capture : enregistrement en attente.</p>}
          {status.last_capture?.state === 'failed' && <p role="alert">Dernière capture non enregistrée : {historyError(status.last_capture.error)}</p>}
          {status.purge.deferred > 0 && <p role="status">{status.purge.deferred} suppression(s) physique(s) différée(s).</p>}
          {status.purge.refused > 0 && <p role="alert">{status.purge.refused} entrée(s) refusée(s) par la purge ; conservées.</p>}
          {status.purge.error && <p role="alert">{historyError(status.purge.error)}</p>}
        </div>}
        {actionError && <p role="alert" className="t-sm" style={{ color: 'var(--danger)' }}>{actionError}</p>}
        {message && <p role="status" className="t-sm t-2">{message}</p>}
        {!loading && !error && !visible.length && <EmptyState icon="history" title="Aucune capture" text="Rien sur les 30 derniers jours." />}
        <div className="history-grid">{!loading && !error && visible.map(r => <button key={r.entry_id} type="button" data-history-card={r.entry_id} disabled={busy || confirm} aria-pressed={selected === r.entry_id} className={`history-card${selected === r.entry_id ? ' is-sel' : ''}`} onClick={() => { setSelected(r.entry_id); setActionError(''); setMessage(''); }}><Thumbnail api={api} record={r} /><span className="t-sm t-trunc">{filters.find(f => f.value === r.mode)?.label ?? r.mode} · {new Date(r.captured_at).toLocaleString('fr-FR')}</span><span className="t-mono t-3 t-trunc">{r.width} × {r.height} px</span></button>)}</div>
        </GooeyScroll>
      </main>
        {canAct && <div className="history-selection"><FloatingBar ariaLabel={confirm ? 'Confirmer la suppression' : 'Actions de la capture'}>
          {confirm ? <><span className="t-sm">Supprimer cette capture ?</span><Button ref={cancelButton} size="sm" disabled={busy} onClick={cancelDelete}>Annuler</Button><Button variant="danger" size="sm" disabled={busy} loading={busy} onClick={() => void run('delete')}>Supprimer définitivement</Button></> : <><span className="t-sm">1 sélectionnée</span><Divider /><Button variant="ghost" size="sm" icon="restore" disabled={busy} loading={busy} onClick={() => void run('restore')}>Restaurer</Button><Button variant="danger" size="sm" icon="trash" disabled={busy} onClick={() => setConfirm(true)}>Supprimer</Button></>}
        </FloatingBar></div>}
    </div>
  </div>;
}
function Thumbnail({ api, record }: { api: HistoryApi; record: HistoryRecord }) {
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const cancel = new AbortController();
    let started = false;
    setSrc(''); setError('');
    function load() {
      if (started || cancel.signal.aborted) return;
      started = true;
      scheduleThumbnail(api, cancel.signal, async () => {
        try {
          const view = await api.read(record.entry_id, cancel.signal);
          if (cancel.signal.aborted) return;
          let binary = ''; for (const byte of view.thumbnail) binary += String.fromCharCode(byte);
          setSrc(`data:image/png;base64,${btoa(binary)}`);
        } catch (e) { if (!cancel.signal.aborted) setError(String(e)); }
      });
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer?.disconnect(); load(); }
    }, { root: element.current?.closest('.ps-lscroll__vp') ?? null });
    if (observer && element.current) observer.observe(element.current); else load();
    return () => { observer?.disconnect(); cancel.abort(); };
  }, [api, record]);
  return <span ref={element} className="history-thumb">{src ? <img src={src} alt="" draggable={false} /> : error ? <span className="t-sm">Vignette indisponible</span> : <Skeleton height="100%" />}</span>;
}
