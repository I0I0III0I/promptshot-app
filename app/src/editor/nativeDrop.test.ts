import source from '../../src-tauri/src/editor.rs?raw';
import {expect,it} from 'vitest';
it('lets Windows file drops reach the editor HTML drop target, not the Tauri interception',()=>{
 const create=source.slice(source.indexOf('fn create('),source.indexOf('pub fn prewarm'));
 expect(create).toContain('.disable_drag_drop_handler()');
});
