// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const ipc = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }));
import { History } from './History';
// jsdom n'implémente pas les URL blob: ; les vignettes passent par URL.createObjectURL.
Object.assign(URL, { createObjectURL: () => 'blob:http://tauri.localhost/SYNTH', revokeObjectURL: () => {} });

const H = 3_600_000;
const record = (id: string, mode: string, at: number, width = 1920, height = 1080) => ({ version: 1, store_id: 's', entry_id: id.padEnd(32, '0'), captured_at: at, mode, width, height, thumbnail_width: 20, thumbnail_height: 10, original_bytes: 100, thumbnail_bytes: 20 });
let host: HTMLDivElement, root: Root, records: ReturnType<typeof record>[];
const status = { ready: true, initialization_error: null, last_capture: null, purge: { scanned: 0, erased: 0, deferred: 0, refused: 0, error: null } };
const calls = (command: string) => ipc.invoke.mock.calls.filter(([c]) => c === command);
const cards = () => [...host.querySelectorAll<HTMLButtonElement>('[data-history-card]')];
const button = (name: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === name || b.getAttribute('aria-label') === name || b.dataset.label === name)!;
async function type(value: string) {
  const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}
beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const now = Date.now();
  records = [record('a', 'area', now - H), record('b', 'window', now - 30 * H, 2560, 1440), record('c', 'scroll', now - 10 * 24 * H, 1440, 6200)];
  ipc.invoke.mockReset();
  ipc.invoke.mockImplementation(async (c: string, args: any) => {
    if (c === 'history_list_page') return { records, next: null };
    if (c === 'history_status') return status;
    if (c === 'history_stats') return { entries: records.length, asset_bytes: 432013312 };
    if (c === 'history_read') return { record: records[0], thumbnail: [1] };
    if (c === 'history_copy' || c === 'history_annotate' || c === 'history_pin') return null;
    if (c === 'history_drag') return true;
    throw Error(`Unexpected ${c} ${JSON.stringify(args)}`);
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<History onClose={vi.fn()} />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('groups cards by day with counts, short times and per-type counts in the sidebar', () => {
  const heads = [...host.querySelectorAll('.history-group-head')].map(h => h.textContent);
  expect(heads[0]).toMatch(/^Aujourd’hui1$/);
  expect(heads[1]).toMatch(/^(Aujourd’hui|Hier)1$/);
  expect(cards()[0].textContent).toMatch(/^Zone\d\d:\d\d · 1920 × 1080$/);
  expect(button('Tout').textContent).toBe('Tout3');
  expect(button('Défilante').textContent).toBe('Défilante1');
  expect(host.textContent).toContain('412 Mo');
  expect(host.textContent).not.toMatch(/\d\d:\d\d:\d\d/);
});
it('searches, narrows the period and clears filters from the no-result state', async () => {
  await type('fenetre');
  expect(cards().map(c => c.dataset.historyCard)).toEqual([records[1].entry_id]);
  expect(button('Tout').textContent).toBe('Tout1');
  await type('introuvable');
  expect(host.textContent).toContain('Aucun résultat');
  await act(async () => button('Effacer les filtres').click());
  expect(cards()).toHaveLength(3);
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(b => b.textContent === '7 j')!.click());
  expect(cards()).toHaveLength(2);
  expect(calls('history_list_page')).toHaveLength(1);
});
it('Ctrl+F focuses the search field', async () => {
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true })); });
  expect(document.activeElement).toBe(host.querySelector('input[type="search"]'));
});
it('copies and annotates the selected capture through dedicated history commands', async () => {
  await act(async () => cards()[1].click());
  await act(async () => button('Copier').click());
  expect(calls('history_copy')[0][1]).toEqual({ id: records[1].entry_id });
  expect(host.textContent).toContain('Image copiée dans le presse-papiers.');
  expect(calls('history_list_page')).toHaveLength(1);
  await act(async () => button('Annoter').click());
  expect(calls('history_annotate')[0][1]).toEqual({ id: records[1].entry_id });
  expect(host.textContent).toContain('Capture ouverte dans l’éditeur.');
});
it('pins the selected capture through the dedicated history command', async () => {
  await act(async () => cards()[2].click());
  await act(async () => button('Épingler').click());
  expect(calls('history_pin')[0][1]).toEqual({ id: records[2].entry_id });
  expect(host.textContent).toContain('Capture épinglée à l’écran.');
});
it('reports a busy clipboard in plain French, never the raw code', async () => {
  const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, a: any) => c === 'history_copy' ? Promise.reject('clipboard_unavailable') : fallback(c, a));
  await act(async () => cards()[0].click());
  await act(async () => cards()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true })));
  const alert = host.querySelector('.history-notice.is-danger')!;
  expect(alert.textContent).toContain('Copie impossible : Le presse-papiers est occupé');
  expect(alert.textContent).not.toContain('clipboard_unavailable');
});
it('starts a native drag only after the pointer really moves with the button held', async () => {
  const card = cards()[0];
  const pointer = (type: string, x: number, buttons: number) => new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10, buttons, button: 0 });
  await act(async () => { card.dispatchEvent(pointer('pointerdown', 10, 1)); card.dispatchEvent(pointer('pointermove', 12, 1)); });
  expect(calls('history_drag')).toHaveLength(0);
  await act(async () => { card.dispatchEvent(pointer('pointermove', 30, 1)); card.dispatchEvent(pointer('pointermove', 40, 1)); });
  expect(calls('history_drag')).toEqual([['history_drag', { id: records[0].entry_id }]]);
});
