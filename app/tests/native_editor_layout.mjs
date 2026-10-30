// Geometry + real keyboard traversal on the owned, built editor WebView.
import { readFileSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { targets,connect } from './native_cdp.mjs';
import { openOwner } from './native_window_owner.mjs';
const port=Number(process.argv[2]),prefix=process.argv[3];
if(!Number.isInteger(port)||!prefix)throw new Error('port and output prefix required');
const target=(await targets(port)).find(p=>/[?&]w=editor(?:&|$)/.test(p.url));
if(!target)throw new Error('native editor target missing');
const view=await connect(target);
const report={channel:'Actual editor WebView, DOM geometry and native SendInput keys',checks:[]};
function check(name,ok,details={}){report.checks.push({name,ok:!!ok,...details});if(!ok)throw new Error(name);}
let owner;
async function key(vk){ await owner.key('PromptShot — éditeur',vk); }
try{
  owner=await openOwner('editor',process.pid);
  report.owner=owner.identity;
  report.ownership=owner.evidence;
  await view.evaluate(readFileSync(resolve(import.meta.dirname,'editor-layout-check.js'),'utf8'));
  const layout=await view.evaluate(`JSON.parse(document.getElementById('layout-result').textContent)`);
  await view.evaluate(`document.getElementById('layout-result').remove()`);
  check('native renderer geometry and ancestor clipping',layout.errors.length===0,layout);
  await view.evaluate(`document.querySelector('.ed-toolbar').focus()`);
  await key(0x23);await delay(100);
  const end=await view.evaluate(`(()=>{const e=document.querySelector('.ed-toolbar');return{left:e.scrollLeft,width:e.clientWidth,full:e.scrollWidth};})()`);
  check('native End reaches toolbar end',end.full<=end.width||end.left>=end.full-end.width-1,end);
  await key(0x24);await delay(100);
  check('native Home restores toolbar start',await view.evaluate(`document.querySelector('.ed-toolbar').scrollLeft===0`));
  const labels=await view.evaluate(`Array.from(document.querySelectorAll('.ed-toolbar button:not(:disabled)'),b=>b.getAttribute('aria-label'))`);
  for(const label of labels){
    await key(0x09);await delay(40);
    const active=await view.evaluate(`(()=>{const e=document.activeElement,t=document.querySelector('.ed-toolbar'),r=e.getBoundingClientRect(),b=t.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{label:e.getAttribute('aria-label'),rect:[r.left,r.top,r.right,r.bottom],toolbar:[b.left,b.top,b.right,b.bottom],scroll:t.scrollLeft,hit:hit?.outerHTML.slice(0,300),visible:t.contains(e)&&r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1&&(e===hit||e.contains(hit))};})()`);
    check(`native Tab reaches ${label}`,active.label===label&&active.visible,active);
  }
  const image=await view.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  writeFileSync(`${prefix}.png`,Buffer.from(image.data,'base64'));
}catch(error){
  report.error=String(error);throw error;
}finally{
  try{const shot=await view.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${prefix}-final.png`,Buffer.from(shot.data,'base64'));}catch{}
  view.close();
  try{
    const proof=owner?await owner.stop():{released_only:true};
    report.cleanup={ok:true,...proof};
  }catch(error){
    report.cleanup={ok:false,error:String(error)};throw error;
  }finally{
    writeFileSync(`${prefix}.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }
}
