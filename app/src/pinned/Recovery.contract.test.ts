import { expect, it, vi } from 'vitest';
const { readFileSync: read } = await vi.importActual<{ readFileSync: (p: string, e: string) => string }>('node:fs');
it('removes click-through commands, recovery and tray entries but preserves pin commands and destruction', () => {
  const rust = read('src-tauri/src/pinned.rs', 'utf8');
  const lib = read('src-tauri/src/lib.rs', 'utf8');
  const tray = read('src-tauri/src/tray.rs', 'utf8');
  for (const token of ['pinned_lock_status', 'pinned_set_locked', 'pinned-lock-state', 'recovery::', 'pinned_recovery', 'native_cursor_events', 'LockStatus']) expect(rust + lib).not.toContain(token);
  for (const token of ['pins-unlock', 'pins-close', 'recover_all', 'recovery_installed']) expect(tray).not.toContain(token);
  for (const command of ['quick_pin', 'pinned_read', 'pinned_close', 'pinned_resize', 'pinned_move', 'pinned_action']) expect(lib).toContain(`pinned::${command}`);
  expect(lib).toContain('pinned::destroyed(');
});
it('uses existing DS surface without experimental DWM, grey border or recovery prose', () => {
  const rust = read('src-tauri/src/pinned.rs', 'utf8');
  const css = read('src/pinned/pinned.css', 'utf8');
  const ui = read('src/pinned/Pinned.tsx', 'utf8');
  for (const token of ['DwmSetWindowAttribute', 'DwmGetWindowAttribute', 'DwmExtendFrameIntoClientArea', 'native_glass']) expect(rust).not.toContain(token);
  for (const token of ['Clic traversant', 'commande séparée', 'Bordure opaque', 'pinned_set_locked', 'pinned_lock_status']) expect(ui).not.toContain(token);
  expect(css).not.toMatch(/border:\s*1px|backdrop-filter:\s*(?!none)[a-z-]+\(|ps-pinned--glass|ps-pinned--solid/);
  // C8 : la barre utilise la matière flottante commune ; l'ombre est en CSS dans la marge transparente
  // (pas de cadre natif DWM, qui ajoute une bordure blanche de 1 px aux fenêtres transparentes).
  expect(ui).toContain('ps-float');
  expect(css).toContain('box-shadow');
  expect(rust).toContain('.shadow(false)');
  expect(rust).not.toContain('.shadow(true)');
});
