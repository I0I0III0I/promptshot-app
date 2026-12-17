import { expect, it, vi } from 'vitest';
const { readFileSync, readdirSync } = await vi.importActual<{
  readFileSync: (path: URL, encoding: 'utf8') => string;
  readdirSync: (path: URL, options: { recursive: true }) => string[];
}>('node:fs');

/** Axe 10 : aucun style codé en dur. Les couleurs du CSS applicatif et des composants (.tsx) passent
 *  par les jetons du design system ; toute couleur littérale (hex, rgb(a), hsl(a)) doit figurer dans la
 *  liste blanche ci-dessous, avec sa justification. Hors périmètre : la copie du DS (src/ds), les tests
 *  et les .ts (modèle : préréglages de fond backgroundPresets.ts, dessin canvas des annotations). */
const ALLOWED: Record<string, { colors: string[]; why: string }> = {
  'capture/allInOneHud.css': { colors: ['rgba(0,0,0,.45)', 'rgba(0,0,0,.35)', 'rgba(0,0,0,.3)', 'rgba(255,255,255,.22)'], why: 'ombres de contraste sur la capture, variables locales --aio-* documentées en tête du fichier' },
  'editor/editor.css': { colors: ['#fff', 'rgba(0, 0, 0, .55)', 'rgba(0,0,0,.08)', 'rgba(0,0,0,.12)'], why: 'vignettes de style et raccourci sur bouton plein, variables locales --ed-* documentées en tête du fichier' },
  'editor/background.css': { colors: ['#fff', '#e8e8ec'], why: 'damier de la sortie transparente, variables locales --ed-checker-*' },
  'pinned/pinned.css': { colors: ['rgba(0,0,0,.28)', 'rgba(0,0,0,.5)', 'rgba(0,0,0,.6)'], why: 'ombre portée de l’image épinglée sur le bureau, variables locales --pt-shade-*' },
  'quick/quick.css': { colors: ['rgba(0,0,0,.45)', '#fff'], why: 'ombre de carte et flash d’obturateur, variables locales --qa-*' },
  'windows/Settings.tsx': { colors: ['#FF4B3E'], why: 'couleur par défaut du champ couleur natif (valeur hex obligatoire), égale à --ps-red' },
  // Editor.tsx : repli de cssVar() pour le canvas Konva, qui ne lit pas les variables CSS.
  'editor/Editor.tsx': { colors: ['#111', '#000', '#FF5FA2'], why: 'replis canvas (Konva) quand la variable CSS est illisible ; ombre de page noire' },
};

const COLOR = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\([^)]*\)/g;
const src = new URL('./', import.meta.url);
const files = readdirSync(src, { recursive: true })
  .map(f => f.replace(/\\/g, '/'))
  .filter(f => !f.startsWith('ds/') && (f.endsWith('.css') || (f.endsWith('.tsx') && !/\.test\.tsx$/.test(f))));

// Les commentaires CSS peuvent citer une couleur sans l'appliquer.
const colorsOf = (file: string) => {
  const code = readFileSync(new URL(file, src), 'utf8');
  return (file.endsWith('.css') ? code.replace(/\/\*[\s\S]*?\*\//g, '') : code).match(COLOR) ?? [];
};

it('scanne bien le CSS applicatif et les composants', () => {
  expect(files).toContain('editor/editor.css');
  expect(files).toContain('windows/Settings.tsx');
  expect(files.some(f => f.startsWith('ds/'))).toBe(false);
});

it('aucune couleur codée en dur hors de la liste blanche (utiliser les jetons du design system)', () => {
  const offenders = files.flatMap(file => colorsOf(file)
    .filter(color => !ALLOWED[file]?.colors.includes(color))
    .map(color => `${file}: ${color}`));
  expect(offenders).toEqual([]);
});

it('la liste blanche reste minimale : chaque entrée est encore utilisée', () => {
  const stale = Object.entries(ALLOWED).flatMap(([file, { colors }]) => {
    const found: string[] = files.includes(file) ? colorsOf(file) : [];
    return colors.filter(color => !found.includes(color)).map(color => `${file}: ${color}`);
  });
  expect(stale).toEqual([]);
});
