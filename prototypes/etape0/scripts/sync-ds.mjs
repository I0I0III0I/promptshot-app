// Intégration du design system, étape 1 du README : copie de src/styles et src/components
// depuis design/promptshot-ui, à l'identique. La copie (src/ds) est ignorée par git.
import { cpSync, rmSync } from 'node:fs';
const from = new URL('../../../design/promptshot-ui/src/', import.meta.url);
const to = new URL('../src/ds/', import.meta.url);
rmSync(to, { recursive: true, force: true });
for (const d of ['styles', 'components']) cpSync(new URL(d, from), new URL(d, to), { recursive: true });
console.log('design system copié dans src/ds');
