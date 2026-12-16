// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AllInOne } from './AllInOneHud';
import { AreaSelect } from './AreaSelect';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));
const mon = { index: 902, name: 'SYNTH', primary: true, x: 0, y: 0, w: 900, h: 600, scale: 1 };
it.each(['aio', 'area'] as const)('%s keeps the DS green stroke inside viewport bounds without changing capture geometry', async mode => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(mode === 'aio'
      ? <AllInOne mon={mon} onEnd={() => {}} showMagnifier={false} showCrosshair={false} />
      : <AreaSelect index={mon.index} mon={mon} onEnd={() => {}} showMagnifier={false} showCrosshair={false} />));
    if (mode === 'area') {
      // jsdom has no pointer-capture implementation; production uses the browser API.
      Object.assign(host.firstElementChild!, { setPointerCapture: vi.fn() });
      for (const [type, x, y] of [['pointerdown', 0, 0], ['pointerup', 899, 599]] as const) {
        const event = new Event(type, { bubbles: true });
        Object.assign(event, { clientX: x, clientY: y, pointerId: 1, button: 0 });
        await act(async () => host.firstElementChild!.dispatchEvent(event));
      }
    }
    const frame = host.querySelector<HTMLElement>(mode === 'aio' ? '[data-testid="aio-selection"]' : '[data-inside]')!;
    expect(frame.style.outline).toBe('1.5px solid var(--sel)');
    expect(frame.style.outlineOffset).toBe('-1.5px');
    expect([frame.style.left, frame.style.top, frame.style.width, frame.style.height]).toEqual(['0px', '0px', '900px', '600px']);
    expect(frame.style.border).toBe('');
  } finally { await act(async () => root.unmount()); host.remove(); }
});
