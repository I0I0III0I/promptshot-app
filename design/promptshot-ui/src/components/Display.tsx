import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';

/* ---------------------------------------------------------------- Kbd */
/** Touche clavier. Passer un tableau pour une combinaison : ['Ctrl','Maj','S']. */
export function Kbd({ keys }: { keys: string | string[] }) {
  const list = Array.isArray(keys) ? keys : [keys];
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      {list.map((k) => <kbd key={k} className="ps-kbd">{k}</kbd>)}
    </span>
  );
}

/* -------------------------------------------------------------- Badge */
export type BadgeTone = 'neutral' | 'accent' | 'warn' | 'danger';
export function Badge({ tone = 'neutral', icon, children }: { tone?: BadgeTone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={cx('ps-badge', tone !== 'neutral' && `ps-badge--${tone}`)} style={icon ? { gap: 4 } : undefined}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

/* --------------------------------------------------------------- Chip */
export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={cx('ps-chip', selected && 'is-on')} aria-pressed={selected} onClick={onClick}>
      {children}
    </button>
  );
}

/* ------------------------------------------------------------- Swatch */
export function Swatch({ color, name, selected, onClick, size = 20 }: { color: string; name: string; selected: boolean; onClick: () => void; size?: number }) {
  return (
    <button
      type="button"
      className={cx('ps-swatch', selected && 'is-on')}
      style={{ background: color, width: size, height: size }}
      aria-label={name}
      aria-pressed={selected}
      title={name}
      onClick={onClick}
    />
  );
}

/* ----------------------------------------------------------- Skeleton */
/** Shimmer uniquement pendant un chargement réel. Démontez-le dès que les données arrivent. */
export function Skeleton({ width = '100%', height = 12, radius, style }: { width?: number | string; height?: number | string; radius?: number; style?: CSSProperties }) {
  return <div className="ps-skel" aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />;
}

/* ---------------------------------------------------------------- Tip */
/** Bulle d'infobulle (visuel). Le positionnement est à confier à Floating UI. */
export function Tip({ children, keys }: { children: ReactNode; keys?: string | string[] }) {
  return (
    <span className="ps-tip" role="tooltip">
      {children}
      {keys && <Kbd keys={keys} />}
    </span>
  );
}

/* ---------------------------------------------------------- TipLayer */
interface TipState { text: string; keys?: string[]; anchor: DOMRect; }
/**
 * Infobulles du design system pour tout élément portant `data-tip` (et `data-tip-keys`,
 * raccourci séparé par « + »). Montée une fois par PsRoot : remplace les infobulles
 * natives (`title`) par la bulle `.ps-tip`, placée sous l'élément (au-dessus s'il manque
 * de place), jamais coupée par un conteneur défilant. Délai 450 ms, 0 ms d'une bulle à l'autre.
 */
export function TipLayer() {
  const [tip, setTip] = useState<TipState | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    let warmUntil = 0;
    const hide = () => {
      if (timer) clearTimeout(timer);
      if (current) warmUntil = performance.now() + 300;
      current = null; setTip(null);
    };
    const open = (el: Element, immediate: boolean) => {
      if (el === current) return;
      if (timer) clearTimeout(timer);
      current = el;
      const show = () => {
        if (current !== el || !el.isConnected) return;
        const text = el.getAttribute('data-tip');
        if (!text) return;
        const keys = el.getAttribute('data-tip-keys')?.split('+').filter(Boolean);
        setPos(null);
        setTip({ text, keys: keys?.length ? keys : undefined, anchor: el.getBoundingClientRect() });
      };
      if (immediate || performance.now() < warmUntil) show(); else timer = setTimeout(show, 450);
    };
    const target = (e: Event) => (e.target instanceof Element ? e.target.closest('[data-tip]') : null);
    const over = (e: PointerEvent) => { const el = target(e); if (el) open(el, false); else if (current) hide(); };
    const focus = (e: FocusEvent) => { const el = target(e); if (el && (el as HTMLElement).matches?.(':focus-visible')) open(el, true); };
    const blur = (e: FocusEvent) => { if (target(e) === current) hide(); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && current) hide(); };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', blur);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', blur);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);
  useLayoutEffect(() => {
    const el = bubble.current;
    if (!tip || !el) return;
    const w = el.offsetWidth, h = el.offsetHeight, gap = 8, margin = 6;
    const vw = window.innerWidth, vh = window.innerHeight, a = tip.anchor;
    const below = a.bottom + gap + h <= vh - margin || a.top - gap - h < margin;
    const left = Math.min(Math.max(margin, a.left + a.width / 2 - w / 2), Math.max(margin, vw - w - margin));
    setPos({ left, top: below ? a.bottom + gap : a.top - gap - h });
  }, [tip]);
  if (!tip) return null;
  return (
    <span ref={bubble} className="ps-tip ps-tip--float" role="tooltip"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? undefined : 'hidden' }}>
      {tip.text}
      {tip.keys && <Kbd keys={tip.keys} />}
    </span>
  );
}

/* --------------------------------------------------------------- Menu */
export interface MenuItemDef {
  label: string;
  icon?: IconName;
  keys?: string | string[];
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}
export type MenuEntry = MenuItemDef | 'separator';

/** Menu vertical : flèches haut/bas, Entrée pour valider. */
export function Menu({ items, ariaLabel, style }: { items: MenuEntry[]; ariaLabel: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? []);
    if (!btns.length) return;
    const cur = btns.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (cur + 1) % btns.length : (cur - 1 + btns.length) % btns.length;
    btns[next].focus();
  };
  return (
    <div ref={ref} className="ps-menu" role="menu" aria-label={ariaLabel} onKeyDown={onKey} style={style}>
      {items.map((it, i) =>
        it === 'separator' ? (
          <div key={`sep-${i}`} className="ps-menu__sep" role="separator" />
        ) : (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            className="ps-menu__item"
            style={{ width: '100%', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'left', color: it.danger ? 'var(--danger)' : undefined, opacity: it.disabled ? 0.38 : undefined }}
            onClick={it.onSelect}
          >
            {it.icon && <Icon name={it.icon} className={it.danger ? undefined : 't-2'} />}
            <span className="t-trunc" style={{ flex: 1 }}>{it.label}</span>
            {it.keys && <Kbd keys={it.keys} />}
          </button>
        ),
      )}
    </div>
  );
}
