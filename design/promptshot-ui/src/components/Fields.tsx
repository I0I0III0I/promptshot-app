import { forwardRef, useId, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';

/* ------------------------------------------------------------------ Input */
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  help?: string;
  /** Message d'erreur : remplace l'aide et passe le champ en état erreur. */
  error?: string;
  leadingIcon?: IconName;
  /** Unité ou raccourci affiché à droite (« px », <Kbd/>…). */
  trailing?: ReactNode;
  size?: 'md' | 'sm';
  /** Police mono pour les valeurs mesurables. */
  mono?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, help, error, leadingIcon, trailing, size = 'md', mono = false, id, className, style, ...rest },
  ref,
) {
  const auto = useId();
  const inputId = id ?? auto;
  const helpId = `${inputId}-help`;
  const note = error ?? help;
  return (
    <div className={className} style={style}>
      {label && <label className="ps-label" htmlFor={inputId}>{label}</label>}
      <div className={cx('ps-input', size === 'sm' && 'ps-input--sm', error && 'is-error')}>
        {leadingIcon && <Icon name={leadingIcon} className="t-3" />}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? helpId : undefined}
          style={mono ? { fontFamily: 'var(--ps-mono)' } : undefined}
          {...rest}
        />
        {typeof trailing === 'string' ? <span className="spec">{trailing}</span> : trailing}
      </div>
      {note && <p id={helpId} className={cx('ps-help', error && 'is-error')}>{note}</p>}
    </div>
  );
});

/* ------------------------------------------------------------- Segmented */
export interface SegOption<T extends string> { value: T; label?: string; icon?: IconName; ariaLabel?: string; }

export interface SegmentedProps<T extends string> {
  options: ReadonlyArray<SegOption<T>>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  className?: string;
}

/** Groupe radio : flèches gauche/droite pour naviguer, une seule tabulation. */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel, className }: SegmentedProps<T>) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!options.length) return;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = options[(idx + d + options.length) % options.length];
    onChange(next.value);
    const btn = e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[(idx + d + options.length) % options.length];
    btn?.focus();
  };
  return (
    <div className={cx('ps-seg', className)} role="radiogroup" aria-label={ariaLabel} onKeyDown={onKey}>
      {options.map((o, i) => {
        const on = i === idx;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel ?? (o.label ? undefined : o.value)}
            tabIndex={on ? 0 : -1}
            className={cx(on && 'is-on')}
            onClick={() => onChange(o.value)}
          >
            {o.icon && <Icon name={o.icon} size={14} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- Toggle */
export interface ToggleProps { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; }

export function Toggle({ checked, onChange, label, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={cx('ps-toggle', checked && 'is-on')}
      onClick={() => onChange(!checked)}
    />
  );
}

/** Ligne de réglage : libellé à gauche (tronqué proprement), contrôle à droite. */
export function SettingRow({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="ps-row" style={{ minHeight: 48, padding: '8px 0', borderBottom: '1px solid var(--line)', gap: 24 }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span className="t-body t-trunc">{label}</span>
        {description && <span className="t-sm t-3">{description}</span>}
      </div>
      <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 8 }}>{children}</div>
    </div>
  );
}

/* ------------------------------------------------------ Checkbox / Radio */
export interface CheckboxProps { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean; }

export function Checkbox({ checked, onChange, label, disabled }: CheckboxProps) {
  return (
    <label className="ps-choice" style={disabled ? { opacity: 0.38, pointerEvents: 'none' } : undefined}>
      <input type="checkbox" className="ps-sr" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={cx('ps-check', checked && 'is-on')} aria-hidden="true">{checked && <Icon name="check" size={14} />}</span>
      {label}
    </label>
  );
}

export interface RadioProps { name: string; checked: boolean; onChange: () => void; label: ReactNode; }

export function Radio({ name, checked, onChange, label }: RadioProps) {
  return (
    <label className="ps-choice">
      <input type="radio" className="ps-sr" name={name} checked={checked} onChange={onChange} />
      <span className={cx('ps-radio', checked && 'is-on')} aria-hidden="true" />
      {label}
    </label>
  );
}

/* ---------------------------------------------------------------- Slider */
export interface SliderProps {
  value: number;
  onChange: (v: number) => void;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  /** Formatage de la valeur affichée à droite (ex. v => `${v} px`). Null pour la masquer. */
  format?: ((v: number) => string) | null;
}

/** Visuel du design system + input range natif invisible (clavier, lecteurs d'écran). */
export function Slider({ value, onChange, label, min = 0, max = 100, step = 1, format = (v) => String(v) }: SliderProps) {
  const span = max - min;
  const clamped = Math.min(max, Math.max(min, value));
  const pct = span > 0 ? ((clamped - min) / span) * 100 : 0;
  return (
    <div className="ps-row">
      <span className="t-sm t-2" style={{ width: 72, flex: 'none' }}>{label}</span>
      <div className="ps-slider">
        <div className="ps-slider__track" />
        <div className="ps-slider__fill" style={{ width: `${pct}%` }} />
        <div className="ps-slider__thumb" style={{ left: `${pct}%` }} />
        <input
          className="ps-slider__input"
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={clamped}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>
      {format && <span className="t-mono" style={{ width: 40, textAlign: 'right', flex: 'none' }}>{format(clamped)}</span>}
    </div>
  );
}
