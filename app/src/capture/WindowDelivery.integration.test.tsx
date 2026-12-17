// @vitest-environment jsdom
// Existing delivery characterization, not a native WGC test. Mock only IPC,
// local image-protocol decode, ResizeObserver and Konva's DOM-unavailable scene.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { createCanvas, ImageData, type Canvas } from '@napi-rs/canvas';
const boundary = vi.hoisted(() => ({ invoke: vi.fn(), listeners: new Map<string, (e: { payload: any }) => void>() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: boundary.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (name: string, fn: any) => { boundary.listeners.set(name, fn); return () => boundary.listeners.delete(name); } }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({}) }));
vi.mock('../editor/layoutPresetStore', async importOriginal => {
  const actual = await importOriginal<typeof import('../editor/layoutPresetStore')>();
  const data = new Map<string, string>();
  const store = actual.createLayoutPresetStore({ getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } }, async fn => fn(), () => 'window-alpha-test');
  return { ...actual, webviewLayoutPresetStore: () => store };
});
vi.mock('react-konva', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  const Node = forwardRef<any, any>((p, r) => { useImperativeHandle(r, () => ({ nodes: () => {}, getLayer: () => null, findOne: () => null })); return <>{p.children}</>; });
  return Object.fromEntries(['Stage', 'Layer', 'Group', 'Line', 'Circle', 'Text', 'Image', 'Rect', 'Shape', 'Transformer'].map(k => [k, Node]));
});
import { QuickAccess } from '../quick/QuickAccess';
import { Editor } from '../editor/Editor';
import { defaults } from '../settings/model';
import { parse } from '../editor/model/pshot';
import { exportCall } from '../ipcTestKit';

it('keeps the normal Quick ID → Annoter → original alpha PNG/editor output → optional Background route', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  // Alpha values exactly representable through the canvas premultiplied bridge.
  const source = createCanvas(4, 1);
  source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray([
    0, 0, 0, 0, 255, 0, 0, 64, 0, 255, 0, 128, 0, 0, 255, 255,
  ]), 4, 1), 0, 0);
  const png = source.toBuffer('image/png').toString('base64');
  const item = { id: 888, w: 4, h: 1, mode: 'window', bytes: png.length, at: 0, saved: null, copied: false };
  const settings = { ...defaults(), quickAccessSeconds: 0 };
  boundary.invoke.mockImplementation(async cmd => {
    if (cmd === 'get_settings') return settings;
    if (cmd === 'quick_list') return [item];
    if (cmd === 'quick_info') return item;
    if (cmd === 'project_original') return png;
    if (cmd === 'project_save') return 'SYNTH.pshot';
    if (cmd === 'editor_export') return { status: 'copied' };
    return null;
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperties(HTMLImageElement.prototype, {
    decode: { configurable: true, value: async function(this: HTMLImageElement) { expect(this.src).toBe('http://quick.localhost/888/full'); } },
    naturalWidth: { configurable: true, get: () => 4 }, naturalHeight: { configurable: true, get: () => 1 },
  });
  const backing = new WeakMap<HTMLCanvasElement, Canvas>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function(this: HTMLCanvasElement) {
    let c = backing.get(this);
    if (!c || c.width !== this.width || c.height !== this.height) { c = createCanvas(this.width, this.height); backing.set(this, c); }
    const ctx = c.getContext('2d');
    return new Proxy(ctx, {
      get(target, key) {
        if (key === 'drawImage') return (image: any, ...args: any[]) => (ctx.drawImage as any)(image instanceof HTMLImageElement ? source : image instanceof HTMLCanvasElement ? backing.get(image) : image, ...args);
        if (key === 'getImageData') return (...args: any[]) => { const p = (ctx.getImageData as any)(...args); return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) }; };
        if (key === 'putImageData') return (p: any, x: number, y: number) => ctx.putImageData(new ImageData(p.data, p.width, p.height), x, y);
        const v = Reflect.get(target, key, target); return typeof v === 'function' ? v.bind(target) : v;
      }, set: (target, key, value) => Reflect.set(target, key, value, target),
    }) as any;
  });
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`) ?? [...host.querySelectorAll('button')].find(b => b.textContent === label)!;
  try {
    await act(async () => root.render(<QuickAccess />));
    expect(host.querySelector('img')?.src).toBe('http://quick.localhost/888');
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Annoter"]')!.click());
    expect(boundary.invoke).toHaveBeenCalledWith('quick_annotate', { id: 888 });
    await act(async () => root.render(<Editor id={888} />));
    expect(boundary.invoke).toHaveBeenCalledWith('quick_info', { id: 888 });
    await act(async () => button('Copier').click());
    const output = exportCall(boundary.invoke.mock.calls.find(([cmd]) => cmd === 'editor_export')!);
    expect([output.w, output.h]).toEqual([4, 1]);
    expect(Array.from(output.rgba)).toEqual([0, 0, 0, 0, 255, 0, 0, 64, 0, 255, 0, 128, 0, 0, 255, 255]);
    // Enregistrer le projet : menu DS « Projet » de la barre de titre.
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Projet"]')!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].find(b => b.textContent?.includes('Enregistrer le projet'))!.click());
    const saved = parse(boundary.invoke.mock.calls.find(([cmd]) => cmd === 'project_save')![1].json);
    expect(saved.image.png).toBe(png);
    expect(saved.document.background).toBeUndefined();
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Arrière-plan"]')!.click());
    expect(host.querySelector('[aria-label="Arrière-plan"].ed-panel')).not.toBeNull();
    expect(host.querySelector('[aria-label="Aperçu de sortie confidentiel"]')).not.toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-background-preset="noir"]')!.click());
    await act(async () => button('Copier').click());
    const withBackground = exportCall(boundary.invoke.mock.calls.filter(([cmd]) => cmd === 'editor_export').at(-1)!);
    expect([withBackground.w, withBackground.h]).not.toEqual([4, 1]);
    expect(Array.from(withBackground.rgba).filter((_, i) => i % 4 === 3).every(a => a === 255)).toBe(true);
  } finally {
    await act(async () => root.unmount()); host.remove(); boundary.listeners.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  }
});
