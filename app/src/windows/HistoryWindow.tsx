import { useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { PsRoot } from '../ds/components';
import { SettingsThemeSync } from '../settings/SettingsThemeSync';
import { History } from '../history/History';

/** The native singleton has the exact backend-authorized label `history`. */
export function HistoryWindow() {
  const [closeError, setCloseError] = useState('');
  const [windowError, setWindowError] = useState('');
  function minimize() {
    getCurrentWindow().minimize().catch(error => setWindowError(`Réduction impossible : ${String(error)}`));
  }
  function maximize() {
    // Native creation/show uses Tauri throughout, keeping Tao's VISIBLE cache coherent.
    // Do not hide/show the window to simulate maximization.
    getCurrentWindow().toggleMaximize().catch(error => setWindowError(`Agrandissement impossible : ${String(error)}`));
  }
  function close() {
    getCurrentWindow().close().catch(error => setCloseError(String(error)));
  }
  return <PsRoot initial="system">
    <SettingsThemeSync />
    {closeError && <p role="alert" className="t-sm">Fermeture impossible : {closeError}</p>}
    {windowError && <p role="alert" className="t-sm">{windowError}</p>}
    <History onClose={close} onMinimize={minimize} onMaximize={maximize} />
  </PsRoot>;
}
