import { type CSSProperties, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';
import { IconButton } from './Button';

/* -------------------------------------------------------------- Glass */
/**
 * Verre liquide + grain. Budget : UNE surface flottante par écran
 * (barre d'outils de l'éditeur, HUD de capture, barre de sélection).
 */
export function Glass({ children, className, style, role, ariaLabel }: { children: ReactNode; className?: string; style?: CSSProperties; role?: string; ariaLabel?: string }) {
  return (
    <div className={cx('ps-glass', className)} style={style} role={role} aria-label={ariaLabel}>
      <svg className="ps-grain" aria-hidden="true" focusable="false">
        <rect width="100%" height="100%" filter="url(#ps-noise)" />
      </svg>
      {children}
    </div>
  );
}

/** Barre flottante standard (44 px, rayon 12) bâtie sur Glass. */
export function FloatingBar({ children, ariaLabel, style }: { children: ReactNode; ariaLabel: string; style?: CSSProperties }) {
  return (
    <Glass role="toolbar" ariaLabel={ariaLabel} style={{ height: 'var(--ps-bar)', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 2, padding: '0 6px', ...style }}>
      {children}
    </Glass>
  );
}

export function Divider() {
  return <span className="ps-divider" style={{ margin: '0 4px' }} aria-hidden="true" />;
}

/* ----------------------------------------------------------- TitleBar */
export interface TitleBarProps {
  title: string;
  icon?: IconName;
  /** Zone d'actions à droite (avant les contrôles de fenêtre). */
  actions?: ReactNode;
  /** Infos discrètes après le titre (état d'enregistrement…). */
  meta?: ReactNode;
  onMinimize?: () => void;
  onMaximize?: () => void;
  onClose: () => void;
}

/**
 * Barre de titre maison (40 px). Avec Tauri : `decorations: false` dans la config
 * de la fenêtre ; data-tauri-drag-region rend la barre déplaçable.
 */
export function TitleBar({ title, icon, actions, meta, onMinimize, onMaximize, onClose }: TitleBarProps) {
  return (
    <header className="ps-titlebar" data-tauri-drag-region style={{ gap: 10 }}>
      {icon && <Icon name={icon} />}
      <span className="ps-titlebar__title" style={{ maxWidth: 360 }} title={title} data-tauri-drag-region>{title}</span>
      {meta}
      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }} data-no-drag>
        {actions}
      </div>
      <div className="ps-wc" style={{ marginLeft: actions ? 0 : 'auto' }} data-no-drag>
        {onMinimize && <IconButton icon="minus" label="Réduire" onClick={onMinimize} />}
        {onMaximize && <IconButton icon="max" label="Agrandir" onClick={onMaximize} />}
        <IconButton icon="close" label="Fermer" closeStyle onClick={onClose} />
      </div>
    </header>
  );
}

/* ------------------------------------------------------------- Panel */
export function PanelSection({ title, aside, children, last }: { title?: string; aside?: ReactNode; children: ReactNode; last?: boolean }) {
  return (
    <section className="ps-section" style={last ? { borderBottom: 0 } : undefined}>
      {(title || aside) && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {title && <p className="t-cap">{title}</p>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/* ----------------------------------------------------------- EmptyState */
/** Seul cas où le contenu est centré. Une seule action. */
export function EmptyState({ icon, title, text, action }: { icon: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, textAlign: 'center', padding: 32 }}>
      <span style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--s3)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--tx-2)' }}>
        <Icon name={icon} size={20} />
      </span>
      <p className="t-h3">{title}</p>
      {text && <p className="t-sm t-3" style={{ maxWidth: 280 }}>{text}</p>}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  );
}
