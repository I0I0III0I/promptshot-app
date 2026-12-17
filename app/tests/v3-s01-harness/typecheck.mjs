// Source-only typecheck: real production modules, temporary crate root without
// run()/Builder, no app launch and no mutation of lib.rs or product manifests.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const app=path.resolve('.');const out=path.join(app,'tests/out/v3-s01-integration');
const source=path.join(app,'src-tauri/src');const deps=path.join(app,'src-tauri/target/debug/deps');
const original=fs.readFileSync(path.join(source,'lib.rs'),'utf8');
let root=original.slice(0,original.indexOf('pub fn run()'));
root=root.replace(/^mod (\w+);/gm,(_,name)=>`#[path = ${JSON.stringify(path.join(source,name+'.rs').replaceAll('\\','/'))}] mod ${name};`);
const rootPath=path.join(out,'typecheck-root.rs');fs.writeFileSync(rootPath,root);
const names=['rfd','tempfile','base64','tauri','tauri_plugin_global_shortcut','tauri_plugin_single_instance','serde','serde_json','png','webview2_com','windows_core','windows','windows_sys','drag','arboard','image'];
const files=fs.readdirSync(deps);
const fingerprintDir=path.join(app,'src-tauri/target/debug/.fingerprint');
const fingerprints=fs.readdirSync(fingerprintDir);
const parse=s=>JSON.parse(s,(key,value,ctx)=>typeof value==='number'&&!Number.isSafeInteger(value)?BigInt(ctx.source):value);
const roots=fingerprints.filter(n=>n.startsWith('promptshot-')).map(n=>path.join(fingerprintDir,n,'lib-promptshot_lib.json')).filter(p=>fs.existsSync(p)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs);
const requirements=new Map(parse(fs.readFileSync(roots[0],'utf8')).deps.map(d=>[d[1],BigInt(d[3])]));
console.log('cached app fingerprint',roots[0]);
const args=['--edition=2021','--crate-name','s01_source_witness','--crate-type','lib','--emit=metadata','-L',`dependency=${deps}`,'--out-dir',out,rootPath];
const chosen={};
for(const name of names){
 const candidates=files.filter(f=>f.startsWith('lib'+name+'-')&&(f.endsWith('.rlib')||f.endsWith('.rmeta'))).map(f=>({file:f,mtime:fs.statSync(path.join(deps,f)).mtimeMs})).sort((a,b)=>b.mtime-a.mtime);
 if(!candidates.length)throw new Error('No cached dependency '+name);
 let selected=candidates[0];
 const wanted=requirements.get(name);
 if(wanted!==undefined){
  const match=candidates.find(c=>{
   const hash=c.file.match(/-([a-f0-9]+)\.(?:rlib|rmeta)$/)[1];
   const folder=fingerprints.find(n=>n.endsWith('-'+hash));
   if(!folder)return false;
   const f=path.join(fingerprintDir,folder,'lib-'+name);if(!fs.existsSync(f))return false;
   const hex=fs.readFileSync(f,'utf8').trim();
   return BigInt('0x'+hex)===wanted || BigInt('0x'+hex.match(/../g).reverse().join(''))===wanted;
  });
  if(!match)throw new Error('Exact cached fingerprint missing for '+name);
  selected=match;
 }
 chosen[name]=path.join(deps,selected.file);args.push('--extern',`${name}=${chosen[name]}`);
}
const env={...process.env,CARGO_MANIFEST_DIR:path.join(app,'src-tauri'),CARGO_PKG_NAME:'promptshot',CARGO_PKG_VERSION:'0.1.0',CARGO_PKG_VERSION_MAJOR:'0',CARGO_PKG_VERSION_MINOR:'1',CARGO_PKG_VERSION_PATCH:'0'};
fs.writeFileSync(path.join(out,'typecheck-command.json'),JSON.stringify({command:'rustc',args,chosen},null,2));
const result=spawnSync('rustc',args,{env,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
fs.writeFileSync(path.join(out,'typecheck.txt'),(result.stdout??'')+(result.stderr??''));
console.log('source-only rustc exit='+result.status);if(result.error)console.log(String(result.error));process.exitCode=result.status??1;
