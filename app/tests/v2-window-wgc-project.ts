// Offline integration witness: native converted+encoded SYNTH original -> actual
// editable-project codec -> reopen. Never starts Tauri or reads the desktop.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {serialize,parse,type PshotFile} from '../src/editor/model/pshot';
import {createDocument} from '../src/editor/model/ops';
const out=process.argv[2];if(!out)throw new Error('private evidence directory required');
const original=readFileSync(join(out,'original.png'));
const png=original.toString('base64');
const file:PshotFile={format:'pshot',version:1,image:{w:4,h:1,png},document:createDocument({w:4,h:1,ref:'quick://SYNTH-only/full'})};
const encoded=serialize(file);writeFileSync(join(out,'synthetic.pshot'),encoded);
const reopened=parse(readFileSync(join(out,'synthetic.pshot'),'utf8'));
assert.equal(reopened.image.png,png);assert.deepEqual(Buffer.from(reopened.image.png,'base64'),original);
assert.equal(reopened.document.image.ref,file.document.image.ref);
assert.throws(()=>serialize({...file,image:{...file.image,w:5}}));
writeFileSync(join(out,'project-roundtrip.json'),JSON.stringify({source:'native window_pixels::transparent_png SYNTH',dimensions:[4,1],encodedOriginalIdentical:true,dimensionMismatchRejected:true,codec:'actual model/pshot.ts serialize + parse',nativeAppLaunched:false},null,2));
console.log('PASS actual .pshot codec preserves native PNG bytes; dimension mismatch rejected');
