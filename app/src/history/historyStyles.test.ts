import { expect, it, vi } from 'vitest';
// Resolve the Node-only test helper without requiring @types/node in the UI project.
const { readFileSync } = await vi.importActual<{ readFileSync(path: URL, encoding: 'utf8'): string }>('node:fs');
const css = readFileSync(new URL('./history.css', import.meta.url), 'utf8');
const ds = readFileSync(new URL('../ds/styles/promptshot.css', import.meta.url), 'utf8');
const history = readFileSync(new URL('./History.tsx', import.meta.url), 'utf8');

it('fills the native viewport without relying on the min-height-only DS root', () => {
  expect(css).toMatch(/\.history-window\s*\{[^}]*height:100vh/);
  expect(history).toContain('GooeyScroll');
});

it('uses only tokens declared by the shipped DS, including the card focus ring', () => {
  const declared = new Set([...ds.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
  const referenced = [...(css + history).matchAll(/var\((--[\w-]+)/g)].map(m => m[1]);
  expect(referenced.filter(token => !declared.has(token))).toEqual([]);
  expect(css).toMatch(/\.history-card:focus-visible\s*\{[^}]*outline:2px solid var\(--focus\)/);
});

it('anchors the selection toolbar to the layout, not inside the scrolling grid', () => {
  expect(css).toMatch(/\.history-layout\s*\{[^}]*position:relative/);
  expect(css).toMatch(/\.history-selection\s*\{[^}]*position:absolute/);
  expect(css).toMatch(/\.history-selection\s*\{[^}]*bottom:20px/);
  expect(history).toMatch(/<\/main>\s*\{canAct/);
});
