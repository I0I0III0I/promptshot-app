// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ close: vi.fn(async () => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => native }));
vi.mock('../history/History', () => ({ History: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Fermer historique</button> }));
vi.mock('../settings/observe', () => ({ observeSettings: (notify: (s: { theme: string }) => void) => { notify({ theme: 'light' }); return () => {}; } }));
import { HistoryWindow } from './HistoryWindow';
it('mounts under the real PsRoot, follows Settings theme, and closes the current native window', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<HistoryWindow />));
    expect(host.querySelector('.ps-root[data-theme="light"]')).not.toBeNull();
    await act(async () => host.querySelector('button')!.click());
    expect(native.close).toHaveBeenCalledOnce();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
