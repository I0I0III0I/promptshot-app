import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
import { Settings } from '../windows/Settings';
it('affiche le raccourci tout-en-un avec des touches dessinées en gardant la clé de réglage compatible', () => {
  const settings = defaults();
  settings.areaShortcut = 'Alt+F9';
  const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={settings} initialTab="shortcuts" /></PsRoot>);
  expect(html).toContain('Capture tout-en-un');
  expect(html).toContain('aria-label="Capture tout-en-un : Alt + F9"');
  expect(html).toMatch(/ps-kbd[^>]*>Alt</);
  expect(defaults().areaShortcut).toBe('Ctrl+Shift+S');
});
