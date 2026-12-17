/** Offline Skia harness, NOT WebView2 / native UI evidence. Uses the normal codec/compositor. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {parse} from '../src/editor/model/pshot';
import {exportRaster} from '../src/editor/exportRaster';
const [project,output]=process.argv.slice(2);
if(!project||!output)throw new Error('Usage: npx tsx scripts/render-export-fixture.ts SYNTH.pshot OUTPUT_DIRECTORY');
const file=parse(await readFile(project,'utf8'));
const source=await loadImage(Buffer.from(file.image.png,'base64'));
const sources=new Map();
for(const s of file.document.sources??[])sources.set(s.ref,await loadImage(Buffer.from(s.ref.split(',')[1],'base64')));
const result=exportRaster(file.document,source as unknown as CanvasImageSource,{light:'#FFFFFF',dark:'#000000'},ref=>sources.get(ref),
 (w,h)=>createCanvas(w,h) as unknown as HTMLCanvasElement);
const out=resolve(output);await mkdir(out,{recursive:true});
await writeFile(join(out,'final.rgba'),result.rgba);
await writeFile(join(out,'dimensions.json'),JSON.stringify({w:result.w,h:result.h}));
console.log(JSON.stringify({renderer:'Skia, not WebView2',output:out,w:result.w,h:result.h,bytes:result.rgba.length}));
