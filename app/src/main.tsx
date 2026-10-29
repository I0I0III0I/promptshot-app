import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './ds/styles/promptshot.css';
import './fonts.css';
import { PsRoot, ToastProvider } from './ds/components';
import { routeOf } from './route';
import { Hub } from './windows/Hub';
import { SettingsThemeSync } from './settings/SettingsThemeSync';
import { Overlay } from './capture/Overlay';
import { QuickAccess } from './quick/QuickAccess';

const route = routeOf(location.search);

createRoot(document.getElementById('root')!).render(
  route.kind === 'overlay' ? (
    // L'overlay de capture est toujours en thème sombre (prototype : écran figé + HUD sombre).
    <PsRoot initial="dark" className="ps-overlay-root"><Overlay index={route.index} /></PsRoot>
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
