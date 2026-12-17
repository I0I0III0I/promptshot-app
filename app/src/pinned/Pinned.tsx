import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { call, reportError } from '../ipc';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Icon, IconButton, Menu, type MenuEntry } from '../ds/components';
import { friendly } from '../capture/messages';
import { animateOut } from '../capture/motion';
import './pinned.css';

/** Marge transparente autour de l'image (px logiques), identique à `pinned::PAD` côté natif. */
export const PAD = 12;
const MIN = 10, MAX = 400;
const clampPct = (p: number) => Math.min(MAX, Math.max(MIN, Math.round(p)));
type Menu = { x: number; y: number } | null;

/**
 * Flottante (C3, C4, C13) : 100 % = pixels réels ; ouverte à l'emplacement de la capture.
 * Barre et poignée n'apparaissent qu'au survol ; menu contextuel ; aucun clic traversant (retiré le 4 novembre).
 */
export function Pinned() {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [size, setSize] = useState(100);
  const [opacity, setOpacity] = useState(100);
  const [topmost, setTopmost] = useState(true);
  const [menu, setMenu] = useState<Menu>(null);
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const moving = useRef(false);
  const sizing = useRef(false);
  const requestedSize = useRef<number | null>(null);
  const appliedSize = useRef(100);
  const closing = useRef(false);
  const live = useRef(false);
  const surface = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const grip = useRef<{ id: number; x: number; w: number } | null>(null);
  const noticeTimer = useRef(0);

  const show = (text: string) => {
    setNotice(text); window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => { if (live.current) setNotice(''); }, 1600);
  };
  const resize = async (percent: number) => {
    if (closing.current) return;
    percent = clampPct(percent);
    setSize(percent); // Never let an older native acknowledgement rewind the value.
    requestedSize.current = percent;
    if (sizing.current) return;
    sizing.current = true;
    while (requestedSize.current !== null && live.current) {
      const next = requestedSize.current;
      requestedSize.current = null;
      try {
        await call('pinned_resize', { percent: next });
        appliedSize.current = next;
        if (live.current) setError('');
      } catch (e) {
        if (live.current) {
          if (requestedSize.current === null) setSize(appliedSize.current);
          setError(friendly(e, 'Cette taille n’est pas possible ici.'));
        }
      }
    }
    sizing.current = false;
  };

  useEffect(() => {
    const root = surface.current?.closest('.ps-root');
    root?.classList.add('ps-pinned-root');
    live.current = true;
    let current = true, url = '';
    // Octets PNG bruts → URL blob: (libérée au démontage) : plus de data-URL base64 en mémoire.
    call('pinned_read').then(bytes => { if (current) { url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' })); setSource(url); } })
      .catch(e => reportError('lecture de la flottante', e, err => { if (current) setError(friendly(err, 'Cette capture n’est plus disponible.')); }));
    return () => { current = false; live.current = false; if (url) URL.revokeObjectURL(url); window.clearTimeout(noticeTimer.current); root?.classList.remove('ps-pinned-root'); };
  }, []);
  // La taille affichée se déduit de la fenêtre réelle (redimensionnement natif, DPI) une fois l'image connue.
  useEffect(() => {
    const sync = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      if (!natural || sizing.current) return;
      const pct = clampPct((window.innerWidth - 2 * PAD) * (window.devicePixelRatio || 1) / natural.w * 100);
      appliedSize.current = pct; setSize(pct);
    };
    sync();
    window.addEventListener('resize', sync); return () => window.removeEventListener('resize', sync);
  }, [natural]);

  const close = async () => {
    if (closing.current) return;
    closing.current = true;
    await animateOut(frame.current, 'ps-anim-pop-out', 140);
    try { await call('pinned_close'); }
    catch (e) { frame.current?.classList.remove('ps-anim-pop-out'); reportError('fermeture de la flottante', e, err => { if (live.current) setError(friendly(err, 'La fenêtre ne s’est pas fermée. Réessayez.')); }); }
    finally { closing.current = false; }
  };
  const act = async (action: 'copy' | 'save' | 'annotate' | 'topmost', on?: boolean) => {
    setMenu(null);
    try {
      const result = await call('pinned_action', on === undefined ? { action } : { action, on });
      if (!live.current) return;
      setError('');
      if (action === 'copy') show('Copiée');
      if (action === 'save') show(result ? `Enregistrée · ${result.split(/[\\/]/).pop()}` : 'Enregistrée');
      if (action === 'topmost') setTopmost(on ?? true);
    } catch (e) {
      reportError(`action ${action} de la flottante`, e);
      if (live.current) setError(friendly(e, action === 'copy' ? 'La copie a échoué. Réessayez.' : action === 'save' ? 'L’enregistrement a échoué.' : action === 'annotate' ? 'L’éditeur n’a pas pu s’ouvrir.' : 'Réglage impossible.'));
    }
  };
  const nudge = (direction: string, accelerated: boolean) => {
    if (moving.current || sizing.current || closing.current) return;
    moving.current = true;
    void call('pinned_move', { direction, accelerated })
      .catch(err => reportError('déplacement de la flottante', err, e => { if (live.current) setError(friendly(e, 'Déplacement impossible.')); }))
      .finally(() => { moving.current = false; });
  };
  const items: MenuEntry[] = [
    { label: 'Toujours au premier plan', icon: topmost ? 'check' : 'pin', onSelect: () => void act('topmost', !topmost) },
    { label: 'Taille d’origine', icon: 'max', keys: '0', disabled: size === 100, onSelect: () => { setMenu(null); void resize(100); } },
    'separator',
    { label: 'Copier', icon: 'copy', keys: ['Ctrl', 'C'], onSelect: () => void act('copy') },
    { label: 'Enregistrer', icon: 'save', keys: ['Ctrl', 'S'], onSelect: () => void act('save') },
    { label: 'Annoter', icon: 'annotate', onSelect: () => void act('annotate') },
    'separator',
    { label: 'Fermer', icon: 'close', keys: 'Échap', onSelect: () => { setMenu(null); void close(); } },
  ];
  const openMenu = async (x: number, y: number) => {
    // Fenêtre trop petite pour le menu intégré : menu natif Windows.
    if (window.innerWidth < 236 || window.innerHeight < 250) {
      try {
        const { Menu: NativeMenu } = await import('@tauri-apps/api/menu');
        const native = await NativeMenu.new({ items: items.filter((i): i is Exclude<MenuEntry, 'separator'> => i !== 'separator')
          .map(i => ({ id: i.label, text: i.label, enabled: !i.disabled, action: () => i.onSelect() })) });
        await native.popup();
        return;
      } catch (e) { reportError('menu natif de la flottante (repli sur le menu intégré)', e); }
    }
    setMenu({ x: Math.max(4, Math.min(x, window.innerWidth - 232)), y: Math.max(4, Math.min(y, window.innerHeight - 246)) });
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setMenu(null);
    if ((e.target as HTMLElement).closest('button, input, [role="menu"], .pt-grip')) return;
    e.currentTarget.focus({ preventScroll: true });
    // Glisser l'image déplace la fenêtre (geste natif).
    void getCurrentWindow().startDragging().catch(e => reportError('glisser de la flottante', e));
  };
  const gripDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !natural) return;
    e.stopPropagation(); e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    grip.current = { id: e.pointerId, x: e.screenX, w: window.innerWidth - 2 * PAD };
  };
  const gripMove = (e: RPointerEvent<HTMLDivElement>) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId || !natural) return;
    // Seule la largeur pilote : la hauteur suit le ratio de l'image.
    void resize((g.w + e.screenX - g.x) * (window.devicePixelRatio || 1) / natural.w * 100);
  };
  const gripUp = (e: RPointerEvent<HTMLDivElement>) => {
    if (grip.current?.id !== e.pointerId) return;
    grip.current = null; e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const narrow = viewport.w < 340, tiny = viewport.w < 190;
  const real = natural ? `${natural.w} × ${natural.h}` : '';
  return <section ref={surface} className="ps-pinned" tabIndex={0} aria-label="Capture épinglée, flèches pour déplacer"
    onContextMenu={e => { e.preventDefault(); void openMenu(e.clientX, e.clientY); }}
    onWheel={e => { if (!e.ctrlKey) return; e.preventDefault(); void resize((Math.round(size / 10) + (e.deltaY < 0 ? 1 : -1)) * 10); }}
    onKeyDown={e => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') { e.preventDefault(); if (menu) setMenu(null); else void close(); return; }
      if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); void act('copy'); return; }
      if (e.ctrlKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); void act('save'); return; }
      if (e.key === '0' && !e.altKey) { e.preventDefault(); void resize(100); return; }
      if (e.ctrlKey && (e.key === '+' || e.key === '=')) { e.preventDefault(); void resize(size + 10); return; }
      if (e.ctrlKey && e.key === '-') { e.preventDefault(); void resize(size - 10); return; }
      if (e.ctrlKey || e.altKey || e.metaKey || menu) return;
      const direction = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, string>)[e.key];
      if (!direction) return;
      e.preventDefault(); nudge(direction, e.shiftKey);
    }}>
    <div ref={frame} className="pt-frame ps-anim-pop-in" onPointerDown={down}>
      {source ? <img className="pt-img" src={source} alt="Capture épinglée" draggable={false}
        onLoad={e => setNatural({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
        onError={() => setError('Image indisponible.')}
        style={{ opacity: opacity / 100 }} />
        : !error && <p role="status" className="pt-loading t-sm">Chargement…</p>}
      <div className="ps-float pt-bar" role="toolbar" aria-label="Capture épinglée">
        <IconButton icon="close" size="sm" label="Fermer (Échap)" onClick={() => void close()} />
        {!narrow && <>
          <span className="ps-divider" />
          <Icon name="opacity" size={14} className="t-2" />
          <input className="pt-opacity" type="range" min={20} max={100} step={5} value={opacity} aria-label="Opacité" onChange={e => setOpacity(Number(e.target.value))} />
          <span className="pt-val">{opacity} %</span>
        </>}
        <span className="pt-spacer" />
        {!tiny && <>
          <IconButton icon="copy" size="sm" label="Copier (Ctrl+C)" onClick={() => void act('copy')} />
          <IconButton icon="annotate" size="sm" label="Annoter" onClick={() => void act('annotate')} />
        </>}
        <IconButton icon="more" size="sm" label="Plus d’options" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); void openMenu(r.right - 224, r.bottom + 6); }} />
      </div>
      {natural && !tiny && <span className="pt-info t-mono" data-testid="pinned-info" data-tip="Taille d’origine" data-tip-keys="0">{real} · {size} %</span>}
      <div className="pt-grip" role="separator" aria-label="Redimensionner (le ratio est conservé)" data-tip="Glisser pour redimensionner · Ctrl + molette · 0 : taille d’origine"
        onPointerDown={gripDown} onPointerMove={gripMove} onPointerUp={gripUp} onPointerCancel={gripUp} />
      {notice && <span className="ps-float pt-notice t-sm" role="status">{notice}</span>}
    </div>
    {menu && <div className="pt-menu ps-anim-pop-in" style={{ left: menu.x, top: menu.y }} onPointerDown={e => e.stopPropagation()}>
      <Menu ariaLabel="Options de la capture épinglée" items={items} />
    </div>}
    {error && <p role="alert" className="ps-float pt-error t-sm">{error}</p>}
  </section>;
}
