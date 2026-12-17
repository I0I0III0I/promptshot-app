import { describe, expect, it, vi } from 'vitest';
const { existsSync, readdirSync, readFileSync, statSync } = await vi.importActual<{
  existsSync: (path: string) => boolean; readdirSync: (path: string) => string[];
  readFileSync: (path: string, encoding: 'utf8') => string; statSync: (path: string) => { isFile(): boolean };
}>('node:fs');

/**
 * Axe 2 de l'audit : surface IPC restreinte par fenêtre.
 * build.rs déclare les commandes de l'application (AppManifest) : dès lors, Tauri refuse toute commande
 * qu'aucune capability n'accorde à la fenêtre appelante. Une permission oubliée casse l'application à
 * l'exécution sans qu'aucun autre test le voie ; ce contrat recoupe donc statiquement :
 *  - generate_handler! (lib.rs) ⇔ AppManifest (build.rs) ⇔ capabilities/*.json ;
 *  - pour chaque fenêtre, les commandes atteignables depuis son code front ⇔ celles que ses capabilities accordent.
 */
// Chemins à barres obliques (acceptées par fs sous Windows) : pas de dépendance aux types node:path.
function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split(/[\\/]/)) {
    if (part === '..' && out.length > 1) out.pop();
    else if (part !== '.' && !(part === '' && out.length > 0)) out.push(part);
  }
  return out.join('/');
}
const join = (...parts: string[]) => normalize(parts.join('/'));
const resolve = join;
const dirname = (path: string) => path.slice(0, path.lastIndexOf('/'));
const src = normalize(decodeURIComponent(new URL('.', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'));
const tauriDir = resolve(src, '../src-tauri');
const read = (path: string) => readFileSync(path, 'utf8');

/** Commandes réellement enregistrées. */
function handlerCommands(): string[] {
  const block = read(join(tauriDir, 'src/lib.rs')).match(/generate_handler!\[([\s\S]*?)\]/);
  if (!block) throw new Error('generate_handler! introuvable dans lib.rs');
  return [...block[1].matchAll(/\b\w+::(\w+)\s*,?/g)].map(m => m[1]);
}
/** Commandes déclarées à tauri-build (permissions allow-/deny- générées). */
function manifestCommands(): string[] {
  const block = read(join(tauriDir, 'build.rs')).match(/const COMMANDS: &\[&str\] = &\[([\s\S]*?)\];/);
  if (!block) throw new Error('AppManifest::commands introuvable dans build.rs');
  return [...block[1].matchAll(/"(\w+)"/g)].map(m => m[1]);
}

interface Capability { identifier: string; windows: string[]; permissions: (string | { identifier: string })[] }
function capabilities(): Capability[] {
  const dir = join(tauriDir, 'capabilities');
  return readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(read(join(dir, f))) as Capability);
}
/** « allow-quick-list » → « quick_list » ; les permissions de plugin (« core:… ») sont ignorées. */
function appCommandOf(permission: string | { identifier: string }): string | null {
  const id = typeof permission === 'string' ? permission : permission.identifier;
  if (id.includes(':')) return null;
  const m = id.match(/^allow-([a-z0-9-]+)$/);
  if (!m) throw new Error(`permission d'application inattendue : ${id}`);
  return m[1].replace(/-/g, '_');
}
/** Globs de labels Tauri : seul « * » est employé ici. */
const matches = (glob: string, label: string) =>
  new RegExp(`^${glob.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(label);
function allowedFor(label: string, caps = capabilities()): Set<string> {
  const out = new Set<string>();
  for (const c of caps) if (c.windows.some(g => matches(g, label)))
    for (const p of c.permissions) { const cmd = appCommandOf(p); if (cmd) out.add(cmd); }
  return out;
}

/**
 * Fenêtres créées côté Rust (index.html?w=<rôle>) : label réel (exemple), racines front montées par main.tsx.
 * SettingsThemeSync accompagne chaque fenêtre qui suit le thème des réglages.
 */
const WINDOWS: Record<string, { label: string; rust: [file: string, label: RegExp]; roots: string[] }> = {
  overlay: { label: 'overlay-0', rust: ['capture.rs', /format!\("overlay-\{i\}"\)/], roots: ['capture/Overlay.tsx'] },
  editor: { label: 'editor-1', rust: ['editor.rs', /format!\("editor-\{\}"/], roots: ['editor/Editor.tsx', 'settings/SettingsThemeSync.tsx'] },
  pinned: { label: 'pinned-1', rust: ['pinned.rs', /format!\("pinned-\{\}"/], roots: ['pinned/Pinned.tsx', 'settings/SettingsThemeSync.tsx'] },
  quick: { label: 'quick', rust: ['quick.rs', /pub const LABEL: &str = "quick";/], roots: ['quick/QuickAccess.tsx', 'settings/SettingsThemeSync.tsx'] },
  settings: { label: 'settings', rust: ['settings.rs', /WebviewWindowBuilder::new\(app, "settings"/], roots: ['windows/Settings.tsx', 'settings/SettingsThemeSync.tsx'] },
  history: { label: 'history', rust: ['history_window.rs', /const LABEL: &str = "history";/], roots: ['windows/HistoryWindow.tsx'] },
  welcome: { label: 'welcome', rust: ['welcome.rs', /const LABEL: &str = "welcome";/], roots: ['windows/Welcome.tsx', 'settings/SettingsThemeSync.tsx'] },
};
/** Commandes enregistrées qu'aucun front n'appelle plus : accordées à leur seule fenêtre propriétaire. */
const ORPHANS: Record<string, string> = {
  // Remplacée par le dialogue DS de l'éditeur ; gardée côté Rust (nativeProject.test.ts).
  project_confirm_close: 'editor',
  // La restauration passe par le menu de notification / --restore (Rust direct).
  quick_restore: 'quick',
};
/**
 * Commandes atteignables statiquement mais jamais appelées par la fenêtre, et que le Rust lui refuse déjà.
 * L'overlay monte RecognitionPanel avec un instantané figé (capabilities()/recognize() → all_in_one_*) ;
 * les branches editor_ocr* ne servent qu'aux instantanés de l'éditeur, et ocr_adapter::authorize exige « editor- ».
 */
const UNREACHABLE: Record<string, Record<string, [file: string, guard: RegExp]>> = {
  overlay: {
    editor_ocr: ['ocr_adapter.rs', /fn authorize\(label: &str\)[^{]*\{\s*if label\.starts_with\("editor-"\)/],
    editor_ocr_capabilities: ['ocr_adapter.rs', /fn authorize\(label: &str\)[^{]*\{\s*if label\.starts_with\("editor-"\)/],
  },
};

// --- Fermeture des imports front, au niveau de l'export quand c'est sûr -------------------------------
type Names = Set<string> | '*';
const EXT = ['.ts', '.tsx', '/index.ts', '/index.tsx', ''];
function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.') || /\.(css|svg|png|woff2?)(\?.*)?$/.test(spec) || spec.includes('?')) return null;
  const base = resolve(dirname(from), spec);
  for (const e of EXT) { const p = base + e; if (existsSync(p) && statSync(p).isFile()) return p; }
  throw new Error(`import non résolu : ${spec} depuis ${from}`);
}
function namesOf(clause: string): Names {
  if (/\*\s+as\s+\w+/.test(clause)) return '*';
  const out = new Set<string>();
  const braces = clause.match(/\{([^}]*)\}/);
  const head = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
  if (head) out.add('default');
  if (braces) for (const raw of braces[1].split(',')) {
    const item = raw.trim();
    if (!item || item.startsWith('type ')) continue;
    out.add(item.split(/\s+as\s+/)[0].trim());
  }
  return out;
}
/** Arêtes d'exécution : les imports de types (« import type », « import('x').T ») n'embarquent aucun code. */
function edges(file: string, code: string): [string, Names][] {
  const out: [string, Names][] = [];
  const add = (spec: string, names: Names) => { const r = resolveImport(file, spec); if (r) out.push([r, names]); };
  for (const m of code.matchAll(/\bimport\s+(type\s+)?([\w*{}\s,]+?)\s*from\s*['"]([^'"]+)['"]/g)) if (!m[1]) add(m[3], namesOf(m[2]));
  for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) add(m[1], '*');
  for (const m of code.matchAll(/\bexport\s+(type\s+)?(\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]/g)) if (!m[1]) add(m[3], m[2].startsWith('*') ? '*' : namesOf(m[2]));
  for (const m of code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)(\s*\.\s*(\w+))?/g)) if (!m[3] || m[3] === 'then') add(m[1], '*');
  return out;
}
const EXPORT_DECL = /^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class)\s+(\w+)/gm;
const LOCAL_DECL = /^(?:async\s+)?(?:function\*?|const|let|var|class)\s+\w+/m;
/**
 * Commandes citées par un module pour les exports demandés. On n'affine que si toute déclaration de niveau
 * supérieur après le premier export est elle-même exportée ; sinon (ou « * ») tout le fichier compte.
 */
function commandsIn(code: string, names: Names, known: string[]): Set<string> {
  const literals = (text: string) => new Set(known.filter(c => new RegExp(`['"\`]${c}['"\`]`).test(text)));
  const decls = [...code.matchAll(EXPORT_DECL)];
  if (names === '*' || decls.length === 0 || /^export\s*\{/m.test(code) || /^export\s+default\s+(?!(?:async\s+)?(?:function|class)\s+\w)/m.test(code)
    || LOCAL_DECL.test(code.slice(decls[0].index))) return literals(code);
  const segments = new Map(decls.map((d, i) => [d[1], code.slice(d.index, decls[i + 1]?.index ?? code.length)]));
  const wanted = new Set([...names].filter(n => segments.has(n)));
  if ([...names].some(n => !segments.has(n))) return literals(code);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of [...wanted]) for (const other of segments.keys())
      if (!wanted.has(other) && new RegExp(`\\b${other}\\b`).test(segments.get(n)!)) { wanted.add(other); grew = true; }
  }
  return literals(code.slice(0, decls[0].index) + [...wanted].map(n => segments.get(n)).join('\n'));
}
function reachableCommands(roots: string[], known: string[]): Map<string, Set<string>> {
  const requested = new Map<string, Names>();
  const queue: [string, Names][] = roots.map(r => [join(src, r), '*']);
  const visited = new Set<string>();
  while (queue.length) {
    const [file, names] = queue.pop()!;
    const prev = requested.get(file);
    requested.set(file, prev === '*' || names === '*' ? '*' : new Set([...(prev ?? []), ...names]));
    if (visited.has(file)) continue;
    visited.add(file);
    queue.push(...edges(file, read(file)));
  }
  const out = new Map<string, Set<string>>();
  for (const [file, names] of requested) for (const c of commandsIn(read(file), names, known)) {
    if (!out.has(c)) out.set(c, new Set());
    out.get(c)!.add(file.slice(src.length + 1));
  }
  return out;
}

describe('Axe 2 : commandes Tauri restreintes par fenêtre', () => {
  const commands = handlerCommands();

  it('build.rs déclare exactement les commandes de generate_handler!', () => {
    expect(commands.length).toBeGreaterThan(50);
    expect(new Set(commands).size).toBe(commands.length);
    expect([...manifestCommands()].sort()).toEqual([...commands].sort());
  });

  it('chaque permission d’application nomme une commande existante, chaque commande est accordée quelque part', () => {
    const granted = new Set<string>();
    for (const c of capabilities()) for (const p of c.permissions) {
      const cmd = appCommandOf(p);
      if (cmd) { expect(commands, `${c.identifier} : ${cmd}`).toContain(cmd); granted.add(cmd); }
    }
    expect(commands.filter(c => !granted.has(c))).toEqual([]);
  });

  it('aucune commande d’application n’est accordée à toutes les fenêtres', () => {
    for (const c of capabilities()) if (c.windows.includes('*'))
      expect(c.permissions.map(appCommandOf).filter(Boolean), c.identifier).toEqual([]);
  });

  it('les fenêtres recensées sont exactement celles que le Rust construit', () => {
    const roles = new Set<string>();
    for (const f of readdirSync(join(tauriDir, 'src')).filter(f => f.endsWith('.rs') && !f.endsWith('tests.rs')))
      for (const m of read(join(tauriDir, 'src', f)).matchAll(/"index\.html\?w=(\w+)/g)) roles.add(m[1]);
    expect([...roles].sort()).toEqual(Object.keys(WINDOWS).sort());
    for (const [role, w] of Object.entries(WINDOWS)) expect(read(join(tauriDir, 'src', w.rust[0])), role).toMatch(w.rust[1]);
  });

  it.each(Object.entries(WINDOWS))('%s : capabilities = commandes atteignables depuis son front', (role, w) => {
    const used = reachableCommands(w.roots, commands);
    for (const [cmd, [file, guard]] of Object.entries(UNREACHABLE[role] ?? {})) {
      expect(used.has(cmd), `${role} : exception ${cmd} devenue inutile`).toBe(true);
      expect(read(join(tauriDir, 'src', file)), `${role} : ${cmd} doit rester refusé par le Rust`).toMatch(guard);
      used.delete(cmd);
    }
    const allowed = allowedFor(w.label);
    const missing = [...used.keys()].filter(c => !allowed.has(c)).map(c => `${c} (${[...used.get(c)!].join(', ')})`);
    expect(missing, `commandes appelées mais refusées dans ${w.label}`).toEqual([]);
    const extra = [...allowed].filter(c => !used.has(c) && ORPHANS[c] !== role);
    expect(extra, `commandes accordées sans usage dans ${w.label}`).toEqual([]);
  });

  it('les commandes orphelines restent bien inutilisées par le front', () => {
    for (const w of Object.values(WINDOWS)) {
      const used = reachableCommands(w.roots, commands);
      for (const orphan of Object.keys(ORPHANS)) expect(used.has(orphan), orphan).toBe(false);
    }
  });

  it('les commandes de capture ne sont accordées qu’aux overlays, celles de l’historique qu’à sa fenêtre', () => {
    for (const label of ['editor-1', 'pinned-1', 'quick', 'settings', 'history', 'welcome']) {
      const allowed = allowedFor(label);
      for (const c of ['finish_area', 'magnifier', 'selection_relay', 'scroll_start', 'cancel_capture']) expect(allowed.has(c), `${label} : ${c}`).toBe(false);
    }
    for (const label of ['overlay-0', 'editor-1', 'pinned-1', 'quick', 'settings', 'welcome'])
      expect(allowedFor(label).has('history_delete'), label).toBe(false);
    for (const label of ['overlay-0', 'editor-1', 'pinned-1', 'quick', 'history', 'welcome'])
      for (const c of ['set_settings', 'open_folder', 'choose_save_directory', 'suspend_shortcuts']) expect(allowedFor(label).has(c), `${label} : ${c}`).toBe(false);
  });
});
