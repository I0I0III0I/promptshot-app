import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const capture=readFileSync('src-tauri/src/capture.rs','utf8');
const scroll=readFileSync('src-tauri/src/scroll_capture.rs','utf8');
it('carries the typed optional wire axis through the real command into the immutable live session and first registration',()=>{
 expect(capture).toContain('axis: Option<ScrollAxis>');
 expect(capture).toContain('axis.unwrap_or_default()');
 expect(scroll).toContain('axis: ScrollAxis');
 expect(scroll).toContain('"axis":axis');
 expect(scroll).toContain('Manual::with_axis(axis.stitch_axis(),');
 // No axis parameter is accepted after admission, including the worker stop.
 for(const name of ['step','stop','cancel']) {
  const signature=scroll.slice(scroll.indexOf(`pub(super) fn ${name}(`)).split('{')[0];
  expect(signature).not.toContain('axis');
 }
});
