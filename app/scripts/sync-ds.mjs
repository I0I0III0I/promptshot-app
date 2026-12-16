// Intégration du design system (README, étape 1) : copie de src/styles, src/components et src/flow
// depuis design/promptshot-ui, à l'identique. La copie (src/ds) est ignorée par git : le design system
// reste la seule source de vérité.
import { cpSync, rmSync } from 'node:fs';
const from = new URL('../../design/promptshot-ui/', import.meta.url);
const to = new URL('../src/ds/', import.meta.url);
rmSync(to, { recursive: true, force: true });
for (const d of ['styles', 'components', 'flow', 'lib']) cpSync(new URL(`src/${d}`, from), new URL(d, to), { recursive: true });
console.log('design system copié dans src/ds');
