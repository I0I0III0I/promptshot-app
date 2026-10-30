// Offline regression: execute the actual injected checker, never a native WebView.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const checker = readFileSync(new URL('./editor-layout-check.js', import.meta.url), 'utf8');

for (const [theme, hash] of [['light', ''], ['dark', '#light'], ['light', '#light'], ['dark', '']]) {
  for (const bodyClass of ['', 'ps-light']) {
  test(`reports applied ${theme} theme with hash ${JSON.stringify(hash)}, body ${JSON.stringify(bodyClass)} without theme mutations`, () => {
    // Include conflicting body classes: tokens are scoped by the nearest .ps.
    const dom = new JSDOM(`<!doctype html><body class="${bodyClass}" style="margin:0">
      <div class="ps ps-root${theme === 'light' ? ' ps-light' : ''}" data-theme="${theme}" style="height:100vh">
        <div class="ed-root">
          <header><span class="ps-titlebar__title">SYNTH</span><span class="ed-project-meta">Saved</span><button>Save</button></header>
          <main class="ed-main"><div class="ed-toolbar"><button aria-label="Crop">Crop</button><button disabled aria-label="Redo">Redo</button></div></main>
          <aside class="ed-panel"><div class="ed-image-actions"><button>Image</button><button>Resize</button></div><div class="ed-image-size"><input><input></div></aside>
          <footer><button>Export</button><span>Status</span></footer>
        </div>
      </div>
    </body>`, { url: `https://native.invalid/?w=editor${hash}`, runScripts: 'outside-only' });
    const { window } = dom;
    try {
      // JSDOM has no layout engine. Keep layout outside this test's theme contract.
      window.HTMLElement.prototype.getBoundingClientRect = () => ({ left:0, top:0, right:1, bottom:1, width:1, height:1 });
      window.HTMLElement.prototype.scrollIntoView = () => {};
      const elements = [...window.document.querySelectorAll('*')];
      const attributes = () => elements.map(el => [...el.attributes].map(a => [a.name, a.value]));
      const before = attributes();
      const observer = new window.MutationObserver(() => {});
      observer.observe(window.document.documentElement, { attributes:true, subtree:true });
      window.eval(checker);
      const mutations = observer.takeRecords();
      observer.disconnect();
      assert.deepEqual(attributes(), before, 'checker must preserve every existing class, style and attribute');
      assert.equal(mutations.length, 0, 'checker must not even transiently change product attributes');
      const result = JSON.parse(window.document.getElementById('layout-result').textContent);
      assert.equal(result.theme, theme, 'applied PsRoot classes, not the URL hash or body, determine theme');
      assert.deepEqual(result.errors, []);
      assert.equal(result.tools, 2);
    } finally {
      window.close();
    }
  });
  }
}
