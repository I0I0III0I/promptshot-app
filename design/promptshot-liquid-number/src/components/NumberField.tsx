import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { commitText, format, parse, snap, type NumberSpec } from '../lib/numberUtils';

export interface NumberFieldProps {
  value: number;
  onChange: (v: number) => void;
  label: string;
  /** « chevrons » : flèches empilées, panneaux denses. « plusminus » : boutons − / +, valeur isolée. */
  variant?: 'chevrons' | 'plusminus';
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  locale?: string;
  disabled?: boolean;
  /** Masque le libellé visuel (il reste annoncé). */
  hideLabel?: boolean;
  /** Élément ajouté à droite du champ (ex. cadenas de ratio). */
  trailing?: ReactNode;
  className?: string;
}

const HOLD_DELAY = 400, REPEAT_START = 80, REPEAT_MIN = 30, SCRUB_PX = 4, WHEEL_THROTTLE = 40, NOTE_MS = 2600;

/**
 * Champ numérique PromptShot.
 * Clic = 1 pas · maintien = répétition qui accélère · Maj = ×10 · ↑ ↓ / Page / Début / Fin ·
 * molette sur champ actif uniquement · glisser sur le libellé · saisie libre (« 1 280 », « 2,5 s »).
 */
export function NumberField({
  value, onChange, label, variant = 'chevrons', min = 0, max = 100, step = 1, decimals = 0, unit = '',
  locale = 'fr-FR', disabled = false, hideLabel = false, trailing, className,
}: NumberFieldProps) {
  const spec: NumberSpec = { min, max, step, decimals };
  const id = 'nf-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const helpId = id + '-help';
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [roll, setRoll] = useState<{ n: number; dir: 'up' | 'down' } | null>(null);
  const [note, setNote] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [pressed, setPressed] = useState<'up' | 'down' | null>(null);

  // Refs pour les gestionnaires longue durée (maintien, glisser, molette) : toujours la dernière valeur.
  const live = useRef({ value, onChange, spec, focused, disabled });
  live.current = { value, onChange, spec, focused, disabled };
  const hold = useRef<{ t: ReturnType<typeof setTimeout>; up: () => void } | null>(null);
  const noteT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWheel = useRef(0);

  const showNote = (n: typeof note) => {
    if (noteT.current) clearTimeout(noteT.current);
    setNote(n);
    if (n) noteT.current = setTimeout(() => setNote(null), NOTE_MS);
  };

  const apply = (raw: number, dir?: 'up' | 'down') => {
    const { value: cur, onChange: cb, spec: sp } = live.current;
    const v = snap(raw, sp);
    if (v === cur) return;
    cb(v);
    setRoll((r) => ({ n: (r?.n ?? 0) + 1, dir: dir ?? (v > cur ? 'up' : 'down') }));
    if (live.current.focused) setDraft(format(v, sp.decimals, locale));
  };
  const bump = (dir: 1 | -1, mult: number) => {
    const { value: cur, spec: sp } = live.current;
    apply(cur + dir * sp.step * mult, dir > 0 ? 'up' : 'down');
  };

  const stopHold = () => {
    if (!hold.current) return;
    clearTimeout(hold.current.t);
    window.removeEventListener('pointerup', hold.current.up);
    window.removeEventListener('pointercancel', hold.current.up);
    hold.current = null;
    setPressed(null);
  };
  useEffect(() => () => { stopHold(); if (noteT.current) clearTimeout(noteT.current); }, []);

  const press = (dir: 1 | -1) => (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || live.current.disabled) return;
    e.preventDefault();                       // la flèche ne prend pas le focus : la saisie reste dans le champ
    const mult = e.shiftKey ? 10 : 1;
    stopHold();
    bump(dir, mult);
    setPressed(dir > 0 ? 'up' : 'down');
    let i = 0;
    const rep = () => { bump(dir, mult); i++; if (hold.current) hold.current.t = setTimeout(rep, Math.max(REPEAT_MIN, REPEAT_START - i * 5)); };
    const up = () => stopHold();
    hold.current = { t: setTimeout(rep, HOLD_DELAY), up };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const scrub = (e: RPointerEvent<HTMLLabelElement>) => {
    if (e.button !== 0 || disabled) return;
    e.preventDefault();
    const start = e.clientX, v0 = value;
    const move = (ev: PointerEvent) => apply(v0 + Math.round((ev.clientX - start) / SCRUB_PX) * step * (ev.shiftKey ? 10 : 1));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* Molette : listener non passif pour empêcher le panneau de défiler pendant l'ajustement. */
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!live.current.focused || live.current.disabled) return;   // jamais sur un champ simplement survolé
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel.current < WHEEL_THROTTLE) return;
      lastWheel.current = now;
      bump(e.deltaY < 0 ? 1 : -1, e.shiftKey ? 10 : 1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /** Valide la saisie. keepEditing : reste dans le champ (Entrée) avec la valeur retenue affichée. */
  const commit = (keepEditing = false) => {
    if (draft === null) return;
    const r = commitText(draft, spec, unit, locale, value);
    let final = value;
    if (r.ok) { final = snap(r.value, spec); apply(r.value); showNote(r.note ?? null); } else showNote(r.note);
    setDraft(keepEditing ? format(final, decimals, locale) : null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const m = e.shiftKey ? 10 : 1;
    const fromDraft = () => {                 // ↑/↓ après une saisie valide : on part de la valeur tapée
      if (draft === null) return;
      const n = parse(draft, unit);
      if (n !== null) live.current.value = snap(n, spec);
    };
    switch (e.key) {
      case 'ArrowUp': e.preventDefault(); fromDraft(); bump(1, m); break;
      case 'ArrowDown': e.preventDefault(); fromDraft(); bump(-1, m); break;
      case 'PageUp': e.preventDefault(); bump(1, 10); break;
      case 'PageDown': e.preventDefault(); bump(-1, 10); break;
      case 'Home': e.preventDefault(); apply(min, 'down'); break;
      case 'End': e.preventDefault(); apply(max, 'up'); break;
      case 'Enter': e.preventDefault(); commit(true); break;
      case 'Escape': e.preventDefault(); setDraft(null); input.current?.blur(); break;
    }
  };

  const err = note?.kind === 'error';
  const editing = focused && draft !== null;
  const shown = editing ? draft : format(value, decimals, locale) + (variant === 'plusminus' && unit ? ' ' + unit : '');
  const rollCls = roll && !editing ? `ps-roll-${roll.dir}-${roll.n % 2 ? 'a' : 'b'}` : undefined;
  const atMin = value <= min, atMax = value >= max;

  const inputEl = (
    <input
      ref={input}
      id={id}
      className={rollCls}
      value={shown}
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      role="spinbutton"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={`${format(value, decimals, locale)}${unit ? ' ' + unit : ''}`}
      aria-invalid={err || undefined}
      aria-describedby={note ? helpId : undefined}
      disabled={disabled}
      onFocus={() => { setFocused(true); live.current.focused = true; setDraft(format(value, decimals, locale)); }}
      onBlur={() => { commit(); setFocused(false); live.current.focused = false; }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={onKeyDown}
    />
  );

  return (
    <div className={className} style={{ display: 'flex', flexDirection: 'column', gap: 6, opacity: disabled ? 0.38 : undefined }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <label
          htmlFor={id}
          className={hideLabel ? 'ps-sr' : 'ps-scrub t-body t-2 t-trunc'}
          style={hideLabel ? undefined : { flex: variant === 'plusminus' ? 1 : '0 0 96px' }}
          onPointerDown={scrub}
          title="Glisser horizontalement pour ajuster"
        >
          {label}
        </label>
        {variant === 'chevrons' ? (
          <div className={['ps-input', 'ps-num', err && 'is-error'].filter(Boolean).join(' ')} style={{ flex: 1, minWidth: 0 }}>
            {inputEl}
            {unit && <span className="ps-num__unit">{unit}</span>}
            <div className="ps-num__arrows">
              <button type="button" tabIndex={-1} aria-label={`Augmenter ${label}`} disabled={disabled || atMax}
                className={['ps-num__arrow', 'ps-num__arrow--up', pressed === 'up' && 'is-press'].filter(Boolean).join(' ')} onPointerDown={press(1)}>
                <i className="i i-chevron" aria-hidden="true" />
              </button>
              <button type="button" tabIndex={-1} aria-label={`Diminuer ${label}`} disabled={disabled || atMin}
                className={['ps-num__arrow', pressed === 'down' && 'is-press'].filter(Boolean).join(' ')} onPointerDown={press(-1)}>
                <i className="i i-chevron" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className={['ps-num-pm', err && 'is-error'].filter(Boolean).join(' ')}>
            <button type="button" tabIndex={-1} aria-label={`Diminuer ${label}`} disabled={disabled || atMin}
              className={['ps-iconbtn', pressed === 'down' && 'is-press'].filter(Boolean).join(' ')} onPointerDown={press(-1)}>
              <i className="i i-minus i-14" aria-hidden="true" />
            </button>
            {inputEl}
            <button type="button" tabIndex={-1} aria-label={`Augmenter ${label}`} disabled={disabled || atMax}
              className={['ps-iconbtn', pressed === 'up' && 'is-press'].filter(Boolean).join(' ')} onPointerDown={press(1)}>
              <i className="i i-plus i-14" aria-hidden="true" />
            </button>
          </div>
        )}
        {trailing}
      </div>
      {note && <p id={helpId} className={['ps-help', err && 'is-error'].filter(Boolean).join(' ')} role={err ? 'alert' : 'status'} style={{ margin: variant === 'chevrons' ? '0 0 0 108px' : 0 }}>{note.text}</p>}
    </div>
  );
}
