// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ close: vi.fn(async () => {}), minimize: vi.fn(async () => {}), toggleMaximize: vi.fn(async () => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => native }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (command: string) => command === 'history_list_page' ? { records: [], next: null } : command === 'history_stats' ? { entries: 0, asset_bytes: 0 } : { ready: true, purge: { deferred: 0, refused: 0 } } }));
vi.mock('../settings/observe', () => ({ observeSettings: () => () => {} }));
import { HistoryWindow } from './HistoryWindow';
afterEach(() => vi.clearAllMocks());
it('renders genuine DS window controls and toggles maximize without hiding history', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<HistoryWindow />));
    const max = host.querySelector<HTMLButtonElement>('.ps-titlebar .ps-wc button[aria-label="Agrandir"]');
    expect(max).not.toBeNull(); expect(max?.classList.contains('ps-iconbtn')).toBe(true);
    expect(host.querySelector('.ps-titlebar[data-tauri-drag-region]')).not.toBeNull();
    await act(async () => max!.click()); await act(async () => max!.click());
    expect(native.toggleMaximize).toHaveBeenCalledTimes(2); expect(native.close).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Réduire"]')!.click());
    expect(native.minimize).toHaveBeenCalledOnce();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it('reports maximize rejection instead of silently closing or hiding history', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  native.toggleMaximize.mockRejectedValueOnce(new Error('native refused'));
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<HistoryWindow />));
    const max = host.querySelector<HTMLButtonElement>('button[aria-label="Agrandir"]'); expect(max).not.toBeNull();
    await act(async () => max!.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('La fenêtre n’a pas pu être agrandie. Réessayez.');
    expect(host.textContent).not.toContain('native refused');
    expect(host.querySelector('.history-window')).not.toBeNull(); expect(native.close).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
