import { cx } from './cx';

/** Liste exhaustive des icônes définies dans promptshot.css (classes .i-<nom>). */
export const ICONS = [
  'area', 'window', 'screen', 'timer', 'scroll', 'ocr', 'qr', 'pin', 'history', 'settings',
  'copy', 'save', 'annotate', 'close', 'crop', 'pixelate', 'arrow', 'curve', 'blur', 'spotlight',
  'counter', 'pencil', 'highlighter', 'rectfill', 'rect', 'line', 'ellipse', 'text', 'eyedropper',
  'undo', 'redo', 'rotate', 'flip', 'grip', 'background', 'lock', 'opacity', 'trash', 'filter',
  'search', 'chevron', 'check', 'plus', 'minus', 'max', 'more', 'folder', 'image', 'info', 'restore',
  'monitors', 'ratio', 'padding', 'align', 'wand', 'sun', 'moon', 'keyboard', 'loupe', 'freeze',
  'crosshair', 'layers', 'share', 'file', 'apps', 'resize', 'star', 'warn', 'cursor', 'hand',
  'eye', 'eye-off', 'unlock', 'sidebar',
] as const;

export type IconName = (typeof ICONS)[number];
export type IconSize = 14 | 16 | 20 | 24;

export interface IconProps {
  name: IconName;
  size?: IconSize;
  className?: string;
  /** Si fourni, l'icône est annoncée (role="img"). Sinon elle est décorative. */
  label?: string;
}

/** Icône monochrome (currentColor) rendue par masque CSS : trait 1.6, grille 24. */
export function Icon({ name, size = 16, className, label }: IconProps) {
  return (
    <i
      className={cx('i', `i-${name}`, size !== 16 && `i-${size}`, className)}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
