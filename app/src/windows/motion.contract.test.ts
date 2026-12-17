import { describe, expect, it, vi } from 'vitest';
const { readFileSync } = await vi.importActual<{ readFileSync: (path: URL, encoding: 'utf8') => string }>('node:fs');

/** X3 : chaque fenêtre a une entrée et une sortie animées aux jetons DS, et respecte le mouvement réduit. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const windows: [string, string, string[], RegExp, RegExp][] = [
  // [fenêtre, CSS, sources TS(X), entrée, sortie]
  ['Éditeur', '../editor/editor.css', ['../editor/Editor.tsx'], /\.ed-root\s*\{\s*animation:\s*ps-fade-in var\(--ps-move-in\)/, /animateOut\(root\.current,'ps-anim-pop-out'/],
  ['Réglages', './Settings.css', ['./Settings.tsx'], /\.settings-window\s*\{\s*animation:\s*ps-fade-in var\(--ps-move-in\)/, /animateOut\(el, 'ps-anim-pop-out'/],
  ['Historique', '../history/history.css', ['./HistoryWindow.tsx'], /\.history-window\s*\{\s*animation:ps-fade-in var\(--ps-move-in\)/, /animateOut\(el, 'ps-anim-pop-out'/],
  ['Accueil', './Welcome.css', ['./Welcome.tsx'], /animation: welcome-in var\(--ps-d-4\) var\(--ps-ease-out\)/, /animateOut\(document\.querySelector\('\.welcome'\), 'ps-anim-pop-out'/],
  ['Accès rapide', '../quick/quick.css', ['../quick/QuickAccess.tsx'], /ps-anim-card-in/, /animateOut\(card\.current, 'ps-anim-card-out'/],
  ['Flottante', '../pinned/pinned.css', ['../pinned/Pinned.tsx'], /ps-anim-pop-in/, /animateOut\(frame\.current, 'ps-anim-pop-out'/],
  ['Capture', '../capture/allInOneHud.css', ['../capture/AllInOneHud.tsx', '../capture/WindowSelect.tsx', '../capture/TimerCard.tsx'], /ps-anim-(float|pop)-in/, /./],
];
describe('X3 : mouvement des fenêtres', () => {
  it.each(windows)('%s', (_name, css, sources, enter, leave) => {
    const code = [read(css), ...sources.map(read)].join('\n');
    expect(code).toMatch(enter);
    expect(code).toMatch(leave);
  });
  it('les classes du DS et les fenêtres respectent prefers-reduced-motion', () => {
    for (const css of ['../editor/editor.css', './Settings.css', '../history/history.css', './Welcome.css', '../quick/quick.css', '../pinned/pinned.css', '../ds/styles/promptshot.css']) {
      expect(read(css), css).toMatch(/prefers-reduced-motion:\s*reduce/);
    }
    expect(read('../capture/motion.ts')).toMatch(/prefers-reduced-motion: reduce/);
  });
});
