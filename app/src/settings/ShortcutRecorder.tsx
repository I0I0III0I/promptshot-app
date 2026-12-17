import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Badge, Button, IconButton, Kbd } from '../ds/components';
import { canonical, readKeyboard, shortcutKeys, shortcutLabel, shortcutProblem, type Modifier } from './shortcut';

export interface ShortcutRecorderProps {
  /** Nom de l'action (« Capture tout-en-un ») : étiquette accessible et messages. */
  label: string;
  /** Forme canonique (« Ctrl+Shift+S »), vide = aucun raccourci. */
  value: string;
  onChange: (value: string) => void;
  /** Un raccourci peut être retiré (sinon l'action garde toujours une combinaison). */
  optional?: boolean;
  /** Le raccourci enregistré a été refusé par Windows (badge « Conflit »). */
  conflict?: boolean;
  /** Autre action de PromptShot qui utilise déjà cette combinaison, sinon null. */
  usedBy?: (value: string) => string | null;
  /** Vérification native : « free », « ours » ou « taken » (autre application, Windows). */
  check?: (value: string) => Promise<'free' | 'ours' | 'taken'>;
  /** Pendant l'enregistrement, les raccourcis globaux de PromptShot sont suspendus. */
  onRecording?: (recording: boolean) => void;
  disabled?: boolean;
}

/**
 * Enregistreur de raccourci : touches dessinées, saisie au clavier, contrôle des combinaisons
 * réservées et des conflits (dans PromptShot et avec les autres applications).
 */
export function ShortcutRecorder({ label, value, onChange, optional, conflict, usedBy, check, onRecording, disabled }: ShortcutRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [held, setHeld] = useState<Modifier[]>([]);
  const [message, setMessage] = useState('');
  const [checking, setChecking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const messageId = useId();
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => { if (recording) box.current?.focus(); }, [recording]);

  function start() {
    if (disabled) return;
    setMessage(''); setHeld([]); setRecording(true); onRecording?.(true);
  }
  function stop(focusEdit = true) {
    setRecording(false); setHeld([]); onRecording?.(false);
    if (focusEdit) requestAnimationFrame(() => edit.current?.focus());
  }
  async function accept(next: string) {
    const problem = shortcutProblem(next);
    if (problem) { setMessage(problem); return; }
    if (next === value) { stop(); return; }
    const owner = usedBy?.(next);
    if (owner) { setMessage(`${shortcutLabel(next)} est déjà attribué à « ${owner} ».`); return; }
    if (check) {
      setChecking(true);
      try {
        const state = await check(next);
        if (!live.current) return;
        if (state === 'taken') { setMessage(`${shortcutLabel(next)} est déjà utilisé par Windows ou par une autre application.`); return; }
      } catch { if (live.current) { setMessage('Vérification impossible pour le moment. Réessayez.'); } return; }
      finally { if (live.current) setChecking(false); }
    }
    setMessage(''); stop(); onChange(next);
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!recording || checking) return;
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (e.key === 'Tab' && plain) { stop(false); return; }
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape' && plain) { setMessage(''); stop(); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && plain) {
      if (optional) { setMessage(''); stop(); onChange(''); } else setMessage('Cette action garde toujours un raccourci : saisissez une autre combinaison.');
      return;
    }
    const reading = readKeyboard(e.nativeEvent);
    if (reading.win) { setMessage('La touche Windows est réservée au système.'); setHeld(reading.modifiers); return; }
    setHeld(reading.modifiers);
    if (['Control', 'Alt', 'Shift', 'AltGraph'].includes(e.key)) return;
    if (!reading.key) { setMessage('Cette touche n’est pas prise en charge : utilisez une lettre, un chiffre, F1 à F24 ou Impr. écran.'); return; }
    void accept(canonical({ modifiers: reading.modifiers, key: reading.key }));
  }
  function onKeyUp(e: KeyboardEvent<HTMLDivElement>) {
    if (!recording) return;
    e.preventDefault();
    setHeld(readKeyboard(e.nativeEvent).modifiers);
  }

  const keys = shortcutKeys(value);
  const liveKeys = held.map(m => (m === 'Shift' ? 'Maj' : m));
  return <div className="ps-shortcut" data-state={recording ? 'recording' : conflict ? 'conflict' : value ? 'set' : 'empty'}>
    <div className="ps-shortcut__line">
      {recording ? <>
        <div ref={box} className="ps-shortcut__box" role="textbox" aria-readonly="true" tabIndex={0}
          aria-label={`Nouveau raccourci pour ${label}`} aria-describedby={message ? messageId : undefined}
          aria-busy={checking || undefined} onKeyDown={onKeyDown} onKeyUp={onKeyUp} onBlur={() => { if (!checking) stop(false); }}>
          {liveKeys.length ? <Kbd keys={[...liveKeys, '…']} /> : <span className="ps-shortcut__hint">{checking ? 'Vérification…' : 'Appuyez sur une combinaison…'}</span>}
        </div>
        <IconButton icon="close" label="Annuler l’enregistrement" onClick={() => { setMessage(''); stop(); }} />
      </> : <>
        {conflict && keys.length > 0 && <span className="ps-shortcut__keys is-conflict" aria-label={`${label} : ${shortcutLabel(value)}`}><Kbd keys={keys} /></span>}
        {!value && <span className="ps-shortcut__none">Aucun</span>}
        {conflict && <Badge tone="warn">Conflit</Badge>}
        {conflict || !value
          ? <Button ref={edit} variant="secondary" size="sm" disabled={disabled} onClick={start} aria-label={`Choisir un raccourci pour ${label}`}>Choisir…</Button>
          // Les touches dessinées sont le bouton : un clic (ou Entrée) lance l'enregistrement.
          : <button ref={edit} type="button" className="ps-shortcut__keys" disabled={disabled} onClick={start}
              aria-label={`${label} : ${shortcutLabel(value)}`} data-tip="Cliquer pour changer"><Kbd keys={keys} /></button>}
        {optional && value && !conflict && <IconButton icon="close" label={`Retirer le raccourci de ${label}`} disabled={disabled} onClick={() => { setMessage(''); onChange(''); }} />}
        {!optional && value && !conflict && <span className="ps-shortcut__spacer" aria-hidden="true" />}
      </>}
    </div>
    {message && <p id={messageId} role="alert" className="ps-shortcut__message">{message}</p>}
  </div>;
}
