import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Badge, GooeyButton, IconButton, Icon } from '../ds/components';
import { getSettings } from '../settings/api';
import { migrateSettings, type Settings } from '../settings/model';
import { CARD_WIDTH, formatAgo, formatBytes, formatMeta, thumbHeight, type CardSize } from './format';
import './quick.css';

interface Item { id: number; w: number; h: number; bytes: number; at: number; mode: string; saved: string | null; copied: boolean }

const api = {
  list: () => invoke<Item[]>('quick_list'),
  copy: (id: number) => invoke<void>('quick_copy', { id }),
  save: (id: number) => invoke<string>('quick_save', { id }),
  close: (id: number) => invoke<void>('quick_close', { id }),
  drag: (id: number) => invoke<void>('quick_drag', { id }),
  annotate: (id: number) => invoke<void>('quick_annotate', { id }),
  layout: (w: number, h: number, rects: unknown) => invoke<void>('quick_layout', { w, h, rects }),
};

const MODE_LABEL: Record<string, string> = { area: 'Zone', window: 'Fenêtre', screen: 'Plein écran', timer: 'Minuteur' };

/** Pile de cartes après capture (la plus récente en bas, design « Quick Access Overlay »). */
export function QuickAccess() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const stack = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.list().then(setItems);
    getSettings().then(setSettings).catch(() => {});
    const a = listen<Item[]>('quick-changed', (e) => setItems(e.payload));
    const b = listen<unknown>('settings-changed', (e) => { try { setSettings(migrateSettings(e.payload)); } catch { /* ignoré */ } });
    return () => { a.then((f) => f()); b.then((f) => f()); };
  }, []);

  // Taille de la fenêtre = taille de la pile ; rectangles des boutons transmis pour les bancs de test.
  useLayoutEffect(() => {
    const el = stack.current;
    if (!el || !settings) return;
    const report = () => {
      if (!items.length) return;
      const rects: Record<string, number[]> = {};
      el.querySelectorAll<HTMLElement>('[data-qa]').forEach((n) => {
        const r = n.getBoundingClientRect();
        rects[n.dataset.qa!] = [r.left, r.top, r.width, r.height];
      });
      api.layout(el.offsetWidth, el.offsetHeight, rects);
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
      {items.map((it, i) => (
        <Card key={it.id} item={it} size={size} newest={i === items.length - 1} autoClose={settings.quickAccessSeconds} />
      ))}
    </div>
  );
}

function Card({ item, size, newest, autoClose }: { item: Item; size: CardSize; newest: boolean; autoClose: number }) {
  const [hover, setHover] = useState(false);
  const [info, setInfo] = useState(false);
  const [left, setLeft] = useState(autoClose);
  const [now, setNow] = useState(Date.now());
  const down = useRef<{ x: number; y: number } | null>(null);
  const k = `c${item.id}`;

  // Fermeture automatique (0 = jamais), suspendue pendant le survol ; recommence après chaque action.
  useEffect(() => {
    if (autoClose <= 0 || hover || info) return;
    const iv = window.setInterval(() => {
      setLeft((l) => {
        if (l <= 0.1) { window.clearInterval(iv); api.close(item.id); return 0; }
        return l - 0.1;
      });
    }, 100);
    return () => window.clearInterval(iv);
  }, [autoClose, hover, info, item.id]);
  useEffect(() => { setLeft(autoClose); }, [autoClose, item.copied, item.saved]);
  useEffect(() => { const iv = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(iv); }, []);

  // Glisser-déposer : au-delà de 4 px de déplacement, Windows prend la main (DoDragDrop).
  const onDown = (e: RPointerEvent) => { if (e.button === 0) down.current = { x: e.clientX, y: e.clientY }; };
  const onMove = (e: RPointerEvent) => {
    const d = down.current;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) { down.current = null; api.drag(item.id); }
  };
  const onUp = () => { down.current = null; };

  const status = item.copied ? <Badge tone="accent">Copié</Badge> : item.saved ? <Badge tone="accent">Enregistré</Badge> : null;
  return (
    <div className="qa-card" data-testid="qa-card" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="qa-thumb" data-qa={`${k}.thumb`} style={{ height: thumbHeight(size) }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
        <img src={`http://quick.localhost/${item.id}`} alt={`Capture ${item.w} × ${item.h}`} draggable={false} />
        <div className="qa-hover" onPointerDown={(e) => e.target === e.currentTarget && onDown(e)}>
          <div className="qa-scrim" />
          <span className="qa-tl" data-qa={`${k}.close`}><IconButton icon="close" label="Fermer" size="sm" onClick={() => api.close(item.id)} /></span>
          <span className="qa-tr">
            <span data-qa={`${k}.annotate`}><IconButton icon="annotate" label="Annoter" size="sm" onClick={() => api.annotate(item.id)} /></span>
            <span data-qa={`${k}.info`}><IconButton icon="info" label="Infos" size="sm" active={info} onClick={() => setInfo((v) => !v)} /></span>
          </span>
          <span className="qa-bl" data-qa={`${k}.copy`}>
            <GooeyButton label="Copier" icon="copy" onClick={() => api.copy(item.id)}
              secondaryIcon="save" secondaryLabel="Enregistrer" onSecondary={() => api.save(item.id)} />
          </span>
        </div>
      </div>
      <div className="qa-meta">
        <span className={`t-mono t-trunc ${hover ? '' : 't-3'}`}>{formatMeta(item.w, item.h, item.bytes)}</span>
        {status ?? (hover
          ? <span className="t-sm t-2" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--ps-s-1)' }}><Icon name="grip" size={14} />Glisser</span>
          : <span className="spec">{formatAgo(item.at, now)}</span>)}
      </div>
      {info && (
        <div className="qa-info t-sm t-2" data-testid="qa-info">
          <span>{MODE_LABEL[item.mode] ?? item.mode} · {new Date(item.at).toLocaleString('fr-FR')}</span>
          <span>{item.w} × {item.h} px · {formatBytes(item.bytes)}</span>
          <span className="t-trunc" title={item.saved ?? undefined}>{item.saved ?? 'Non enregistrée'}</span>
        </div>
      )}
      {newest && autoClose > 0 && !hover && !info && (
        <div className="qa-progress" style={{ width: `${(left / autoClose) * 100}%` }} title={`Fermeture automatique dans ${Math.ceil(left)} s`} />
      )}
    </div>
  );
}
