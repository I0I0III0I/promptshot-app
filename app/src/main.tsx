import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './ds/styles/promptshot.css';
import './fonts.css';
import { PsRoot, ToastProvider } from './ds/components';
import { routeOf } from './route';
import { SettingsThemeSync } from './settings/SettingsThemeSync';
// L'overlay de capture reste dans le paquet principal : chemin critique du raccourci, aucun aller-retour
// de chargement entre « capture-start » et le premier rendu.
import { Overlay } from './capture/Overlay';
// Chaque autre fenêtre ne charge que son propre code : l'overlay (un par écran), l'accès rapide et les
// flottantes n'analysent plus le Hub, les Réglages, l'Historique ni l'Accueil (démarrage et mémoire).
// Ces fenêtres lisent leur état au montage (pas d'événement manqué pendant le chargement du morceau).
// Éditeur (et Konva) chargé à part : les autres fenêtres ne le chargent pas (mémoire au repos).
const EditorWindow = lazy(() => import('./editor/Editor').then((m) => ({ default: m.EditorWindow })));
const Hub = lazy(() => import('./windows/Hub').then((m) => ({ default: m.Hub })));
const HistoryWindow = lazy(() => import('./windows/HistoryWindow').then((m) => ({ default: m.HistoryWindow })));
const Settings = lazy(() => import('./windows/Settings').then((m) => ({ default: m.Settings })));
const Welcome = lazy(() => import('./windows/Welcome').then((m) => ({ default: m.Welcome })));
const QuickAccess = lazy(() => import('./quick/QuickAccess').then((m) => ({ default: m.QuickAccess })));
const Pinned = lazy(() => import('./pinned/Pinned').then((m) => ({ default: m.Pinned })));

const route = routeOf(location.search);

createRoot(document.getElementById('root')!).render(
  route.kind === 'overlay' ? (
    // L'overlay de capture est toujours en thème sombre (prototype : écran figé + HUD sombre).
    <PsRoot initial="dark" className="ps-overlay-root"><Overlay index={route.index} /></PsRoot>
  ) : route.kind === 'history' ? (
    <Suspense fallback={null}><HistoryWindow /></Suspense>
  ) : route.kind === 'pinned' ? (
    <PsRoot initial="system"><SettingsThemeSync /><Suspense fallback={null}><Pinned /></Suspense></PsRoot>
  ) : route.kind === 'settings' ? (
    <PsRoot initial="system"><SettingsThemeSync /><Suspense fallback={null}><Settings /></Suspense></PsRoot>
  ) : route.kind === 'welcome' ? (
    <PsRoot initial="system" className="ps-overlay-root"><SettingsThemeSync /><Suspense fallback={null}><Welcome /></Suspense></PsRoot>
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
      <Suspense fallback={null}><QuickAccess /></Suspense>
    </PsRoot>
  ) : (
    <PsRoot initial="system">
      <SettingsThemeSync />
      <ToastProvider><Suspense fallback={null}><Hub /></Suspense></ToastProvider>
    </PsRoot>
  ),
);
