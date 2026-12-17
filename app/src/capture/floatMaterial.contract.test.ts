import { expect, it, vi } from 'vitest';
const { readFileSync: read } = await vi.importActual<{ readFileSync: (p: string, e: string) => string }>('node:fs');

// C8 : une seule matière pour toutes les barres flottantes (docs/DECISIONS_V3.md, D-C8). Pas de Mica natif
// sur les overlays : la matière `.ps-float` du design system est la seule source de fond, bord et ombre.
const bars: [string, string, RegExp][] = [
  ['src/capture/AllInOneHud.tsx', 'src/capture/allInOneHud.css', /\.aio-hud\.ps-float\s*\{[^}]*\}/],
  ['src/capture/WindowSelect.tsx', 'src/capture/windowSelect.css', /\.ws-hud\.ps-float\s*\{[^}]*\}/],
  ['src/capture/ScrollCapture.tsx', 'src/capture/scrollCapture.css', /\.ps-scroll\.ps-float\s*\{[^}]*\}/g],
  ['src/capture/TimerCard.tsx', 'src/capture/timerCard.css', /\.ps-timer\s*\{[^}]*\}/],
  ['src/pinned/Pinned.tsx', 'src/pinned/pinned.css', /\.pt-bar\s*\{[^}]*\}/],
];

it('every floating bar wears the shared .ps-float material without a local background, border or blur', () => {
  for (const [ui, css, rule] of bars) {
    expect(read(ui, 'utf8'), ui).toContain('ps-float');
    const rules = read(css, 'utf8').match(rule) ?? [];
    expect(rules.length, css).toBeGreaterThan(0);
    for (const body of rules) expect(body, css).not.toMatch(/(?:^|[;{\s])(background(?:-color)?|border|border-color|backdrop-filter|box-shadow)\s*:/);
  }
  const ds = read('src/ds/styles/promptshot.css', 'utf8');
  expect(ds).toMatch(/\.ps-float\{background:var\(--float-bg\);[^}]*backdrop-filter:var\(--float-blur\);[^}]*border:1px solid var\(--float-line\);[^}]*box-shadow:/);
});

it('keeps DWM backdrops off the capture overlays and floating windows (Mica only in Settings)', () => {
  for (const file of ['capture.rs', 'quick.rs', 'pinned.rs', 'frozen.rs', 'scroll_capture.rs', 'welcome.rs']) {
    const rust = read(`src-tauri/src/${file}`, 'utf8');
    for (const token of ['DwmSetWindowAttribute', 'DwmExtendFrameIntoClientArea', 'DWMWA_SYSTEMBACKDROP_TYPE', 'Effect::Mica', '.effects(', 'window_vibrancy']) expect(rust, `${file}: ${token}`).not.toContain(token);
  }
});
