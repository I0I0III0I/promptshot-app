// No desktop interaction: isolated Edge --headless, synthetic DOM from the component test.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const scratch = join(process.env.LOCALAPPDATA, 'hermes', 'cache', 'scratch');
mkdirSync(scratch,{recursive:true});
const dir = mkdtempSync(join(scratch, 'editor-layout-'));
const fixture = join(dir, 'editor.html');
const vitest = spawnSync(process.execPath, [resolve('node_modules/vitest/vitest.mjs'), 'run', 'src/editor/EditorProject.test.tsx'], {
  env:{...process.env,EDITOR_LAYOUT_FIXTURE:fixture},encoding:'utf8',timeout:60000,
});
console.log(vitest.stdout); console.error(vitest.stderr);
if (vitest.status) process.exit(vitest.status);
const edge = process.env.EDGE_HEADLESS || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let failed = false;
for (const [w,h,theme] of [[720,480,'dark'],[1009,631,'dark'],[720,480,'light'],[1009,631,'light']]) {
  let result;
  let windowW=w, windowH=h;
  for (let attempt=0; attempt<3; attempt++) {
    const run = spawnSync(edge, ['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',`--user-data-dir=${join(dir,`profile-${w}-${theme}`)}`,`--window-size=${windowW},${windowH}`,'--force-device-scale-factor=1','--dump-dom',pathToFileURL(fixture).href+(theme==='light'?'#light':'')],{encoding:'utf8',timeout:60000,maxBuffer:2000000});
    if (run.error || run.status) throw run.error || new Error(run.stderr);
    const raw = run.stdout.match(/<pre id="layout-result">(.*?)<\/pre>/s)?.[1];
    if (!raw) throw new Error('No layout result: '+run.stderr);
    result=JSON.parse(raw.replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>'));
    if (result.viewport[0]===w && result.viewport[1]===h) break;
    windowW += w-result.viewport[0]; windowH += h-result.viewport[1];
  }
  if (result.viewport[0]!==w || result.viewport[1]!==h) throw new Error('Viewport prerequisite failed: '+JSON.stringify(result.viewport));
  console.log(JSON.stringify(result));
  if (result.errors.length) failed = true;
}
console.log('SYNTH headless fixture: '+fixture);
process.exitCode=failed?1:0;
