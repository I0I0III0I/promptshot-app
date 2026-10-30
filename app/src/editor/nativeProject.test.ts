import libSource from '../../src-tauri/src/lib.rs?raw';
import traySource from '../../src-tauri/src/tray.rs?raw';
import configSource from '../../src-tauri/tauri.conf.json?raw';
import projectSource from '../../src-tauri/src/project.rs?raw';
import {expect,it} from 'vitest';
const sources:Record<string,string>={'src/lib.rs':libSource,'src/tray.rs':traySource,'tauri.conf.json':configSource};
const native=(p:string)=>sources[p];
it('permits the actual Tauri onCloseRequested destroy path for editor windows',()=>{
 const caps=import.meta.glob('../../src-tauri/capabilities/*.json',{query:'?raw',import:'default',eager:true});
 const editorCaps=Object.values(caps).map(c=>JSON.parse(c as string)).filter(c=>c.windows.includes('*')||c.windows.includes('editor-*'));
 expect(editorCaps.flatMap(c=>c.permissions)).toContain('core:window:allow-destroy');
});
it('wires first and subsequent launch project routing before capture fallback',()=>{
 const lib=native('src/lib.rs');expect(lib).toContain('project::handle_launch(app, &args');expect(lib).toContain('project::handle_launch(app.handle()');
 expect(lib.indexOf('project::handle_launch(app, &args')).toBeLessThan(lib.indexOf('test_fixture::inject_if_requested'));
 for(const c of ['project_open','project_save','project_accept','project_reject','project_original','project_confirm_close'])expect(lib).toContain(`project::${c}`);
});
it('tray quit cannot silently discard open editors',()=>{
 expect(native('src/tray.rs')).toContain('crate::editor::request_quit(app)');
});
it('prepares window readiness before publishing a project snapshot',()=>{
 const open=projectSource.slice(projectSource.indexOf('fn open_path('),projectSource.indexOf('pub fn handle_launch('));
 expect(open.indexOf('prepare_project')).toBeLessThan(open.indexOf('.insert('));
});
it('prepares a non-elevated NSIS bundle with pshot association without installing it',()=>{
 const c=JSON.parse(native('tauri.conf.json'));expect(c.bundle.fileAssociations).toEqual(expect.arrayContaining([expect.objectContaining({ext:['pshot'],role:'Editor'})]));expect(c.bundle.targets).toContain('nsis');expect(c.bundle.windows.nsis.installMode).toBe('currentUser');
});
