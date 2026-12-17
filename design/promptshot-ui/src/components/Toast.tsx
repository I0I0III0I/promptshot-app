import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from './cx';

export type ToastTone = 'ok' | 'warn' | 'danger';
export interface ToastOptions {
  tone?: ToastTone;
  /** Une seule action (Annuler, Restaurer…). */
  action?: { label: string; onClick: () => void };
  /** ms avant fermeture ; 0 = persistant (erreurs). Défaut 3000, 6000 si action. */
  duration?: number;
}
interface ToastItem extends ToastOptions { id: number; text: string; }
interface ToastApi { show: (text: string, opts?: ToastOptions) => number; dismiss: (id: number) => void; }

const Ctx = createContext<ToastApi | null>(null);
const MAX_VISIBLE = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setItems((xs) => xs.filter((x) => x.id !== id));
  }, []);

  const show = useCallback((text: string, opts: ToastOptions = {}) => {
    const id = ++seq.current;
    // Les plus anciens sortent si la pile dépasse MAX_VISIBLE.
    setItems((xs) => [...xs, { id, text, ...opts }].slice(-MAX_VISIBLE));
    const duration = opts.duration ?? (opts.action ? 6000 : 3000);
    if (duration > 0) timers.current.set(id, setTimeout(() => dismiss(id), duration));
    return id;
  }, [dismiss]);

  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current.clear(); }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="ps-toast-viewport" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('ps-toast', t.tone && t.tone !== 'ok' && `ps-toast--${t.tone}`)} role={t.tone === 'danger' ? 'alert' : 'status'}>
            <span className="ps-dot" aria-hidden="true" />
            <span>{t.text}</span>
            {t.action ? (
              <button type="button" className="ps-btn ps-btn--secondary ps-btn--sm" onClick={() => { t.action!.onClick(); dismiss(t.id); }}>
                {t.action.label}
              </button>
            ) : <span style={{ width: 6 }} />}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Variante sans exception : null hors d'un <ToastProvider> (composants montés seuls, tests). */
export function useOptionalToast(): ToastApi | null {
  return useContext(Ctx);
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast doit être utilisé sous <ToastProvider>.');
  return v;
}
