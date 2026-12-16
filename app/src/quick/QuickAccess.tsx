import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Badge, GooeyButton, IconButton, Icon, ToastProvider, useToast } from '../ds/components';
import { observeSettings } from '../settings/observe';
import { defaults, type Settings } from '../settings/model';
import { CARD_WIDTH, formatAgo, formatBytes, formatMeta, thumbHeight, type CardSize } from './format';
import './quick.css';
import { QA_REPORTS } from '../qa';
import { friendly } from '../capture/messages';
import { animateOut } from '../capture/motion';

interface Item { id: number; w: number; h: number; bytes: number; at: number; mode: string; saved: string | null; copied: boolean; presentationShadow?: boolean }

const api = {
  list: () => invoke<Item[]>('quick_list'),
  copy: (id: number) => invoke<void>('quick_copy', { id }),
  save: (id: number) => invoke<string>('quick_save', { id }),
  close: (id: number) => invoke<void>('quick_close', { id }),
  drag: (id: number) => invoke<void>('quick_drag', { id }),
  annotate: (id: number) => invoke<void>('quick_annotate', { id }),
  pin: (id: number) => invoke<void>('quick_pin', { id }),
  layout: (w: number, h: number, rects: unknown) => invoke<void>('quick_layout', { w, h, rects }),
};

const MODE_LABEL: Record<string, string> = { area: 'Zone', window: 'Fenêtre', screen: 'Plein écran', timer: 'Minuteur', scroll: 'Défilante' };
type Action = 'copy' | 'save' | 'annotate' | 'close' | 'drag' | 'pin';
/** X1 : phrases sans jargon ; seuls copie et enregistrement ont des causes connues à expliquer. */
const FAILED: Record<Action, string> = {
  copy: 'La copie a échoué. Réessayez.', save: 'L’enregistrement a échoué. Réessayez.', annotate: 'L’éditeur ne s’est pas ouvert. Réessayez.',
  close: 'La carte ne s’est pas fermée. Réessayez.', drag: 'Le glisser-déposer a échoué.', pin: 'La capture n’a pas pu être épinglée. Réessayez.',
};
const failure = (action: Action, error: unknown) => action === 'copy' || action === 'save' ? friendly(error, FAILED[action])
  : (console.debug('[PromptShot]', FAILED[action], error), FAILED[action]);

/** Pile de cartes après capture (la plus récente en bas, design « Quick Access Overlay »). */
export function QuickAccess() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const stack = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true, revision = 0;
    const a = listen<Item[]>('quick-changed', (e) => { if (live) { revision++; setItems(e.payload); } });
    a.then(async () => { const at = revision; const list = await api.list(); if (live && at === revision) setItems(list); }).catch(console.error);
    const stop = observeSettings(s => { setSettings(s); setSettingsError(''); }, error => {
      console.debug('[PromptShot] réglages', error);
      setSettings(s => s ?? defaults()); setSettingsError('Réglages indisponibles : valeurs par défaut utilisées.');
    });
    return () => { live = false; stop(); a.then((f) => f()).catch(() => {}); };
  }, []);

  // Taille de la fenêtre = taille de la pile ; rectangles des boutons transmis pour les bancs de test.
  useLayoutEffect(() => {
    const el = stack.current;
    if (!el || !settings) return;
    const report = () => {
      if (!items.length) return;
      const rects: Record<string, number[]> = {};
      if (QA_REPORTS) el.querySelectorAll<HTMLElement>('[data-qa]').forEach((n) => {
        const r = n.getBoundingClientRect();
        rects[n.dataset.qa!] = [r.left, r.top, r.width, r.height];
      });
      // offsetHeight rounds away fractional text height, creating both scrollbars.
      const bounds = el.getBoundingClientRect();
      api.layout(Math.ceil(bounds.width), Math.ceil(bounds.height), rects);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items, settings]);

  if (!settings) return null;
  const size = settings.quickAccessSize as CardSize;
  return (
    <div ref={stack} className="qa-stack" style={{ width: CARD_WIDTH[size] }}>
      {settingsError && <p role="alert" className="t-sm" style={{ color: 'var(--danger)' }}>{settingsError}</p>}
      {items.map((it, i) => (
        <div key={it.id} className="qa-entry"><ToastProvider>
          <Card item={it} size={size} newest={i === items.length - 1} autoClose={settings.quickAccessSeconds} />
        </ToastProvider></div>
      ))}
    </div>
  );
}

