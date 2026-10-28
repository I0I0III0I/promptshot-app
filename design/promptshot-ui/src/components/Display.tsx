import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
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
