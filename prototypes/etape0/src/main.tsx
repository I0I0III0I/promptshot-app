import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './ds/styles/promptshot.css';
import './fonts.css';
import { PsRoot, ToastProvider } from './ds/components';
import { MainWindow } from './MainWindow';
import { Overlay } from './Overlay';

const params = new URLSearchParams(location.search);
const overlay = params.get('overlay');

createRoot(document.getElementById('root')!).render(
  overlay !== null ? (
    <PsRoot initial="dark"><Overlay index={Number(overlay)} /></PsRoot>
  ) : (
    <PsRoot initial="system"><ToastProvider><MainWindow /></ToastProvider></PsRoot>
  ),
);
