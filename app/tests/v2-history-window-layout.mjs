// Offline layout gate: real HistoryWindow/DS/CSS/fonts, synthetic native boundary.
// No application process, server, external URL or native screen interaction.
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const out = resolve('../tests/out/v2-history-window/layout');
mkdirSync(out, { recursive: true });
const nativeMock = `
export async function invoke(c) {
 if (c === 'get_settings') return {theme: new URLSearchParams(location.search).get('theme') || 'dark'};
 if (c === 'history_status') return {ready:true,initialization_error:null,last_capture:null,purge:{deferred:0,refused:0,error:null}};
 if (c === 'history_stats') return {entries:1,asset_bytes:2};
 if (c === 'history_list_page') return {records:[{version:1,store_id:'s',entry_id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',captured_at:1,mode:'area',width:100,height:100,thumbnail_width:10,thumbnail_height:10,original_bytes:1,thumbnail_bytes:1}],next:null};
 if (c === 'history_read') throw new Error('synthetic thumbnail unavailable');
 throw new Error('unexpected native command '+c);
}
export async function listen() { return () => {}; }
export function getCurrentWindow() { return {close:async()=>{globalThis.closedByFrontend=true}}; }
`;
await build({
 stdin: { resolveDir: process.cwd(), sourcefile:'layout-entry.tsx', loader:'tsx', contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './src/ds/styles/promptshot.css';
import './src/fonts.css';
import {HistoryWindow} from './src/windows/HistoryWindow';
createRoot(document.getElementById('root')).render(<HistoryWindow/>);
const wait = ms => new Promise(r=>setTimeout(r,ms));
const result = {cases:[], failures:[]};
function inspect(stage) {
 const theme=document.querySelector('.ps-root')?.getAttribute('data-theme');
 if(theme!==new URLSearchParams(location.search).get('theme'))result.failures.push('theme mismatch');
 const controls=[...document.querySelectorAll('button')];
 for(const b of controls){
  b.focus(); b.scrollIntoView({block:'nearest',inline:'nearest'});
  const r=b.getBoundingClientRect();
  let box={left:0,top:0,right:innerWidth,bottom:innerHeight};
  for(let a=b.parentElement;a;a=a.parentElement){
   const s=getComputedStyle(a),ar=a.getBoundingClientRect();
   if(/hidden|clip|auto|scroll/.test(s.overflowX)){box.left=Math.max(box.left,ar.left);box.right=Math.min(box.right,ar.right)}
   if(/hidden|clip|auto|scroll/.test(s.overflowY)){box.top=Math.max(box.top,ar.top);box.bottom=Math.min(box.bottom,ar.bottom)}
  }
  if(r.left<box.left-1||r.right>box.right+1||r.top<box.top-1||r.bottom>box.bottom+1||!r.width||!r.height)result.failures.push(stage+': clipped '+(b.textContent||b.ariaLabel));
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  if(!b.disabled&&hit&&!b.contains(hit))result.failures.push(stage+': occluded '+b.textContent);
 }
 result.cases.push({stage,theme,controls:controls.length,width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight});
}
(async()=>{
 try{
  await document.fonts.ready; await wait(250);
  if(!document.querySelector('[data-history-card]'))throw Error('no synthetic card rendered');
  inspect('idle');
  document.querySelector('[data-history-card]').click();await wait(30);inspect('selected');
  [...document.querySelectorAll('button')].find(b=>b.textContent==='Supprimer').click();await wait(30);inspect('confirm');
  [...document.querySelectorAll('button')].find(b=>b.textContent==='Annuler').click();await wait(30);
  document.querySelector('button[aria-label="Fermer"]').click();await wait(30);
  if(!globalThis.closedByFrontend)throw Error('frontend did not close current window');
 }catch(e){result.failures.push(String(e))}
 const pre=document.createElement('pre');pre.id='result';pre.textContent=JSON.stringify(result);document.body.append(pre);
})();
` },
 outfile:resolve(out,'fixture.js'), bundle:true, format:'iife', jsx:'automatic',
 loader:{'.woff2':'dataurl','.woff':'dataurl'},
 plugins:[{name:'synthetic-native',setup(b){b.onResolve({filter:/^@tauri-apps\/api\//},a=>({path:a.path,namespace:'native'}));b.onLoad({filter:/.*/,namespace:'native'},()=>({contents:nativeMock,loader:'js'}));}}],
});
writeFileSync(resolve(out,'fixture.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><div id="root"></div><script src="fixture.js"></script>');
console.log(out);
