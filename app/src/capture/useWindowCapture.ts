import { useEffect, useRef, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { captureApi } from './api';
import { friendly } from './messages';
import { reported } from '../ipc';

type Operation = {
  transparent: boolean; id?: number; dispatched: boolean; cancelled: boolean;
  settled: boolean; unlisten: UnlistenFn[];
};
type Result = { requestId: number; transparent?: boolean; mode?: string; error?: string };

/** Owns only native-issued reservation IDs. No PNG/path delivery or alpha fabrication in JS. */
export function useWindowCapture(onEnd: () => void, sessionId?: string) {
  const live = useRef(true);
  const operation = useRef<Operation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [consumed, setConsumed] = useState(false);
  const current = (op: Operation) => live.current && operation.current === op;
  const release = (op: Operation) => { op.unlisten.splice(0).forEach(fn => fn()); };
  const close = async (op: Operation, dismiss = false) => {
    if (!current(op)) return;
    // Dispatch/terminal visibility is native and serialized with request retirement.
    // Explicit error dismissal is scoped by ID + caller + native selection generation.
    if (dismiss && op.id !== undefined) await captureApi.dismissWindowTransparent(op.id);
    if (current(op)) onEnd();
  };
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      const op = operation.current;
      if (!op) return;
      op.cancelled = true; release(op);
      if (op.id !== undefined && !op.settled) void captureApi.cancelWindowTransparent(op.id).catch(reported('libération de la capture de fenêtre transparente'));
    };
  }, []);
  const capture = async (hwnd: number, transparent: boolean, presentationShadow?: boolean) => {
    if (operation.current || consumed) return;
    const op: Operation = { transparent, dispatched: false, cancelled: false, settled: false, unlisten: [] };
    operation.current = op; setBusy(true); setError('');
    try {
      if (!transparent) {
        await captureApi.finishWindow(hwnd, presentationShadow, sessionId);
        if (current(op)) onEnd();
        return;
      }
      const terminal = (kind: 'done' | 'error' | 'cancelled', result: Result) => {
        if (!current(op) || op.settled || op.id === undefined || result.requestId !== op.id) return;
        if (kind === 'done' && (result.transparent !== true || result.mode !== 'window')) return;
        op.settled = true; release(op); setBusy(false);
        if (kind === 'error') {
          setConsumed(true);
          console.debug('[PromptShot] capture transparente', result.error);
          setError('Cette fenêtre ne peut pas être capturée avec sa transparence. Fermez, puis choisissez « Opaque ».');

        } else void close(op).catch(e => { if (current(op)) setError(friendly(e, 'La fenêtre de capture ne s’est pas refermée. Appuyez sur Échap.')); });
      };
      for (const [name, kind] of [['capture-done', 'done'], ['window-transparent-error', 'error'], ['window-transparent-cancelled', 'cancelled']] as const) {
        const un = await listen<Result>(name, event => terminal(kind, event.payload));
        if (!current(op)) { un(); return; }
        op.unlisten.push(un);
      }
      const started = await listen<{ sessionId: string; requestId: number }>('window-transparent-started', ({ payload }) => {
        if (current(op) && !op.settled && payload.requestId === op.id && (sessionId === undefined || payload.sessionId === sessionId)) {
          op.dispatched = true; setConsumed(true);
        }
      });
      if (!current(op)) { started(); return; }
      op.unlisten.push(started);
      const id = await captureApi.reserveWindowTransparent(hwnd, sessionId);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Cette fenêtre n’est plus disponible. Choisissez-la à nouveau.');
      op.id = id;
      if (!current(op) || op.cancelled) {
        await captureApi.cancelWindowTransparent(id);
        if (current(op)) {
          // Scoped reservation cancellation does NOT end the native Window selection.
          // Keep it usable; closing it would strand an active native session.
          op.settled = true; release(op); operation.current = null; setBusy(false);
          setError('Demande annulée. Choisissez une fenêtre ou Échap pour fermer la sélection.');
        }
        return;
      }
      // Submission is reversible until native acceptance, not itself consumption.
      await captureApi.finishWindowTransparent(id, sessionId, presentationShadow);
      if (current(op) && !op.settled) { op.dispatched = true; setConsumed(true); }

    } catch (e) {
      // Correlated terminal events are authoritative, even before IPC acknowledgement.
      if (op.settled) return;
      release(op);
      if (op.id !== undefined && !op.settled) void captureApi.cancelWindowTransparent(op.id).catch(reported('libération de la capture de fenêtre transparente'));
      op.settled = true;
      if (current(op)) {
        setBusy(false); setError(friendly(e, 'La fenêtre n’a pas pu être capturée. Réessayez.'));
        if (op.dispatched) { setConsumed(true); }
        else { setConsumed(false); operation.current = null; }
      }
    }
  };
  const cancel = async () => {
    const op = operation.current;
    if (op) {
      if (!op.transparent) { setError('La capture de la fenêtre est en cours : patientez un instant.'); return; }
      if (op.settled) { try { await close(op, true); } catch (e) { if (current(op)) setError(friendly(e, 'Fermeture impossible. Réessayez.')); } return; }
      if (op.cancelled) return;
      op.cancelled = true;
      if (op.id === undefined) return; // reservation reply will cancel its own ID, never a newer session
      try {
        await captureApi.cancelWindowTransparent(op.id);
        // After dispatch wait for the native terminal event, not just cancel acknowledgement.
      } catch (e) { if (current(op)) { op.cancelled = false; setError(friendly(e, 'Annulation impossible : la capture est déjà partie.')); } }
      return;
    }
    const idle: Operation = { transparent: false, dispatched: false, cancelled: false, settled: false, unlisten: [] };
    operation.current = idle; setBusy(true);
    try { await captureApi.cancelSelection(sessionId); if (current(idle)) onEnd(); }
    catch (e) { if (current(idle)) { operation.current = null; setBusy(false); setError(friendly(e, 'La fenêtre n’a pas pu être capturée. Réessayez.')); } }
  };
  return { capture, cancel, busy, error, consumed };
}
