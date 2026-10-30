// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PsRoot } from '../ds/components';
import { SettingsThemeSync } from './SettingsThemeSync';
import { observeSettings } from './observe';
import { defaults } from './model';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let host: HTMLDivElement, root: Root, event: (e: { payload: unknown }) => void;
let systemLight = false, systemChanged: () => void;
const unlisten = vi.fn();
beforeEach(() => {
 Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
 systemLight = false; native.invoke.mockReset(); native.listen.mockReset(); unlisten.mockReset();
 native.invoke.mockResolvedValue({...defaults(),theme:'light'});
 native.listen.mockImplementation(async (_name, fn) => {event=fn;return unlisten;});
 vi.stubGlobal('matchMedia', () => ({ get matches() { return systemLight; }, addEventListener(_n: string,fn:()=>void) {systemChanged=fn;}, removeEventListener() {} }));
 host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
it('thème sauvegardé puis sombre/clair/système par événements, avec évolution du thème OS', async()=>{
 await act(async()=>root.render(<PsRoot initial="dark"><SettingsThemeSync /></PsRoot>));
 const theme=()=>host.querySelector('[data-theme]')!.getAttribute('data-theme');
 expect(theme()).toBe('light');
 for (const preference of ['dark','light','system'] as const) {
  await act(async()=>event({payload:{...defaults(),theme:preference}}));
  expect(theme()).toBe(preference==='system'?'dark':preference);
 }
 await act(async()=>{systemLight=true;systemChanged();});expect(theme()).toBe('light');
});
it('un événement plus récent gagne sur un snapshot lent', async()=>{
 let resolve!: (v:unknown)=>void;native.invoke.mockReturnValue(new Promise(r=>resolve=r));
 await act(async()=>root.render(<PsRoot><SettingsThemeSync /></PsRoot>));
 await act(async()=>event({payload:{...defaults(),theme:'dark'}}));
 await act(async()=>resolve({...defaults(),theme:'light'}));
 expect(host.querySelector('[data-theme]')!.getAttribute('data-theme')).toBe('dark');
});
it('démontage avant inscription : libère le listener tardif sans lire ni livrer', async()=>{
 let registered!: (f:()=>void)=>void;
 native.listen.mockImplementation((_n,fn)=>{event=fn;return new Promise(r=>registered=r);});
 const value=vi.fn(),error=vi.fn();const stop=observeSettings(value,error);stop();
 registered(unlisten);await Promise.resolve();await Promise.resolve();
 event({payload:defaults()});expect(value).not.toHaveBeenCalled();expect(native.invoke).not.toHaveBeenCalled();expect(unlisten).toHaveBeenCalledOnce();
});
it('échec inscription signalé et snapshot lu, version future rejetée sans appliquer', async()=>{
 native.listen.mockRejectedValue('SYNTH subscription denied');
 const value=vi.fn(),error=vi.fn();const stop=observeSettings(value,error);
 await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve();
 expect(error).toHaveBeenCalledWith('SYNTH subscription denied');expect(value).toHaveBeenCalledWith({...defaults(),theme:'light'});stop();
 native.listen.mockImplementation(async (_n,fn)=>{event=fn;return unlisten;});
 const second=observeSettings(value,error);await Promise.resolve();await Promise.resolve();await Promise.resolve();
 value.mockClear();event({payload:{...defaults(),version:2}});expect(value).not.toHaveBeenCalled();expect(error).toHaveBeenCalledTimes(2);second();
});
