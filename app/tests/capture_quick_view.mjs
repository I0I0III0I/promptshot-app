// Capture the actual test WebView renderer, not a desktop region hidden by WDA.
// Only an explicitly debug-enabled, local PromptShot test session is supported.
import { writeFileSync } from 'node:fs';

const port = Number(process.argv[2]);
const prefix = process.argv[3];
if (!Number.isInteger(port) || port < 1024 || port > 65535 || !prefix) {
  throw new Error('Usage: node capture_quick_view.mjs LOCAL_PORT OUTPUT_PREFIX');
}
const pages = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) }).then(r => r.json());
const page = pages.find(p => /[?&]w=quick(?:&|$)/.test(p.url));
if (!page) throw new Error('Owned Quick Access WebView target not found');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('CDP connect timeout')), 5000);
  ws.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
  ws.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('CDP connection failed')); }, { once: true });
});
let id = 0;
const pending = new Map();
ws.addEventListener('message', event => {
  const message = JSON.parse(String(event.data));
  const callback = pending.get(message.id);
  if (callback) { pending.delete(message.id); callback(message); }
});
function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const request = ++id;
    const timeout = setTimeout(() => { pending.delete(request); reject(new Error(`CDP timeout: ${method}`)); }, 5000);
    pending.set(request, message => {
      clearTimeout(timeout);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id: request, method, params }));
  });
}
try {
  const result = await rpc('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.stringify({
      url: location.href, viewport: [innerWidth, innerHeight],
      documentBox: {client:[document.documentElement.clientWidth,document.documentElement.clientHeight], scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight]},
      stackBox: (() => { const r=document.querySelector('.qa-stack').getBoundingClientRect();return {w:r.width,h:r.height}; })(),
      hasFocus: document.hasFocus(),
      active: document.activeElement ? {tag: document.activeElement.tagName, label: document.activeElement.getAttribute('aria-label'), text: document.activeElement.textContent} : null,
      cardFocused: !!document.querySelector('.qa-card:focus-within'),
      toasts: Array.from(document.querySelectorAll('.ps-toast')).map(e => ({text:e.textContent, rect:{x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y,w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height},retry:(()=>{const b=Array.from(e.querySelectorAll('button')).find(b=>b.textContent.trim()==='Réessayer');if(!b)return null;const r=b.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()})),
      progress: Array.from(document.querySelectorAll('.qa-progress')).map(e => e.getAttribute('style')),
      cards: document.querySelectorAll('.qa-card').length
    })`,
  });
  if (result.exceptionDetails || !result.result?.value) throw new Error('DOM observation failed');
  const observation = JSON.parse(result.result.value);
  const screenshot = await rpc('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${prefix}.png`, Buffer.from(screenshot.data, 'base64'));
  writeFileSync(`${prefix}.json`, JSON.stringify({ channel: 'CDP actual WebView renderer, WDA still enabled', ...observation }, null, 2));
  console.log(JSON.stringify(observation));
} finally {
  ws.close();
}
