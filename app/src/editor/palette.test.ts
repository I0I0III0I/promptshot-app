import { expect, it } from 'vitest';

it.each([null, {}, ['red'], ['#123'], ['#123456', '#123456'],
  Array.from({length:65}, (_,i) => `#${i.toString(16).padStart(6,'0').toUpperCase()}`),
].map(favoriteColors => ({favoriteColors})))('refuse les favoris invalides $favoriteColors', ({favoriteColors}) => {
  expect(() => validateSettings({ ...defaults(), favoriteColors })).toThrow();
});
import { migrateSettings, validateSettings, defaults } from '../settings/model';

it('migre les anciens réglages vers des favoris vides et conserve leur ordre', () => {
  expect(migrateSettings({ version: 1 }).favoriteColors).toEqual([]);
  expect(validateSettings({ ...defaults(), favoriteColors: ['#123456', '#ABCDEF'] }).favoriteColors).toEqual(['#123456', '#ABCDEF']);
});
