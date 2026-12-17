import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const src=(name:string)=>readFileSync(new URL(`../../src-tauri/src/${name}`,import.meta.url),'utf8');
it('owns a live session separately, consumes frozen selection and publishes only a checked final image',()=>{
 const capture=src('capture.rs'), live=src('scroll_capture.rs');
 expect(capture).toContain('pub fn scroll_start'); expect(capture).toContain('pub fn scroll_cancel');
 expect(live).toContain('super::end_session(app)');
 expect(live).toContain('scroll_gdi::grab'); expect(live).not.toContain('Frame::grab'); expect(live).not.toContain('SendInput');
 expect(live).toContain('catch_unwind'); expect(live).toContain('run_on_main_thread');
 expect(live).toContain('scroll_codec::encode_delivery'); expect(live).toContain('push_encoded_with_presentation');
 expect(live.indexOf('scroll_codec::encode_delivery')).toBeLessThan(live.indexOf('push_encoded_with_presentation'));
 expect(live).toContain('is_current'); expect(live).toContain('cancelled.load');
});
it('preserves scroll mode across history write/read/restore and frontend filter',()=>{
 expect(src('history_adapter.rs')).toContain('Mode::Scroll => "scroll"');
 expect(src('capture.rs')).toContain('"scroll" => Some(Mode::Scroll)');
 const store=src('history_store.rs');expect(store.match(/"screen" \| "timer" \| "scroll"/g)?.length).toBe(2);
 expect(readFileSync(new URL('../../src/history/History.tsx',import.meta.url),'utf8')).toContain("value: 'scroll'");
});
