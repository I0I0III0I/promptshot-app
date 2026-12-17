// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const ipc = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }));
import { History } from './History';
// jsdom n'implémente pas les URL blob: ; les vignettes passent par URL.createObjectURL.
Object.assign(URL, { createObjectURL: () => 'blob:http://tauri.localhost/SYNTH', revokeObjectURL: () => {} });
const record = (id: string, mode = 'area', at = 1000) => ({ version: 1, store_id: 's', entry_id: id, captured_at: at, mode, width: 200, height: 100, thumbnail_width: 20, thumbnail_height: 10, original_bytes: 100, thumbnail_bytes: 20 });
const a = record('a'.repeat(32));
const status = { ready: true, initialization_error: null, last_capture: null, purge: { scanned: 0, erased: 0, deferred: 0, refused: 0, error: null } };
let host: HTMLDivElement, root: Root;
function deferred<T>() { let resolve!: (v: T) => void, reject!: (e: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function render() { await act(async () => root.render(<History onClose={vi.fn()} />)); }
// Filtres : libellé + compteur ; boutons-icônes : nom accessible.
async function click(text: string) { const b = [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text || b.dataset.label === text || b.getAttribute('aria-label') === text); expect(b, text).toBeTruthy(); await act(async () => b!.click()); }
function calls(command: string) { return ipc.invoke.mock.calls.filter(([c]) => c === command); }
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  ipc.invoke.mockReset();
  ipc.invoke.mockImplementation(async (c: string, args: any) => {
    if (c === 'history_list_page') return { records: [a], next: null };
    if (c === 'history_status') return status;
    if (c === 'history_stats') return { entries: 1, asset_bytes: 120 };
    if (c === 'history_read') return { record: { ...a, entry_id: args.id }, thumbnail: [137, 80, 78, 71] };
    if (c === 'history_delete') return 'erased';
    if (c === 'history_restore') return 7;
    throw Error(`Unexpected command ${c}`);
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.useRealTimers(); });
it('collects pages atomically, retries stale cursor from the start and never mixes attempts', async () => {
  const continuation = deferred<any>(); const b = record('b'.repeat(32), 'window'); const c = record('c'.repeat(32), 'screen');
  let pages = 0;
  const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((command: string, args: any) => {
    if (command !== 'history_list_page') return fallback(command, args);
    pages++;
    if (pages === 1) return Promise.resolve({ records: [a], next: 41 });
    if (pages === 2) return continuation.promise;
    if (pages === 3) return Promise.resolve({ records: [b], next: 99 });
    return Promise.resolve({ records: [b, c], next: null });
  });
  await render(); expect(host.querySelectorAll('[data-history-card]')).toHaveLength(0);
  await act(async () => continuation.reject('stale_cursor'));
  expect(calls('history_list_page').map(([, args]) => args.cursor)).toEqual([null, 41, null, 99]);
  expect([...host.querySelectorAll('[data-history-card]')].map(n => n.getAttribute('data-history-card'))).toEqual([b.entry_id, c.entry_id]);
});
it('filters actual modes without refetching; invalidates late refreshes and cancels on unmount', async () => {
  const b = record('b'.repeat(32), 'window', 2000), t = record('c'.repeat(32), 'timer', 3000);
  const held = deferred<any>(); let pages = 0;
  const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_list_page' ? (++pages === 1 ? held.promise : Promise.resolve({ records: [b, t], next: null })) : fallback(c, args));
  await render(); await click('Fenêtre');
  await act(async () => window.dispatchEvent(new Event('focus')));
  await act(async () => held.resolve({ records: [a], next: null }));
  expect(calls('history_list_page')).toHaveLength(2);
  expect([...host.querySelectorAll('[data-history-card]')].map(n => n.getAttribute('data-history-card'))).toEqual([b.entry_id]);
  await click('Plein écran'); expect(host.querySelectorAll('[data-history-card]')).toHaveLength(0); expect(host.textContent).toContain('Aucun résultat');
  await click('Minuteur'); expect(host.querySelector('[data-history-card]')?.getAttribute('data-history-card')).toBe(t.entry_id);
  expect(calls('history_list_page')).toHaveLength(2);
  await click('Zone'); expect(host.textContent).toContain('Aucun résultat');
  const late = deferred<any>(); ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_list_page' ? late.promise : fallback(c, args));
  await click('Actualiser'); const before = ipc.invoke.mock.calls.length;
  await act(async () => root.unmount());
  await act(async () => late.resolve({ records: [a], next: null }));
  window.dispatchEvent(new Event('focus')); expect(ipc.invoke.mock.calls).toHaveLength(before);
  root = createRoot(host);
});
it('restores only selected originals, reports failure and allows retry without duplicate admission', async () => {
  await render(); const card = host.querySelector<HTMLButtonElement>('[data-history-card]')!;
  await act(async () => card.click());
  const fallback = ipc.invoke.getMockImplementation()!; const reply = deferred<number>();
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_restore' ? reply.promise : fallback(c, args));
  await click('Restaurer'); await click('Restaurer'); expect(calls('history_restore')).toHaveLength(1);
  await act(async () => reply.reject('restore_unavailable'));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Restauration impossible');
  expect(host.querySelectorAll('[data-history-card]')).toHaveLength(1);
  ipc.invoke.mockImplementation(fallback); await click('Restaurer');
  expect(calls('history_restore')).toHaveLength(2); expect(calls('history_restore')[1][1]).toEqual({ id: a.entry_id });
  expect(host.textContent).toContain('Capture rouverte dans l’accès rapide');
});
it('infobulles du design system (data-tip), jamais d’infobulle native title', async () => {
  await render(); const card = host.querySelector<HTMLButtonElement>('[data-history-card]')!;
  await act(async () => card.click());
  expect(host.querySelectorAll('button[title], input[title]')).toHaveLength(0);
  expect(card.getAttribute('data-tip')).toMatch(/px$/);
  const copy = [...host.querySelectorAll('button')].find(b => b.textContent === 'Copier')!;
  expect(copy.getAttribute('data-tip')).toBe('Copier l’image'); expect(copy.getAttribute('data-tip-keys')).toBe('Ctrl+C');
});
it('confirms deletion, cancels with Escape and repairs focus; failed delete keeps the entry', async () => {
  await render(); const card = host.querySelector<HTMLButtonElement>('[data-history-card]')!;
  await act(async () => { card.focus(); card.click(); }); await click('Supprimer');
  expect(document.activeElement?.textContent).toBe('Annuler');
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(calls('history_delete')).toHaveLength(0); expect(document.activeElement).toBe(card);
  const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_delete' ? Promise.reject('access_denied') : fallback(c, args));
  await click('Supprimer'); await click('Supprimer définitivement');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Suppression impossible');
  expect(host.querySelectorAll('[data-history-card]')).toHaveLength(1);
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_delete' ? Promise.resolve('purge_deferred') : c === 'history_list_page' ? Promise.resolve({ records: [], next: null }) : fallback(c, args));
  await click('Supprimer'); await click('Supprimer définitivement');
  expect(host.textContent).toContain('Ses fichiers seront effacés dès que possible');
  expect(host.textContent).not.toContain('effacée définitivement');
  expect(host.querySelectorAll('[data-history-card]')).toHaveLength(0);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Actualiser');
});
it.each(['storage_full', 'access_denied', 'invalid_data', 'busy', 'stale_cursor'])('never masks %s as empty and supports explicit refresh', async code => {
  const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_list_page' ? Promise.reject(code) : fallback(c, args));
  await render(); expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(host.textContent).not.toContain('Aucune capture');
  expect(calls('history_list_page')).toHaveLength(code === 'stale_cursor' ? 2 : 1);
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_list_page' ? Promise.resolve({ records: [], next: null }) : fallback(c, args));
  await click('Actualiser'); expect(host.textContent).toContain('Aucune capture'); expect(host.querySelector('[role="alert"]')).toBeNull();
});
it('exposes StorageFull, Deferred and purge refusals independently of a successful list', async () => {
  const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_status' ? Promise.resolve({ ...status, last_capture: { state: 'failed', quick_id: 2, error: 'storage_full' }, purge: { ...status.purge, deferred: 2, refused: 1, error: 'invalid_clock' } }) : fallback(c, args));
  await render(); expect(host.textContent).toContain('Disque plein');
  expect(host.textContent).toContain('2 captures expirées seront effacées un peu plus tard.');
  expect(host.textContent).toContain('1 capture expirée n’a pas pu être effacée ; elle reste ici.'); expect(host.textContent).not.toMatch(/\(s\)/); expect(host.textContent).toContain('horloge de Windows');
  // Bandeaux d'état, jamais du texte gris : alerte pour le disque plein et le refus.
  expect([...host.querySelectorAll('.history-notice.is-warn')].length).toBe(3);
  expect(host.querySelectorAll('[data-history-card]')).toHaveLength(1);
});
it('loads only intersecting thumbnails; cancels a late thumbnail after filtering', async () => {
  const observers: { callback: IntersectionObserverCallback; disconnect: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    disconnect = vi.fn(); callback: IntersectionObserverCallback;
    constructor(cb: IntersectionObserverCallback) { this.callback = cb; observers.push(this); }
    observe() {} unobserve() {}
  });
  try {
    await render(); expect(calls('history_read')).toHaveLength(0);
    const read = deferred<any>(); const fallback = ipc.invoke.getMockImplementation()!;
    ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_read' ? read.promise : fallback(c, args));
    await act(async () => observers[0].callback([{ isIntersecting: true } as any], {} as any));
    expect(calls('history_read')).toHaveLength(1);
    await click('Fenêtre');
    await act(async () => read.resolve({ record: a, thumbnail: [1, 2, 3] }));
    expect(host.querySelector('img')).toBeNull(); expect(observers[0].disconnect).toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
it('bounds 512 intersecting thumbnail requests without starving a selected action', async () => {
  const observers: IntersectionObserverCallback[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: IntersectionObserverCallback) { observers.push(cb); }
    observe() {} unobserve() {} disconnect() {}
  });
  try {
    const held = deferred<any>(); const fallback = ipc.invoke.getMockImplementation()!;
    const records = Array.from({ length: 512 }, (_, i) => record(i.toString(16).padStart(32, '0')));
    let reads = 0, active = 0, peak = 0;
    ipc.invoke.mockImplementation(async (c: string, args: any) => {
      active++; peak = Math.max(peak, active);
      try {
        if (c === 'history_list_page') return { records, next: null };
        if (c === 'history_read' && ++reads === 1) return await held.promise;
        return await fallback(c, args);
      } finally { active--; }
    });
    await render(); expect(calls('history_read')).toHaveLength(0);
    await act(async () => observers.forEach(cb => cb([{ isIntersecting: true } as any], {} as any)));
    expect(calls('history_read')).toHaveLength(1);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-history-card]')!.click());
    await click('Restaurer');
    const firstRead = ipc.invoke.mock.calls.findIndex(([c]) => c === 'history_read');
    await act(async () => held.resolve({ record: records[0], thumbnail: [1, 2, 3] }));
    expect(ipc.invoke.mock.calls[firstRead + 1][0]).toBe('history_restore');
    expect(peak).toBe(1);
  } finally { vi.unstubAllGlobals(); }
});
it('drops queued thumbnails on filtering and ignores repeated or late observer deliveries', async () => {
  const observers: { callback: IntersectionObserverCallback; disconnect: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    disconnect = vi.fn();
    constructor(public callback: IntersectionObserverCallback) { observers.push(this); }
    observe() {} unobserve() {}
  });
  try {
    const held = deferred<any>(); const fallback = ipc.invoke.getMockImplementation()!;
    const b = record('b'.repeat(32));
    ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_list_page' ? Promise.resolve({ records: [a, b], next: null }) : c === 'history_read' ? held.promise : fallback(c, args));
    await render();
    await act(async () => observers.forEach(o => o.callback([{ isIntersecting: false } as any], {} as any)));
    expect(calls('history_read')).toHaveLength(0);
    await act(async () => observers.forEach(o => {
      o.callback([{ isIntersecting: true } as any], {} as any);
      o.callback([{ isIntersecting: true } as any], {} as any);
    }));
    expect(calls('history_read')).toHaveLength(1);
    await click('Fenêtre');
    const encode = vi.spyOn(globalThis, 'btoa');
    await act(async () => {
      observers.forEach(o => o.callback([{ isIntersecting: true } as any], {} as any));
      held.resolve({ record: a, thumbnail: [1, 2, 3] });
    });
    expect(calls('history_read')).toHaveLength(1);
    expect(encode).not.toHaveBeenCalled();
    expect(observers.every(o => o.disconnect.mock.calls.length > 0)).toBe(true);
    expect(host.querySelector('img')).toBeNull();
  } finally { vi.unstubAllGlobals(); }
});
it('does not convert or deliver an admitted thumbnail after unmount', async () => {
  const held = deferred<any>(); const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_read' ? held.promise : fallback(c, args));
  await render(); expect(calls('history_read')).toHaveLength(1);
  const encode = vi.spyOn(globalThis, 'btoa');
  await act(async () => root.unmount());
  const before = ipc.invoke.mock.calls.length;
  await act(async () => held.resolve({ record: a, thumbnail: [1, 2, 3] }));
  expect(encode).not.toHaveBeenCalled(); expect(ipc.invoke.mock.calls).toHaveLength(before);
  root = createRoot(host);
});
it('polls only while mounted, pauses during confirmation and ignores action completion after unmount', async () => {
  vi.useFakeTimers(); await render();
  await act(async () => vi.advanceTimersByTime(60_000)); expect(calls('history_list_page')).toHaveLength(2);
  await act(async () => host.querySelector<HTMLButtonElement>('[data-history-card]')!.click()); await click('Supprimer');
  await act(async () => { vi.advanceTimersByTime(60_000); window.dispatchEvent(new Event('focus')); });
  expect(calls('history_list_page')).toHaveLength(2); await click('Annuler');
  const reply = deferred<number>(); const fallback = ipc.invoke.getMockImplementation()!;
  ipc.invoke.mockImplementation((c: string, args: any) => c === 'history_restore' ? reply.promise : fallback(c, args));
  await click('Restaurer');
  await act(async () => root.unmount()); const before = ipc.invoke.mock.calls.length;
  await act(async () => { reply.resolve(7); vi.advanceTimersByTime(120_000); });
  expect(ipc.invoke.mock.calls).toHaveLength(before); root = createRoot(host);
});
it('loads only real IPC records and thumbnails; keeps fixed retention and project warning', async () => {
  const page = deferred<any>(); ipc.invoke.mockImplementationOnce(() => page.promise);
  await render(); expect(host.textContent).toContain('Chargement'); expect(host.querySelector('.ps-skel')).not.toBeNull();
  await act(async () => page.resolve({ records: [a], next: null }));
  expect(host.querySelectorAll('[data-history-card]')).toHaveLength(1);
  expect(host.querySelector('img')?.src).toMatch(/^blob:/);
  expect(host.textContent).toContain('30 jours'); expect(host.textContent).toContain('Les projets .pshot ne sont jamais supprimés.');
  // Ancien comportement (S6) : la taille occupée et les actions de la maquette étaient interdites ; elles sont désormais câblées.
  expect(host.textContent).toContain('120 octets');
  expect(calls('history_list_page')[0][1]).toEqual({ cursor: null });
  expect(calls('history_read')[0][1]).toEqual({ id: a.entry_id });
  expect(calls('history_stats')).toHaveLength(1); expect(calls('history_status')).toHaveLength(1);
  // Toujours rien d'inventé : pas d'OCR ni de projets récents (aucune donnée côté historique).
  expect(host.textContent).not.toMatch(/Texte \(OCR\)|Projets récents/);
});
