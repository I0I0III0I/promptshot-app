// Synchronise la version de PromptShot dans tous les manifestes (voir docs/RELEASE.md).
//
//   npm run version:bump -- 0.2.0        version explicite (SemVer, préversion admise : 0.2.0-rc.1)
//   npm run version:bump -- patch        incrément : patch | minor | major
//   npm run version:bump -- 0.2.0 --dry-run   affiche les changements sans rien écrire
//   npm run version:bump -- --check      vérifie que tout est aligné (code de sortie 1 sinon)
//
// Fichiers tenus à jour : app/package.json, app/src-tauri/Cargo.toml, app/src-tauri/tauri.conf.json,
// et leurs verrous (app/package-lock.json, app/src-tauri/Cargo.lock) pour que `npm ci` et
// `cargo build --locked` restent valides. Seul le champ version est touché : la mise en forme,
// les fins de ligne et le reste des fichiers sont conservés à l'octet près. Tout est vérifié avant
// la première écriture : en cas d'échec, aucun fichier n'est modifié.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const app = new URL('../', import.meta.url);
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

// Chaque cible : un motif qui capture (préfixe)(version)(suffixe) une seule fois, et un relecteur
// indépendant qui confirme la valeur après remplacement.
const targets = [
  {
    file: 'package.json',
    pattern: /^(\{\s*?\r?\n(?:[^\n]*\r?\n)*? {2}"version": ")([^"]+)(")/,
    read: (text) => JSON.parse(text).version,
  },
  {
    file: 'package-lock.json',
    optional: true,
    pattern: /^(\{\s*?\r?\n(?:[^\n]*\r?\n)*? {2}"version": ")([^"]+)(")/,
    read: (text) => JSON.parse(text).version,
  },
  {
    file: 'package-lock.json',
    optional: true,
    pattern: /(\r?\n {4}"": \{\r?\n(?: {6}[^\n]*\r?\n)*? {6}"version": ")([^"]+)(")/,
    read: (text) => JSON.parse(text).packages?.['']?.version,
  },
  {
    file: 'src-tauri/Cargo.toml',
    pattern: /(^\[package\]\r?\n(?:(?!\[)[^\n]*\r?\n)*?version\s*=\s*")([^"]+)(")/m,
    read: (text) => /^\[package\]\r?\n(?:(?!\[)[^\n]*\r?\n)*?version\s*=\s*"([^"]+)"/m.exec(text)?.[1],
  },
  {
    file: 'src-tauri/Cargo.lock',
    optional: true,
    pattern: /(\[\[package\]\]\r?\nname = "promptshot"\r?\nversion = ")([^"]+)(")/,
    read: (text) => /\[\[package\]\]\r?\nname = "promptshot"\r?\nversion = "([^"]+)"/.exec(text)?.[1],
  },
  {
    file: 'src-tauri/tauri.conf.json',
    pattern: /^(\{\s*?\r?\n(?:[^\n]*\r?\n)*? {2}"version": ")([^"]+)(")/,
    read: (text) => JSON.parse(text).version,
  },
];

function fail(message) {
  console.error(`bump-version : ${message}`);
  process.exit(1);
}

function next(current, level) {
  const m = SEMVER.exec(current);
  if (!m) fail(`version actuelle illisible « ${current} »`);
  const [major, minor, patch] = m.slice(1, 4).map(Number);
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const check = args.includes('--check');
const positional = args.filter((a) => !a.startsWith('--'));
if (positional.length > 1 || (!check && positional.length === 0)) {
  fail('usage : bump-version.mjs <x.y.z | patch | minor | major> [--dry-run] | --check');
}

// Lecture et état actuel de chaque cible.
const files = new Map();
const current = [];
for (const target of targets) {
  const url = new URL(target.file, app);
  if (!existsSync(url)) {
    if (target.optional) continue;
    fail(`${target.file} introuvable`);
  }
  if (!files.has(target.file)) files.set(target.file, readFileSync(url, 'utf8'));
  const text = files.get(target.file);
  const found = target.pattern.exec(text);
  if (!found) fail(`champ version introuvable dans ${target.file}`);
  current.push({ target, version: found[2] });
}

const reference = current.find((c) => c.target.file === 'package.json').version;
const drift = current.filter((c) => c.version !== reference);

if (check) {
  const expected = positional[0]?.replace(/^v/, '') ?? reference;
  const wrong = current.filter((c) => c.version !== expected);
  for (const c of current) console.log(`${c.version === expected ? 'ok ' : 'KO '} ${c.target.file} : ${c.version}`);
  if (wrong.length) fail(`versions désalignées (attendu ${expected})`);
  console.log(`Version ${expected} alignée dans tous les manifestes.`);
  process.exit(0);
}

if (drift.length) {
  console.warn(`Attention : versions déjà désalignées (référence package.json = ${reference}) :`);
  for (const c of drift) console.warn(`  ${c.target.file} : ${c.version}`);
}

const requested = positional[0].replace(/^v/, '');
const version = ['patch', 'minor', 'major'].includes(requested) ? next(reference, requested) : requested;
if (!SEMVER.test(version)) fail(`« ${requested} » n'est ni une version SemVer ni patch | minor | major`);
if (version === reference && !drift.length) fail(`la version est déjà ${version}`);

// Remplacements en mémoire, puis relecture indépendante avant toute écriture.
for (const { target } of current) {
  const text = files.get(target.file);
  const replaced = text.replace(target.pattern, (_, before, _old, after) => `${before}${version}${after}`);
  if (target.read(replaced) !== version) fail(`relecture incohérente de ${target.file} après remplacement`);
  files.set(target.file, replaced);
}

for (const [file, text] of files) {
  if (dryRun) {
    console.log(`(simulation) ${file} → ${version}`);
  } else {
    writeFileSync(new URL(file, app), text, 'utf8');
    console.log(`${file} → ${version}`);
  }
}
console.log(`\nVersion ${reference} → ${version}${dryRun ? ' (simulation, rien écrit)' : ''}.`);
console.log('Étapes suivantes (docs/RELEASE.md) : CHANGELOG.md, tests, commit « chore(release): ' + version + ' », tag v' + version + '.');
