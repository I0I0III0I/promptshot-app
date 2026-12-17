// Shared by the offline fixture and native WebView; observe, never set the theme.
(() => {
  const errors = [];
  const check = (ok, message) => { if (!ok) errors.push(message); };
  const rect = el => el.getBoundingClientRect();
  const contained = (el, parent) => {
    const a = rect(el), b = rect(parent);
    return a.width > 0 && a.height > 0 && a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
  };
  const root = document.querySelector('.ed-root');
  // PsRoot scopes DS tokens with .ps and .ps-light; the offline fixture uses body.ps.
  const theme = root.closest('.ps').classList.contains('ps-light') ? 'light' : 'dark';
  const visibleThroughAncestors = el => {
    const box = rect(el);
    for (let parent=el.parentElement;parent;parent=parent.parentElement) {
      const css=getComputedStyle(parent), clip=rect(parent);
      if (css.overflowX !== 'visible' && (box.left < clip.left-1 || box.right > clip.right+1)) return false;
      if (css.overflowY !== 'visible' && (box.top < clip.top-1 || box.bottom > clip.bottom+1)) return false;
    }
    return box.left>=0 && box.right<=innerWidth+1 && box.top>=0 && box.bottom<=innerHeight+1;
  };
  const toolbar = document.querySelector('.ed-toolbar');
  const main = document.querySelector('.ed-main');
  const panel = document.querySelector('.ed-panel');
  check(contained(toolbar, main), 'toolbar outside canvas or occluded by inspector');
  check(panel.scrollWidth <= panel.clientWidth, 'inspector horizontal overflow');
  check(root.scrollWidth <= root.clientWidth, 'root horizontal overflow');
  for (const button of toolbar.querySelectorAll('button')) {
    button.scrollIntoView({block:'nearest',inline:'nearest'});
    if (!button.disabled) button.focus();
    check(contained(button, toolbar) && contained(button, main) && visibleThroughAncestors(button), `unreachable tool: ${button.getAttribute('aria-label')}`);
  }
  // Restore start, verify both ends explicitly (including disabled history controls).
  toolbar.scrollLeft = 0;
  check(contained(toolbar.querySelector('button'), toolbar), 'crop clipped at scroll start');
  toolbar.scrollLeft = toolbar.scrollWidth;
  check(contained([...toolbar.querySelectorAll('button')].at(-1), toolbar), 'redo clipped at scroll end');
  for (const el of panel.querySelectorAll('button,input')) {
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    if (!el.disabled) el.focus();
    check(contained(el, panel) && visibleThroughAncestors(el), `inspector control clipped: ${el.getAttribute('aria-label')}`);
  }
  const header = document.querySelector('header');
  for (const el of header.querySelectorAll('button')) check(contained(el, header), `header action clipped: ${el.getAttribute('aria-label') || el.textContent}`);
  const footer=document.querySelector('footer');
  for (const el of footer.querySelectorAll('button')) check(contained(el,footer) && visibleThroughAncestors(el), `footer action clipped: ${el.getAttribute('aria-label') || el.textContent}`);
  check(rect(footer.lastElementChild).width>0 && contained(footer.lastElementChild,footer), 'operation status hidden');
  check(rect(document.querySelector('.ps-titlebar__title')).width > 0, 'document title lost');
  check(rect(document.querySelector('.ed-project-meta')).width > 0, 'document status lost');
  const images = document.querySelector('.ed-image-actions');
  check(new Set(Array.from(images.children, el => rect(el).top)).size === 1, 'image actions stacked');
  const sizeInputs = [...document.querySelectorAll('.ed-image-size input')];
  check(sizeInputs.length === 2 && rect(sizeInputs[0]).top === rect(sizeInputs[1]).top, 'image dimensions not compact');
  const result = document.createElement('pre'); result.id = 'layout-result';
  result.textContent = JSON.stringify({viewport:[innerWidth,innerHeight],theme,errors,tools:toolbar.querySelectorAll('button').length});
  document.body.append(result);
})();
