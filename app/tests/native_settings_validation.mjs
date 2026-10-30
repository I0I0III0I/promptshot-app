// Additional real-WebView qualification; no process launch or global keyboard here.
// Called only by the owned native settings runner with --validation.
import { readFileSync } from 'node:fs';

export async function runValidationCases({ settings, file, out, check, until, click, capture }) {
  const original = readFileSync(file);
  const baseline = JSON.parse(original);
  const initialTheme = await settings.evaluate(`document.querySelector('.ps-root').dataset.theme`);
  const cases = [
    ['timer-zero', 'Capture', 'Durée du minuteur', '0', 'timerSeconds', 'Durée invalide : timerSeconds'],
    ['timer-above', 'Capture', 'Durée du minuteur', '61', 'timerSeconds', 'Durée invalide : timerSeconds'],
    ['timer-fraction', 'Capture', 'Durée du minuteur', '1.5', 'timerSeconds', 'Durée invalide : timerSeconds'],
    ['timer-empty', 'Capture', 'Durée du minuteur', '', 'timerSeconds', 'Durée invalide : timerSeconds'],
    ['quick-negative', 'Quick Access', 'Fermeture automatique', '-1', 'quickAccessSeconds', 'Durée invalide : quickAccessSeconds'],
    ['quick-above', 'Quick Access', 'Fermeture automatique', '301', 'quickAccessSeconds', 'Durée invalide : quickAccessSeconds'],
    ['quick-fraction', 'Quick Access', 'Fermeture automatique', '1.5', 'quickAccessSeconds', 'Durée invalide : quickAccessSeconds'],
    ['shortcut-windows', 'Raccourcis', 'Raccourci de capture de zone', 'Win+Shift+S', 'areaShortcut', 'Win réservé'],
    ['shortcut-duplicate', 'Raccourcis', 'Raccourci de capture de zone', 'Ctrl+Ctrl+S', 'areaShortcut', 'Modificateur répété'],
    ['shortcut-f25', 'Raccourcis', 'Raccourci de capture de zone', 'Ctrl+Shift+F25', 'areaShortcut', 'F1–F24 requis'],
  ];
  const inputExpression = label => `(()=>{const labels=[...document.querySelectorAll('label')].filter(x=>x.textContent.trim()===${JSON.stringify(label)});if(labels.length!==1)throw new Error('Expected one input label');const input=document.getElementById(labels[0].htmlFor);if(!(input instanceof HTMLInputElement)||input.disabled)throw new Error('Expected enabled input');return input;})()`;
  for (const [name, tab, label, value, key, expectedError] of cases) {
    await click(settings, tab);
    const expression = inputExpression(label);
    const actual = await settings.evaluate(`(()=>{const input=${expression};const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return input.value;})()`);
    if (actual !== value) throw new Error(`Input prerequisite failed: ${name}: ${JSON.stringify(actual)}`);
    await until(() => settings.evaluate(`document.querySelector('[role=status]')?.textContent==='Modifications non enregistrées'`));
    await click(settings, 'Enregistrer');
    await until(() => settings.evaluate(`document.querySelector('[role=alert]')?.textContent.includes(${JSON.stringify(expectedError)})`));
    const state = await capture(settings, `invalid-${name}`);
    check(`invalid ${name}: explicit error and unchanged persisted bytes`,
      state.alert?.includes(expectedError) && state.status === 'Modifications non enregistrées' && state.theme === initialTheme && readFileSync(file).equals(original),
      { field: key, value, alert: state.alert, evidence: `invalid-${name}.png` });
    await click(settings, 'Annuler');
    const restored = await settings.evaluate(`(()=>{const input=${expression};return {value:input.value,status:document.querySelector('[role=status]')?.textContent,alert:document.querySelector('[role=alert]')?.textContent,theme:document.querySelector('.ps-root').dataset.theme};})()`);
    check(`invalid ${name}: Cancel restores the actual selected field`,
      restored.value === String(baseline[key]) && restored.status === 'Réglages enregistrés' && !restored.alert && restored.theme === initialTheme && readFileSync(file).equals(original),
      { field: key, restored: restored.value, expected: String(baseline[key]) });
  }
  await click(settings, 'Général');
}
