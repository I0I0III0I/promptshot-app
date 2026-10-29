import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './ds/styles/promptshot.css';
import './fonts.css';
import { PsRoot, ToastProvider } from './ds/components';
import { routeOf } from './route';
import { Hub } from './windows/Hub';

const route = routeOf(location.search);

createRoot(document.getElementById('root')!).render(
  <PsRoot initial="system">
    <ToastProvider>
      {route.kind === 'hub' && <Hub />}
    </ToastProvider>
  </PsRoot>,
);
