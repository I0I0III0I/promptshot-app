import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './ds/styles/promptshot.css';
import './fonts.css';
import { PsRoot, ToastProvider } from './ds/components';
import { routeOf } from './route';
import { Hub } from './windows/Hub';
import { HistoryWindow } from './windows/HistoryWindow';
import { Settings } from './windows/Settings';
import { Welcome } from './windows/Welcome';
import { SettingsThemeSync } from './settings/SettingsThemeSync';
import { Overlay } from './capture/Overlay';
import { QuickAccess } from './quick/QuickAccess';
import { Pinned } from './pinned/Pinned';
// Éditeur (et Konva) chargé à part : les autres fenêtres ne le chargent pas (mémoire au repos).
const EditorWindow = lazy(() => import('./editor/Editor').then((m) => ({ default: m.EditorWindow })));

const route = routeOf(location.search);

createRoot(document.getElementById('root')!).render(
  route.kind === 'overlay' ? (
    // L'overlay de capture est toujours en thème sombre (prototype : écran figé + HUD sombre).
    <PsRoot initial="dark" className="ps-overlay-root"><Overlay index={route.index} /></PsRoot>
  ) : route.kind === 'history' ? (
    <HistoryWindow />
  ) : route.kind === 'pinned' ? (
    <PsRoot initial="system"><SettingsThemeSync /><Pinned /></PsRoot>
  ) : route.kind === 'settings' ? (
    <PsRoot initial="system"><SettingsThemeSync /><Settings /></PsRoot>
  ) : route.kind === 'welcome' ? (
    <PsRoot initial="system" className="ps-overlay-root"><SettingsThemeSync /><Welcome /></PsRoot>
  ) : route.kind === 'editor' ? (
    <PsRoot initial="system">
      <SettingsThemeSync />
      {/* Confirmations Copier / Exporter / Supprimer (avec Annuler) : toast du design system. */}
      <ToastProvider><Suspense fallback={null}><EditorWindow /></Suspense></ToastProvider>
    </PsRoot>
  ) : route.kind === 'quick' ? (
    // Pile d'accès rapide : fenêtre transparente, thème des réglages.
    <PsRoot initial="system" className="ps-overlay-root">
      <SettingsThemeSync />
      <QuickAccess />
    </PsRoot>
  ) : (
    <PsRoot initial="system">
      <SettingsThemeSync />
      <ToastProvider><Hub /></ToastProvider>
    </PsRoot>
  ),
);
