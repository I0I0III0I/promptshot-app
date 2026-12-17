import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Button, Divider, EmptyState, FloatingBar, GooeyScroll, Icon, IconButton, Kbd, Segmented, Skeleton, TitleBar, type IconName } from '../ds/components';
import { createHistoryApi, historyError, type HistoryApi, type HistoryRecord } from './api';
import { useHistory } from './useHistory';
import { scheduleThumbnail } from './thumbnailQueue';
import { MODES, PERIODS, captureCount, deferredPurgeLabel, refusedPurgeLabel, dimensions, formatBytes, groupByDay, inPeriod, longDate, matches, modeIcon, modeLabel, shortTime, RETENTION_MS, type Period } from './format';
import './history.css';

const FILTERS: { value: string; label: string; icon: IconName }[] = [{ value: 'all', label: 'Tout', icon: 'apps' }, ...MODES];
type Action = 'restore' | 'delete' | 'annotate' | 'copy' | 'pin';
const DONE: Record<Exclude<Action, 'delete'>, string> = {
  restore: 'Capture rouverte dans l’accès rapide.',
  annotate: 'Capture ouverte dans l’éditeur.',
  copy: 'Image copiée dans le presse-papiers.',
  pin: 'Capture épinglée à l’écran.',
};
const FAILED: Record<Action, string> = {
  restore: 'Restauration impossible', delete: 'Suppression impossible', annotate: 'Ouverture dans l’éditeur impossible', copy: 'Copie impossible', pin: 'Épinglage impossible',
};
type Tone = 'info' | 'ok' | 'warn' | 'danger';
const TONE_ICON: Record<Tone, IconName> = { info: 'info', ok: 'check', warn: 'warn', danger: 'warn' };

/** Bandeau d'état de l'Historique (alerte lisible, jamais du simple texte gris). */
function Notice({ tone, children, action }: { tone: Tone; children: ReactNode; action?: ReactNode }) {
  return <div className={`history-notice is-${tone}`} role={tone === 'danger' || tone === 'warn' ? 'alert' : 'status'}>
    <Icon name={TONE_ICON[tone]} /><span className="t-sm">{children}</span>{action}
  </div>;
}

