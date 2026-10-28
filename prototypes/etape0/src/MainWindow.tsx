import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { Button, TitleBar, PanelSection, SettingRow, useToast } from './ds/components';
import { api, type CaptureResult, type MonitorInfo } from './api';

/** Fenêtre de pilotage minimale du prototype. */
export function MainWindow() {
  const toast = useToast();
  const [mons, setMons] = useState<MonitorInfo[]>([]);
  const [last, setLast] = useState<CaptureResult | null>(null);

  useEffect(() => {
    api.monitors().then(setMons);
    const un = listen<CaptureResult>('capture-done', (e) => { setLast(e.payload); toast.show('Capture enregistrée'); });
    return () => { un.then((f) => f()); };
  }, []);

  const capture = async () => {
    await getCurrentWindow().hide();
    await new Promise((r) => setTimeout(r, 150)); // laisse DWM retirer la fenêtre avant le gel
    await api.startCapture();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--bg)' }}>
      <TitleBar title="PromptShot — étape 0" icon="area" onClose={() => getCurrentWindow().close()} />
      <PanelSection title="Écrans">
        {mons.map((m) => (
          <SettingRow key={m.index} label={m.name}>
            <span className="t-mono">{m.x},{m.y} · {m.w}×{m.h} · {Math.round(m.scale * 100)} %</span>
          </SettingRow>
        ))}
      </PanelSection>
      <PanelSection title="Dernière capture" last>
        <SettingRow label="Zone">
          <span className="t-mono">{last ? `${last.rect.x},${last.rect.y} · ${last.rect.w}×${last.rect.h}` : '—'}</span>
        </SettingRow>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="primary" icon="area" onClick={capture}>Capturer une zone</Button>
        </div>
      </PanelSection>
    </div>
  );
}
