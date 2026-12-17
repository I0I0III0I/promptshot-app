import { useEffect, useState } from 'react';
import { animateOut } from '../capture/motion';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Button, IconButton, Kbd } from '../ds/components';
import { observeSettings } from '../settings/observe';
import { shortcutKeys } from '../settings/shortcut';
import { settingsError } from '../settings/errors';
import './Welcome.css';

/**
 * Premier lancement (S5) : carte posée au-dessus de la zone de notification. Elle dit que
 * PromptShot tourne en arrière-plan, où le retrouver et quel raccourci lance une capture.
 */
export function Welcome({ shortcut: initial }: { shortcut?: string }) {
  const [shortcut, setShortcut] = useState(initial ?? 'Ctrl+Shift+S');
  const [error, setError] = useState('');
  useEffect(() => {
    if (initial) return;
    return observeSettings(s => setShortcut(s.areaShortcut), () => {});
  }, [initial]);
  useEffect(() => {
    // Montrée une fois peinte : pas de rectangle blanc avant le rendu.
    const id = requestAnimationFrame(() => { void invoke('welcome_ready').catch(() => {}); });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(id); window.removeEventListener('keydown', onKey); };
  }, []);
  // X3 : sortie animée (jetons DS), immédiate en mouvement réduit.
  function close() { void animateOut(document.querySelector('.welcome'), 'ps-anim-pop-out', 140).then(() => getCurrentWindow().close()).catch(() => {}); }
  async function run(command: string) {
    setError('');
    try {
      await invoke(command);
      if (command !== 'welcome_try') close();
    } catch (e) { setError(settingsError(e)); }
  }
  const keys = shortcutKeys(shortcut);
  return <div className="welcome" role="dialog" aria-labelledby="welcome-title" aria-describedby="welcome-text">
    <div className="welcome__head">
      <svg width="32" height="32" viewBox="0 0 28 28" aria-hidden="true" className="welcome__logo">
        <rect width="28" height="28" rx="7" fill="currentColor" />
        <path d="M8 13V8h5M20 15v5h-5" stroke="var(--s1)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="18.5" cy="9.5" r="2.4" style={{ fill: 'var(--ps-accent)' }} />
      </svg>
      <div className="welcome__titles">
        <h1 id="welcome-title" className="t-h3">PromptShot est prêt</h1>
        <p className="t-sm t-3">Il reste discret dans la zone de notification.</p>
      </div>
      <IconButton size="sm" icon="close" label="Fermer" closeStyle onClick={close} />
    </div>
    <p id="welcome-text" className="welcome__shortcut">
      <span className="t-body t-2">Pour capturer, appuyez sur</span>
      {keys.length ? <span aria-label={keys.join(' + ')}><Kbd keys={keys} /></span> : <span className="t-body">l’icône de la zone de notification</span>}
    </p>
    <p className="t-sm t-3 welcome__hint">Clic droit sur l’icône <svg className="welcome__tray" width="14" height="14" viewBox="0 0 28 28" aria-hidden="true"><path d="M5 12V5h7M23 16v7h-7" stroke="currentColor" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /><circle cx="20" cy="8" r="3.2" fill="currentColor" /></svg> de la barre des tâches (sous <kbd className="welcome__chevron" aria-label="Afficher les icônes cachées">^</kbd> si elle est masquée) : tous les modes, l’historique et les réglages.</p>
    {error && <p className="t-sm welcome__error" role="alert">{error}</p>}
    <div className="welcome__actions">
      <Button size="sm" variant="ghost" onClick={() => void run('open_settings')}>Réglages</Button>
      <Button size="sm" variant="primary" icon="area" onClick={() => void run('welcome_try')}>Essayer maintenant</Button>
    </div>
  </div>;
}
