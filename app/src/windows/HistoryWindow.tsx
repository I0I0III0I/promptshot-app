import { useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { PsRoot } from '../ds/components';
import { SettingsThemeSync } from '../settings/SettingsThemeSync';
import { History } from '../history/History';
import { animateOut } from '../capture/motion';

/** The native singleton has the exact backend-authorized label `history`. */
export function HistoryWindow() {
  const [closeError, setCloseError] = useState('');
  const [windowError, setWindowError] = useState('');
  function minimize() {
    getCurrentWindow().minimize().catch(error => { console.debug('[PromptShot] historique', error); setWindowError('La fenêtre n’a pas pu être réduite. Réessayez.'); });
  }
  function maximize() {
    // Native creation/show uses Tauri throughout, keeping Tao's VISIBLE cache coherent.
    // Do not hide/show the window to simulate maximization.
    getCurrentWindow().toggleMaximize().catch(error => { console.debug('[PromptShot] historique', error); setWindowError('La fenêtre n’a pas pu être agrandie. Réessayez.'); });
  }
  function close() {
    // X3 : sortie animée (jetons DS), immédiate en mouvement réduit.
    const el = document.querySelector('.history-window');
    void animateOut(el, 'ps-anim-pop-out', 140).then(() => getCurrentWindow().close()).catch(error => {
      el?.classList.remove('ps-anim-pop-out'); console.debug('[PromptShot] historique', error); setCloseError('La fenêtre n’a pas pu être fermée. Réessayez ou appuyez sur Échap.'); });
  }
  return <PsRoot initial="system">
    <SettingsThemeSync />
    {closeError && <p role="alert" className="t-sm">{closeError}</p>}
    {windowError && <p role="alert" className="t-sm">{windowError}</p>}
    <History onClose={close} onMinimize={minimize} onMaximize={maximize} />
  </PsRoot>;
}