/** Mount under PsRoot. The native owner authorizes the exact window label `history`. */
export function History({ onClose, onMinimize, onMaximize }: { onClose: () => void; onMinimize?: () => void; onMaximize?: () => void }) {
  const [api] = useState(createHistoryApi);
  const paused = useRef(false);
  const { records, loading, error, status, stats, refresh } = useHistory(api, paused);
  const [filter, setFilter] = useState('all');
  const [period, setPeriod] = useState<Period>('30d');
  const [query, setQuery] = useState('');
  const now = Date.now();
  const scoped = records.filter(r => inPeriod(r, period, now) && matches(r, query, now));
  const visible = scoped.filter(r => filter === 'all' || r.mode === filter);
  const groups = groupByDay(visible, now);
  const count = (mode: string) => mode === 'all' ? scoped.length : scoped.filter(r => r.mode === mode).length;
  const [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const selection = visible.find(r => r.entry_id === selected);
  const inFlight = useRef(false);
  const lifetime = useRef<AbortController>();
  const container = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const repairFocus = useRef(false);
  const dragStart = useRef<{ id: string; x: number; y: number; started: boolean } | null>(null);
  paused.current = !!busy || confirm;
  useEffect(() => { const c = new AbortController(); lifetime.current = c; return () => c.abort(); }, []);
  // Les confirmations s'effacent seules ; les erreurs restent jusqu'à la prochaine action.
  useEffect(() => { if (!message) return; const t = window.setTimeout(() => setMessage(''), 5000); return () => window.clearTimeout(t); }, [message]);
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); search.current?.focus(); search.current?.select(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  function cards() { return Array.from(container.current?.querySelectorAll<HTMLButtonElement>('[data-history-card]') ?? []); }
  function focusCard() {
    const all = cards();
    (all.find(c => c.dataset.historyCard === selected) ?? all[0] ?? refreshButton.current)?.focus();
  }
  useLayoutEffect(() => { if (confirm) cancelButton.current?.focus(); }, [confirm]);
  useLayoutEffect(() => {
    if (loading) return;
    if (selected && !selection) { setSelected(null); setConfirm(false); repairFocus.current = true; }
    if (repairFocus.current) { repairFocus.current = false; focusCard(); }
  }, [loading, records, filter, period, query, selected, selection, confirm, busy]);
  function cancelDelete() { repairFocus.current = true; setConfirm(false); paused.current = false; }
  function resetSelection() { setSelected(null); setConfirm(false); setActionError(''); setMessage(''); paused.current = false; }
  function changeFilter(value: string) { if (inFlight.current) return; setFilter(value); resetSelection(); }
  function changePeriod(value: Period) { if (inFlight.current) return; setPeriod(value); resetSelection(); }
  function changeQuery(value: string) { if (inFlight.current) return; setQuery(value); setSelected(null); setConfirm(false); }
  function clearFilters() { setFilter('all'); setPeriod('30d'); setQuery(''); resetSelection(); }
  async function run(action: Action, target: HistoryRecord | undefined = selection) {
    const signal = lifetime.current?.signal;
    if (!target || inFlight.current || loading || error || !signal || signal.aborted) return;
    inFlight.current = true; paused.current = true; setBusy(action); setActionError(''); setMessage('');
    try {
      const result = await api[action](target.entry_id, signal);
      if (signal.aborted) return;
      if (action === 'delete') {
        setSelected(null);
        setMessage(result === 'purge_deferred' ? 'Capture retirée de l’historique. Ses fichiers seront effacés dès que possible.' : result === 'absent' ? 'Cette capture n’était déjà plus dans l’historique.' : 'Capture supprimée.');
      } else setMessage(DONE[action]);
      repairFocus.current = true; paused.current = false;
      if (action !== 'copy') refresh();
    } catch (e) {
      if (!signal.aborted) setActionError(`${FAILED[action]} : ${historyError(e)}`);
    } finally {
      inFlight.current = false;
      if (!signal.aborted) { repairFocus.current = true; setBusy(null); setConfirm(false); paused.current = false; }
    }
  }
  function onPointerDown(e: ReactPointerEvent<HTMLButtonElement>, id: string) {
    dragStart.current = e.button === 0 && !inFlight.current && !confirm ? { id, x: e.clientX, y: e.clientY, started: false } : null;
  }
  function onPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragStart.current;
    if (!d || d.started || !(e.buttons & 1) || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.started = true;
    // Le natif vérifie que le bouton est encore tenu ; un glisser refusé reste silencieux.
    api.drag(d.id).then(dropped => { if (dropped) setMessage('Image déposée.'); })
      .catch(err => setActionError(`Glisser impossible : ${historyError(err)}`));
  }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (inFlight.current) { setMessage('Opération en cours, un instant…'); return; }
      if (confirm) cancelDelete();
      else if (e.target === search.current && query) changeQuery('');
      else { setSelected(null); focusCard(); }
      return;
    }
    if (!(e.target instanceof HTMLElement) || !e.target.matches('[data-history-card]')) return;
    if (e.key === 'Delete' && selection && !busy) { e.preventDefault(); setConfirm(true); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selection) { e.preventDefault(); void run('copy'); return; }
    if (e.key === 'Enter' && e.ctrlKey && selection) { e.preventDefault(); void run('annotate'); return; }
    const all = cards();
    const index = all.indexOf(e.target as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : e.key === 'ArrowRight' ? index + 1 : e.key === 'ArrowLeft' ? index - 1
      : e.key === 'ArrowDown' ? vertical(all, index, 1) : e.key === 'ArrowUp' ? vertical(all, index, -1) : -1;
    if (next >= 0 && next < all.length) { e.preventDefault(); all[next].focus(); }
  }
  const canAct = !!selection && !loading && !error;
  const oldest = records.length ? Math.min(...records.map(r => r.captured_at)) : null;
  const retention = oldest === null ? 0 : Math.min(1, Math.max(0, (now - oldest) / RETENTION_MS));
  const filtered = filter !== 'all' || period !== '30d' || query !== '';
  let order = 0;
  return <div ref={container} className="history-window" onKeyDown={onKey}>
    <TitleBar title="Historique" icon="history" onMinimize={onMinimize} onMaximize={onMaximize} onClose={() => { if (inFlight.current) setMessage('Opération en cours, un instant…'); else if (confirm) cancelDelete(); else onClose(); }} />
    <div className="history-layout">
      <nav className="history-side" aria-label="Filtrer par type">
        <GooeyScroll className="history-nav" ariaLabel="Types de capture">
          <p className="t-cap history-side-cap">Type</p>
          {FILTERS.map(f => <button key={f.value} type="button" data-label={f.label} className={`history-filter${filter === f.value ? ' is-on' : ''}`} disabled={!!busy} aria-pressed={filter === f.value} onClick={() => changeFilter(f.value)}>
            <Icon name={f.icon} /><span className="history-filter-label">{f.label}</span>{!loading && !error && count(f.value) > 0 && <span className="history-filter-count t-mono" aria-label={captureCount(count(f.value))}>{count(f.value)}</span>}
          </button>)}
        </GooeyScroll>
        <footer className="history-retention">
          <div className="history-retention-head"><span className="t-sm">Conservation</span><span className="t-mono">30 jours</span></div>
          <div className="history-gauge" role="meter" aria-label="Ancienneté de la plus ancienne capture" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.round(retention * 30)}><span style={{ width: `${retention * 100}%` }} /></div>
          <p className="t-sm t-3">{stats ? `${formatBytes(stats.asset_bytes)} · ` : ''}Les projets .pshot ne sont jamais supprimés.</p>
        </footer>
      </nav>
      <main className="history-main" aria-busy={loading || !!busy}>
        <div className="history-toolbar">
          <label className="ps-input history-search">
            <Icon name="search" className="t-3" />
            <input ref={search} type="search" aria-label="Rechercher dans l’historique" placeholder="Rechercher" data-tip="Type, jour, heure ou dimensions (ex. « hier », « fenêtre », « 1920 »)" value={query} disabled={!!busy} onChange={e => changeQuery(e.target.value)} />
            {query ? <IconButton icon="close" size="sm" label="Effacer la recherche" onClick={() => { changeQuery(''); search.current?.focus(); }} /> : <Kbd keys={['Ctrl', 'F']} />}
          </label>
          <Segmented ariaLabel="Période" value={period} options={PERIODS.map(p => ({ value: p.value, label: p.label }))} onChange={changePeriod} />
          <IconButton ref={refreshButton} icon="rotate" label="Actualiser" disabled={!!busy || confirm} onClick={refresh} className="history-refresh" />
        </div>
        <GooeyScroll className="history-scroll" ariaLabel="Captures récentes">
          <div className="history-notices">
            {error && <Notice tone="danger" action={<Button size="sm" onClick={refresh}>Réessayer</Button>}>{historyError(error)}</Notice>}
            {!loading && status && <>
              {status.initialization_error && <Notice tone="danger">{historyError(status.initialization_error)}</Notice>}
              {!status.ready && !status.initialization_error && <Notice tone="info">Préparation de l’historique…</Notice>}
              {status.last_capture?.state === 'pending' && <Notice tone="info">Enregistrement de la dernière capture…</Notice>}
              {status.last_capture?.state === 'failed' && <Notice tone="warn">Dernière capture non gardée dans l’historique. {historyError(status.last_capture.error)}</Notice>}
              {status.purge.deferred > 0 && <Notice tone="info">{deferredPurgeLabel(status.purge.deferred)}</Notice>}
              {status.purge.refused > 0 && <Notice tone="warn">{refusedPurgeLabel(status.purge.refused)}</Notice>}
              {status.purge.error && <Notice tone="warn">{historyError(status.purge.error)}</Notice>}
            </>}
            {actionError && <Notice tone="danger">{actionError}</Notice>}
            {message && <Notice tone="ok">{message}</Notice>}
          </div>
          {loading && !records.length && <div className="history-loading" role="status"><span className="ps-sr">Chargement…</span>
            <Skeleton width={120} height={16} />
            <div className="history-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="history-card is-ghost"><Skeleton height="auto" style={{ aspectRatio: '16 / 10' }} /><Skeleton width="70%" /><Skeleton width="45%" /></div>)}</div>
          </div>}
          {!loading && !error && !records.length && <div className="history-empty"><EmptyState icon="history" title="Aucune capture" text="Vos captures des 30 derniers jours apparaîtront ici." /></div>}
          {!loading && !error && !!records.length && !visible.length && <div className="history-empty"><EmptyState icon="search" title="Aucun résultat" text="Aucune capture ne correspond à ces filtres." action={filtered ? <Button size="sm" onClick={clearFilters}>Effacer les filtres</Button> : undefined} /></div>}
          {!error && groups.map(group => <section key={group.key} className="history-group" aria-label={`${group.label}, ${captureCount(group.records.length)}`}>
            <h2 className="history-group-head"><span className="t-h3">{group.label}</span><span className="t-mono t-3">{group.records.length}</span>{group.expiry && <span className="ps-badge ps-badge--warn">{group.expiry}</span>}</h2>
            <div className="history-grid">{group.records.map(r => <button key={r.entry_id} type="button" data-history-card={r.entry_id} disabled={!!busy || confirm}
              aria-pressed={selected === r.entry_id} aria-label={`${modeLabel(r.mode)}, ${longDate(r.captured_at)}, ${r.width} par ${r.height} pixels`}
              data-tip={`${longDate(r.captured_at)} · ${dimensions(r)} px`} style={{ animationDelay: `${Math.min(order++, 16) * 18}ms` }}
              className={`history-card${selected === r.entry_id ? ' is-sel' : ''}`}
              onPointerDown={e => onPointerDown(e, r.entry_id)} onPointerMove={onPointerMove} onPointerUp={() => { dragStart.current = null; }}
              onClick={() => { setSelected(r.entry_id); setActionError(''); setMessage(''); }}
              onDoubleClick={() => { setSelected(r.entry_id); void run('annotate', r); }}>
              <span className="history-thumb"><Thumbnail api={api} record={r} /><span className="history-type"><Icon name={modeIcon(r.mode)} size={14} /></span></span>
              <span className="history-card-title t-sm t-trunc">{modeLabel(r.mode)}</span>
              <span className="history-card-meta t-mono t-trunc">{shortTime(r.captured_at)} · {dimensions(r)}</span>
            </button>)}</div>
          </section>)}
        </GooeyScroll>
      </main>
      {canAct && <div className="history-selection"><FloatingBar ariaLabel={confirm ? 'Confirmer la suppression' : 'Actions de la capture'}>
        {confirm ? <><span className="t-sm history-bar-label">Supprimer cette capture ?</span><Button ref={cancelButton} size="sm" variant="ghost" disabled={!!busy} onClick={cancelDelete}>Annuler</Button><Button variant="danger" size="sm" icon="trash" disabled={!!busy} loading={busy === 'delete'} onClick={() => void run('delete')}>Supprimer définitivement</Button></>
          : <><span className="t-sm history-bar-label">1 sélectionnée</span><Divider />
            <Button variant="ghost" size="sm" icon="restore" disabled={!!busy} loading={busy === 'restore'} onClick={() => void run('restore')} data-tip="Rouvrir dans l’accès rapide">Restaurer</Button>
            <Button variant="ghost" size="sm" icon="annotate" disabled={!!busy} loading={busy === 'annotate'} onClick={() => void run('annotate')} data-tip="Ouvrir dans l’éditeur" data-tip-keys="Ctrl+Entrée">Annoter</Button>
            <Button variant="ghost" size="sm" icon="pin" disabled={!!busy} loading={busy === 'pin'} onClick={() => void run('pin')} data-tip="Épingler au-dessus des fenêtres">Épingler</Button>
            <Button variant="danger" size="sm" icon="trash" disabled={!!busy} onClick={() => setConfirm(true)} data-tip="Supprimer" data-tip-keys="Suppr">Supprimer</Button>
            <Button variant="primary" size="sm" icon="copy" disabled={!!busy} loading={busy === 'copy'} onClick={() => void run('copy')} data-tip="Copier l’image" data-tip-keys="Ctrl+C">Copier</Button></>}
      </FloatingBar></div>}
    </div>
  </div>;
}
/** Carte voisine dans la rangée suivante/précédente, au plus près horizontalement. */
function vertical(all: HTMLButtonElement[], index: number, dir: 1 | -1) {
  if (index < 0) return -1;
  const from = all[index].getBoundingClientRect();
  const rows = all.map(c => c.getBoundingClientRect()).map((r, i) => ({ r, i })).filter(({ r }) => dir > 0 ? r.top > from.top + 4 : r.top < from.top - 4);
  if (!rows.length) return -1;
  const top = dir > 0 ? Math.min(...rows.map(x => x.r.top)) : Math.max(...rows.map(x => x.r.top));
  const centre = from.left + from.width / 2;
  return rows.filter(x => Math.abs(x.r.top - top) < 4).sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - centre) - Math.abs(b.r.left + b.r.width / 2 - centre))[0].i;
}
function Thumbnail({ api, record }: { api: HistoryApi; record: HistoryRecord }) {
  const [src, setSrc] = useState('');
  const [error, setError] = useState(false);
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const cancel = new AbortController();
    let started = false, url = '';
    setSrc(''); setError(false);
    function load() {
      if (started || cancel.signal.aborted) return;
      started = true;
      scheduleThumbnail(api, cancel.signal, async () => {
        try {
          const view = await api.read(record.entry_id, cancel.signal);
          if (cancel.signal.aborted) return;
          // Octets PNG → URL blob: (libérée au démontage), comme la flottante : plus de concaténation
          // octet par octet ni de data-URL base64 (+33 %) gardée dans le DOM pour chaque carte.
          url = URL.createObjectURL(new Blob([Uint8Array.from(view.thumbnail)], { type: 'image/png' }));
          setSrc(url);
        } catch { if (!cancel.signal.aborted) setError(true); }
      });
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer?.disconnect(); load(); }
    }, { root: element.current?.closest('.ps-lscroll__vp') ?? null, rootMargin: '200px 0px' });
    if (observer && element.current) observer.observe(element.current); else load();
    return () => { observer?.disconnect(); cancel.abort(); if (url) URL.revokeObjectURL(url); };
  }, [api, record]);
  return <span ref={element} className="history-thumb-img">{src ? <img src={src} alt="" draggable={false} /> : error ? <span className="history-thumb-missing t-sm t-3"><Icon name="image" />Aperçu indisponible</span> : <Skeleton height="100%" radius={0} />}</span>;
}
