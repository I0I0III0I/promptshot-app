import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Execute the actual harness assertion, never import the armed native harness.
const harness = readFileSync(new URL('./native_settings_harness.mjs', import.meta.url), 'utf8');
const assertion = harness.split('\n').find(line => line.includes("check('Cancel restores the draft',"));
assert.ok(assertion);
async function accepts({ selected = ['Sombre'], theme = 'dark', unchanged = true, status = 'Réglages enregistrés', alert = null } = {}) {
  const document = {
    querySelector(selector) {
      if (selector === '[role=status]') return { textContent: status };
      if (selector === '[role=alert]') return alert;
      if (selector === '.ps-root') return { dataset: { theme } };
      throw new Error(`Unexpected selector: ${selector}`);
    },
    querySelectorAll(selector) {
      assert.equal(selector, '[role="radiogroup"][aria-label="Thème"] [role="radio"][aria-checked="true"]');
      return selected.map(textContent => ({ textContent }));
    },
  };
  let accepted;
  await vm.runInNewContext(`(async () => { ${assertion} })()`, {
    settings: { evaluate: expression => vm.runInNewContext(expression, { document }) },
    check: (name, ok) => { accepted = Boolean(ok); },
    file: 'synthetic-settings.json', original: Buffer.from('original'),
    readFileSync: () => Buffer.from(unchanged ? 'original' : 'changed'),
  });
  return accepted;
}

test('fake Cancel clearing indicators but retaining Clair is rejected', async () => {
  assert.equal(await accepts({ selected: ['Clair'] }), false);
});
test('real restoration to Sombre with dark applied and identical file is accepted', async () => {
  assert.equal(await accepts(), true);
});
test('wrong applied theme or changed persisted bytes is rejected', async () => {
  assert.equal(await accepts({ theme: 'light' }), false);
  assert.equal(await accepts({ unchanged: false }), false);
});
test('missing or ambiguous selection and dirty indicators are rejected', async () => {
  for (const state of [{ selected: [] }, { selected: ['Sombre', 'Clair'] }, { status: 'Modifications non enregistrées' }, { alert: { textContent: 'error' } }]) {
    assert.equal(await accepts(state), false);
  }
});