function Card({ item, size, newest, autoClose }: { item: Item; size: CardSize; newest: boolean; autoClose: number }) {
  const [hover, setHover] = useState(false);
  const [info, setInfo] = useState(false);
  const [focused, setFocused] = useState(false);
  const [left, setLeft] = useState(autoClose);
  const remaining = useRef(autoClose);
  const [now, setNow] = useState(Date.now());
  const down = useRef<{ x: number; y: number } | null>(null);
  const k = `c${item.id}`;
  const toast = useToast();
  const toastId = useRef<number>();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const thumb = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const run = useCallback(async (action: Action) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    if (toastId.current !== undefined) toast.dismiss(toastId.current);
    try {
      // C9 : la carte sort en glissant (immédiat en mouvement réduit) avant la fermeture native.
      if (action === 'close') await animateOut(card.current, 'ps-anim-card-out', 160);
      await api[action](item.id);
      remaining.current = autoClose;
      setLeft(autoClose);
      // Les badges restent exclusivement pilotés par quick-changed (état natif observé).
    } catch (error) {
      setFailed(true);
      card.current?.classList.remove('ps-anim-card-out');
      toastId.current = toast.show(failure(action, error), {
        tone: 'danger', duration: 0,
        action: { label: 'Réessayer', onClick: () => {
          if (action === 'drag') {
            // DoDragDrop exige un geste avec le bouton encore enfoncé, pas un clic terminé.
            toastId.current = toast.show('Glissez à nouveau la capture.', { tone: 'warn', duration: 0 });
            thumb.current?.focus();
          } else void run(action);
        } },
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [autoClose, item.id, toast]);

  // Suspendue pendant toute interaction, action ou erreur ; jamais d'effet dans un updater React.
  useEffect(() => {
    if (autoClose <= 0 || hover || info || focused || busy || failed) return;
    const iv = window.setInterval(() => {
      remaining.current = Math.max(0, remaining.current - 0.1);
      setLeft(remaining.current);
      if (remaining.current < 0.001) { window.clearInterval(iv); void run('close'); }
    }, 100);
    return () => window.clearInterval(iv);
  }, [autoClose, hover, info, focused, busy, failed, item.id, run]);
  useEffect(() => { remaining.current = autoClose; setLeft(autoClose); }, [autoClose, item.copied, item.saved]);
  useEffect(() => { const iv = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(iv); }, []);

  // Glisser-déposer : au-delà de 4 px de déplacement, Windows prend la main (DoDragDrop).
  const onDown = (e: RPointerEvent) => { if (e.button === 0) down.current = { x: e.clientX, y: e.clientY }; };
  const onMove = (e: RPointerEvent) => {
    const d = down.current;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) { down.current = null; void run('drag'); }
  };
  const onUp = () => { down.current = null; };

  const status = busy ? <Badge>En cours…</Badge> : item.copied ? <Badge tone="accent">Copié</Badge> : item.saved ? <Badge tone="accent">Enregistré</Badge> : null;
  return (
    <div ref={card} className="qa-card ps-anim-card-in" data-testid="qa-card" aria-busy={busy || undefined} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}>
      <div ref={thumb} tabIndex={-1} className="qa-thumb" data-qa={`${k}.thumb`} style={{ height: thumbHeight(size) }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
        {/* C15 : les bandes vides d'une capture étroite sont comblées par la capture elle-même, floutée. */}
        <img className="qa-thumb__bg" src={`http://quick.localhost/${item.id}`} alt="" aria-hidden draggable={false} />
        <img src={`http://quick.localhost/${item.id}`} alt={`Capture ${item.w} × ${item.h}`} draggable={false} />
        {newest && <span className="qa-flash" aria-hidden />}
        <div className="qa-hover" onPointerDown={(e) => e.target === e.currentTarget && onDown(e)}>
          <div className="qa-scrim" />
          <span className="qa-tl" data-qa={`${k}.close`}><IconButton icon="close" label="Fermer" size="sm" disabled={busy} onClick={() => void run('close')} /></span>
          <span className="qa-tr">
            <span data-qa={`${k}.pin`}><IconButton icon="pin" label="Épingler" size="sm" disabled={busy} onClick={() => void run('pin')} /></span>
            <span data-qa={`${k}.annotate`}><IconButton icon="annotate" label="Annoter" size="sm" disabled={busy} onClick={() => void run('annotate')} /></span>
            <span data-qa={`${k}.info`}><IconButton icon="info" label="Infos" size="sm" active={info} onClick={() => setInfo((v) => !v)} /></span>
          </span>
          <span className="qa-bl" data-qa={`${k}.copy`}>
            <GooeyButton label="Copier" icon="copy" onClick={() => void run('copy')}
              secondaryIcon="save" secondaryLabel="Enregistrer" onSecondary={() => void run('save')} />
          </span>
        </div>
      </div>
      <div className="qa-meta">
        <span className={`t-mono t-trunc ${hover ? '' : 't-3'}`}>{formatMeta(item.w, item.h, item.bytes)}</span>
        {status ?? (hover
          ? <span className="t-sm t-2" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-1)' }}><Icon name="grip" size={14} />Glisser</span>
          : <span className="spec">{formatAgo(item.at, now)}</span>)}
      </div>
      {/* C15 : infos en surimpression dans la vignette (hauteur de carte constante → la pile ne saute pas). */}
      {info && (
        <div className="qa-info ps-float t-sm t-2" data-testid="qa-info" style={{ top: thumbHeight(size) * 0.22 }}>
          <span>{MODE_LABEL[item.mode] ?? 'Capture'} · {new Date(item.at).toLocaleString('fr-FR')}</span>
          <span>{item.w} × {item.h} px · {formatBytes(item.bytes)}</span>
          <span className="t-trunc" data-tip={item.saved ?? undefined}>{item.saved ? item.saved.split(/[\\/]/).pop() : 'Non enregistrée'}</span>
          {item.presentationShadow && <span>Ombre ajoutée dans Annoter</span>}
        </div>
      )}
      {newest && autoClose > 0 && !hover && !info && !focused && !busy && !failed && (
        <div className="qa-progress" style={{ width: `${(left / autoClose) * 100}%` }} data-tip={`Fermeture automatique dans ${Math.ceil(left)} s`} />
      )}
    </div>
  );
}
