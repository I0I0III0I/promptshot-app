import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
import { Settings } from '../windows/Settings';
it('labels the existing configurable shortcut as All-In-One while retaining its compatible settings key', () => {
  const settings = defaults();
  settings.areaShortcut = 'Alt+F9';
  const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={settings} initialTab="Raccourcis" /></PsRoot>);
  expect(html).toContain('Raccourci All-In-One');
  expect(html).toContain('value="Alt+F9"');
  expect(defaults().areaShortcut).toBe('Ctrl+Shift+S');
});
