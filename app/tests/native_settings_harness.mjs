// Real settings WebView + native commands + persisted synthetic preferences.
// Does NOT exercise a physical tray gesture, login startup, or registry mutation.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connect, targets } from './native_cdp.mjs';
import { openOwner, assertEndpointClosed } from './native_window_owner.mjs';

const label = process.argv[2];
if (!process.argv.includes('--armed') || !/^[A-Z0-9_]+$/.test(label ?? '')) throw new Error('LABEL --armed required');
const root = resolve(import.meta.dirname, '..');
const exe = resolve(root, 'src-tauri/target/release/promptshot.exe');
const existing = execFileSync('tasklist', ['/FI', 'IMAGENAME eq promptshot.exe', '/FO', 'CSV', '/NH']);
if (existing.toString('latin1').toLowerCase().includes('"promptshot.exe"')) throw new Error('Existing app prevents isolation');
const parent = resolve(root, 'tests/out/settings-ui');mkdirSync(parent, { recursive: true });
const out = resolve(parent, label);mkdirSync(out);
const config = resolve(out, 'config');mkdirSync(config);
const live = resolve(out, 'live');mkdirSync(live);
const file = resolve(config, 'settings.json');
const initial = { version: 1, theme: 'dark', launchAtStartup: false, saveDirectory: resolve(out, 'SYNTH saved'), imageFormat: 'png', areaShortcut: 'Ctrl+Shift+S', showMagnifier: true, showCrosshair: true, timerSeconds: 3, quickAccessSeconds: 0, quickAccessPosition: 'bottom-left', quickAccessSize: 'medium' };
writeFileSync(file, JSON.stringify(initial));
const original = readFileSync(file);
const report = { exe_sha256: createHash('sha256').update(readFileSync(exe)).digest('hex'), channel: 'Actual native WebViews, local CDP and real persistence; DOM clicks except native WM_CLOSE', checks: [] };
const connections = [];
let child;
let port;
function check(name, ok, details = {}) {
  report.checks.push({ name, ok: !!ok, ...details });console.log(ok ? 'OK' : 'FAIL', name, details);
  if (!ok) throw new Error(name);
}
async function until(fn, timeout = 15000) {
  const end = Date.now() + timeout;let last;
  while (Date.now() < end) { try { last = await fn();if (last) return last; } catch {}await delay(100); }
  throw new Error(`Timed out waiting for native state (${String(last)})`);
}
async function click(view, text) {
  await view.evaluate(`(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)throw new Error('Missing/enabled button: '+${JSON.stringify(text)});b.click();})()`);
  await delay(150);
}
async function capture(view, name) {
  const image = await view.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(resolve(out, `${name}.png`), Buffer.from(image.data, 'base64'));
  const state = await view.evaluate(`({viewport:[innerWidth,innerHeight],theme:document.querySelector('.ps-root')?.dataset.theme,section:document.querySelector('h1')?.textContent,status:document.querySelector('[role=status]')?.textContent,alert:document.querySelector('[role=alert]')?.textContent,documentBox:{client:[document.documentElement.clientWidth,document.documentElement.clientHeight],scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight]}})`);
  writeFileSync(resolve(out, `${name}.json`), JSON.stringify(state, null, 2));return state;
}
try {
  const server = createServer();await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;await new Promise(r => server.close(r));
  report.launchAttempted = true;
  child = await openOwner('launch', exe, { env: { ...process.env, PROMPTSHOT_CONFIG_DIR: config, PROMPTSHOT_TEST_OUT: live,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `${process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS ?? ''} --remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` } });
  report.owner = child.identity;
  report.ownership = child.evidence;
  await delay(4000);
  const mainTarget = await until(async () => (await targets(port)).find(p => p.url.startsWith('http://tauri.localhost') && !/[?&]w=(quick|overlay)/.test(p.url)));
  const main = await connect(mainTarget);connections.push(main);
  await main.evaluate(`window.__TAURI_INTERNALS__.invoke('open_settings')`);
  const target = await until(async () => (await targets(port)).find(p => /[?&]w=settings(?:&|$)/.test(p.url)));
  const settings = await connect(target);connections.push(settings);
  await until(() => settings.evaluate(`document.querySelector('[role=status]')?.textContent==='Réglages enregistrés'`));
  check('native settings window loaded', true);
  await main.evaluate(`window.__TAURI_INTERNALS__.invoke('open_settings')`);
  check('opening settings again reuses one WebView', (await targets(port)).filter(p => /[?&]w=settings(?:&|$)/.test(p.url)).length === 1);
  for (const tab of ['Général', 'Raccourcis', 'Capture', 'Quick Access', 'Éditeur', 'À propos']) {
    await click(settings, tab);
    const state = await capture(settings, `dark-${tab.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/gi,'_')}`);
    check(`native section ${tab}`, state.section === tab && state.theme === 'dark');
  }
  if (process.argv.includes('--validation')) await (await import('./native_settings_validation.mjs')).runValidationCases({settings,file,out,check,until,click,capture});
  await click(settings, 'Général');await click(settings, 'Clair');
  check('draft does not persist or apply its theme', readFileSync(file).equals(original) && await settings.evaluate(`document.querySelector('.ps-root').dataset.theme==='dark'`));
  // Native window manager close request, not just the React title-bar callback.
  await child.closeWindow('PromptShot — Réglages');
  await until(() => settings.evaluate(`document.querySelector('[role=alert]')?.textContent.includes('Enregistrez ou annulez')`));
  check('native close is refused with a dirty draft', readFileSync(file).equals(original));
  await capture(settings, 'dirty-close-refused');
  await click(settings, 'Annuler');
  check('Cancel restores the draft', readFileSync(file).equals(original) && await settings.evaluate(`(()=>{const selected=document.querySelectorAll('[role="radiogroup"][aria-label="Thème"] [role="radio"][aria-checked="true"]');return selected.length===1 && selected[0].textContent.trim()==='Sombre' && document.querySelector('.ps-root')?.dataset.theme==='dark' && document.querySelector('[role=status]')?.textContent==='Réglages enregistrés' && !document.querySelector('[role=alert]');})()`));
  await click(settings, 'Clair');await click(settings, 'Enregistrer');
  await until(async () => JSON.parse(readFileSync(file)).theme === 'light' && await settings.evaluate(`document.querySelector('.ps-root').dataset.theme==='light' && document.querySelector('[role=status]').textContent==='Réglages enregistrés'`));
  check('Save persists and applies the light theme', true);
  await capture(settings, 'light-general');
  await click(settings, 'JPG');await click(settings, 'Enregistrer');
  await until(() => JSON.parse(readFileSync(file)).imageFormat === 'jpg');
  check('JPEG preference persists through the real settings form', true);
  await click(settings, 'Capture');
  await settings.evaluate(`document.querySelector('button[role=switch][aria-label="Afficher la loupe"]').click()`);
  await click(settings, 'Enregistrer');
  await until(() => JSON.parse(readFileSync(file)).showMagnifier === false);
  check('capture preference persists through the native form', true);
  await click(settings, 'Général');await click(settings, 'Sombre');await click(settings, 'PNG');await click(settings, 'Enregistrer');
  await until(() => JSON.parse(readFileSync(file)).theme === 'dark' && JSON.parse(readFileSync(file)).imageFormat === 'png');
  check('startup remains disabled throughout theme and capture edits', JSON.parse(readFileSync(file)).launchAtStartup === false);
} catch (error) {
  report.error = String(error);
  throw error;
} finally {
  for (const c of connections) c.close();
  try {
    if (!child && report.launchAttempted) throw new Error('launch failed: owned cleanup not attested');
    const proof = child ? await child.stop() : {};
    if (port) await assertEndpointClosed(port);
    report.cleanup = { ok: true, ...proof, debug_endpoint_closed: !!port };
  } catch (error) {
    report.cleanup = { ok: false, error: String(error) };
    throw error;
  } finally {
    writeFileSync(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(out);
  }
}
