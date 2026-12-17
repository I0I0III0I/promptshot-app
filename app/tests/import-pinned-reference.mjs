// Import only the inspected official blobs; never synchronize/reset the dirty worktree.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
const root = resolve(import.meta.dirname, '../..');
const revision = 'c30773c0e22218bf6ec5081c957763261bab6193';
const files = ['src/components/GooeyScroll.tsx', 'src/components/NumberField.tsx', 'src/components/index.ts', 'src/lib/liquidPhysics.ts', 'src/lib/numberUtils.ts', 'src/styles/promptshot.css', 'tests/liquid-number.test.ts'];
const receipt = [];
for (const file of files) {
  const rel = 'design/promptshot-ui/' + file;
  const bytes = execFileSync('git', ['show', `${revision}:${rel}`], { cwd: root });
  const target = resolve(root, rel);
  // Abort on local edits; an already imported exact blob is safe to leave alone.
  if (existsSync(target) && !readFileSync(target).equals(bytes)) {
    execFileSync('git', ['diff', '--exit-code', 'HEAD', '--', rel], { cwd: root });
  }
  mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes);
  if (file.startsWith('src/')) {
    const app = resolve(root, 'app/src/ds', file.slice(4));
    mkdirSync(dirname(app), { recursive: true }); writeFileSync(app, bytes);
  }
  receipt.push({ file: rel, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const doc = 'docs/MISE_A_JOUR_CONTROLES_LIQUIDES.md';
const evidence = resolve(root, 'app/tests/out/v3-pinned-reference');
mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'MISE_A_JOUR_CONTROLES_LIQUIDES.md'), execFileSync('git', ['show', `${revision}:${doc}`], { cwd: root }));
writeFileSync(resolve(evidence, 'official-import.json'), JSON.stringify({ revision, files: receipt }, null, 2));
console.log(JSON.stringify({ revision, files: receipt }, null, 2));
