// Intégration du design system (README, étape 1) : copie de src/styles, src/components et src/flow
// depuis design/promptshot-ui, à l'identique. La copie (src/ds) est ignorée par git : le design system
// reste la seule source de vérité.
import { cpSync, readFileSync, rmSync } from 'node:fs';
const from = new URL('../../design/promptshot-ui/', import.meta.url);
const to = new URL('../src/ds/', import.meta.url);

// Axe 10 : les jetons primitifs --ps-* de promptshot.css doivent valoir ceux de tokens/tokens.json.
// Les jetons sémantiques de thème (--bg, --line…) ne sont pas comparés : le CSS les écrit en rgba()
// arrondis là où tokens.json utilise du hex 8 chiffres, l'écart est connu et propre au design system.
function checkTokens() {
  const tokens = JSON.parse(readFileSync(new URL('tokens/tokens.json', from), 'utf8'));
  const css = readFileSync(new URL('src/styles/promptshot.css', from), 'utf8');
  const root = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const vars = new Map([...root.matchAll(/(--ps-[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const expected = new Map();
  const add = (name, value) => expected.set(name, value);
  for (const [k, v] of Object.entries(tokens.color.ink)) if (!k.startsWith('$')) add(k === 'black' || k === 'white' ? `--ps-${k}` : `--ps-ink-${k}`, v.$value);
  const accent = { lime: '', 'lime-hover': '-hover', 'lime-press': '-press', blue: '-light', 'blue-hover': '-light-hover', 'blue-press': '-light-press' };
  for (const [k, suffix] of Object.entries(accent)) add(`--ps-accent${suffix}`, tokens.color.accent[k].$value);
  for (const [k, v] of Object.entries(tokens.color.spectrum)) if (!k.startsWith('$')) add(`--ps-${k}`, v.$value);
  add('--ps-font', tokens.font.family.sans.$value.join(','));
  add('--ps-mono', tokens.font.family.mono.$value.join(','));
  const fs = { caption: 'cap', small: 'sm', body: 'body', h3: 'h3', h2: 'h2', h1: 'h1', display: 'display' };
  for (const [k, n] of Object.entries(fs)) add(`--ps-fs-${n}`, tokens.font.size[k].$value);
  for (const [k, v] of Object.entries(tokens.space)) if (!k.startsWith('$')) add(`--ps-s-${k}`, v.$value);
  for (const [k, v] of Object.entries(tokens.radius)) if (!k.startsWith('$')) add(`--ps-r-${k}`, v.$value);
  const size = { 'control-xs': '--ps-h-xs', 'control-sm': '--ps-h-sm', 'control-md': '--ps-h-md', titlebar: '--ps-titlebar', 'floating-bar': '--ps-bar' };
  for (const [k, n] of Object.entries(size)) add(n, tokens.size[k].$value);
  for (const [k, v] of Object.entries(tokens.duration)) if (!k.startsWith('$')) add(`--ps-d-${k}`, v.$value);
  const ease = { out: 'out', spring: 'spring', 'in-out': 'inout' };
  for (const [k, n] of Object.entries(ease)) add(`--ps-ease-${n}`, `cubic-bezier(${tokens.easing[k].$value.join(',')})`);

  // Normalisation : casse, guillemets, espaces, zéros non significatifs (.2 = 0.2).
  const norm = v => v.toLowerCase().replace(/['"\s]/g, '').replace(/(^|[(,])0+(\.\d)/g, '$1$2');
  const errors = [];
  for (const [name, value] of expected) {
    if (!vars.has(name)) errors.push(`${name} absent de promptshot.css (attendu ${value})`);
    else if (norm(vars.get(name)) !== norm(String(value))) errors.push(`${name} = ${vars.get(name)} dans promptshot.css, ${value} dans tokens.json`);
  }
  if (errors.length) {
    console.error(`design system incohérent : promptshot.css ne correspond pas à tokens.json\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  return expected.size;
}

const checked = checkTokens();
rmSync(to, { recursive: true, force: true });
for (const d of ['styles', 'components', 'flow', 'lib']) cpSync(new URL(`src/${d}`, from), new URL(d, to), { recursive: true });
console.log(`design system copié dans src/ds (${checked} jetons --ps-* conformes à tokens.json)`);
