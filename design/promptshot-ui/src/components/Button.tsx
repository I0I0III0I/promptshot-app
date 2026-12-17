import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ControlSize = 'md' | 'sm';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Une seule action primary par vue. */
  variant?: ButtonVariant;
  size?: ControlSize;
  icon?: IconName;
  /** Remplace l'icône par un spinner et bloque les clics, sans griser le bouton. */
  loading?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, loading = false, className, children, type = 'button', onClick, ...rest },
  ref,
) {
  const handle = (e: MouseEvent<HTMLButtonElement>) => {
    if (loading) { e.preventDefault(); return; }
    onClick?.(e);
  };
  return (
    <button
      ref={ref}
      type={type}
      className={cx('ps-btn', `ps-btn--${variant}`, size === 'sm' && 'ps-btn--sm', className)}
      aria-busy={loading || undefined}
      onClick={handle}
      {...rest}
    >
      {loading ? <span className="ps-spinner" aria-hidden="true" /> : icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Obligatoire : bouton sans texte visible. */
  label: string;
  size?: ControlSize;
  /** Outil actif (fond accent). */
  active?: boolean;
  /** Survol rouge, pour fermer une fenêtre. */
  closeStyle?: boolean;
  /** Raccourci affiché dans l'infobulle du design system (« A », ['Ctrl', 'Z']…). */
  shortcut?: string | string[];
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, size = 'md', active = false, closeStyle = false, shortcut, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      data-tip={label}
      data-tip-keys={shortcut ? (Array.isArray(shortcut) ? shortcut : [shortcut]).join('+') : undefined}
      aria-keyshortcuts={shortcut ? (Array.isArray(shortcut) ? shortcut : [shortcut]).join('+').replace('Maj', 'Shift') : undefined}
      aria-pressed={active || undefined}
      className={cx('ps-iconbtn', size === 'sm' && 'ps-iconbtn--sm', active && 'is-active', closeStyle && 'ps-iconbtn--close', className)}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 16 : 20} />
    </button>
  );
});

export interface GooeyButtonProps {
  label: string;
  icon?: IconName;
  onClick: () => void;
  /** Action liée qui se détache au survol (goutte). */
  secondaryIcon: IconName;
  secondaryLabel: string;
  onSecondary: () => void;
  /** Largeur de l'action principale en px (défaut 96). */
  width?: number;
  className?: string;
}

/**
 * Variante « gooey » du bouton primary : nécessite <PsDefs/> (monté par PsRoot).
 * Statique avec prefers-reduced-motion : l'action secondaire reste visible.
 */
export function GooeyButton({ label, icon, onClick, secondaryIcon, secondaryLabel, onSecondary, width = 96, className }: GooeyButtonProps) {
  return (
    <div className={cx('ps-goo', className)} style={{ ['--w' as string]: `${width}px` }}>
      <div className="ps-goo__shapes" aria-hidden="true">
        <span className="ps-goo__main" />
        <span className="ps-goo__drop" />
      </div>
      <div className="ps-goo__content">
        <button type="button" className="ps-btn" onClick={onClick}>
          {icon && <Icon name={icon} />}
          {label}
        </button>
        <button type="button" className="ps-goo__side" onClick={onSecondary} aria-label={secondaryLabel} data-tip={secondaryLabel}>
          <Icon name={secondaryIcon} />
        </button>
      </div>
    </div>
  );
}
