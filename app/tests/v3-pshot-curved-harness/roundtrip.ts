import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createCanvas} from '@napi-rs/canvas';
import {exportRaster} from '../../src/editor/exportRaster';
import {parse, serialize, type PshotFile} from '../../src/editor/model/pshot';
import {IDENTITY, type ArrowAnnotation} from '../../src/editor/model/types';
import {moveArrowHandle} from '../../src/editor/arrowEditing';
import {arrowGeometry} from '../../src/editor/arrowGeometry';

const base: ArrowAnnotation = {id:'double-courbe', type:'arrow', transform:IDENTITY, color:'#ff0000', opacity:1, thickness:16, style:'double', start:{x:20,y:100}, end:{x:300,y:100}, control:{x:160,y:100}};
const variants: [string, ArrowAnnotation][] = [
  ['double-curved', moveArrowHandle(base, 'middle', {x:180,y:220})],
  ...(['standard','curved','double','thin'] as const).map(style => [style, {...base, style}] as [string, ArrowAnnotation]),
  ['double-false', {...base, curved:false}],
];
const root = fileURLToPath(new URL('.', import.meta.url));
const fixtureDir = `${root}/fixtures`;
const png = createCanvas(400,300).toBuffer('image/png').toString('base64');
const mode = process.argv[2];
assert.ok(mode === 'generate' || mode === 'verify', 'use generate, cargo test, then verify');
let count = 0;
for (const [name, annotation] of variants) {
  const file: PshotFile = {format:'pshot', version:1, image:{w:400,h:300,png}, document:{w:400,h:300,image:{w:400,h:300,ref:'original',transform:IDENTITY},crop:null,annotations:[annotation]}};
  if (mode === 'generate') {
    mkdirSync(fixtureDir, {recursive:true});
    writeFileSync(`${fixtureDir}/${name}.pshot`, serialize(file));
  } else {
    const expected = readFileSync(`${fixtureDir}/${name}.pshot`, 'utf8');
    const readback = readFileSync(`${root}/target/readback/${name}.pshot`, 'utf8');
    assert.equal(readback, expected, `${name}: Rust IO changed original bytes`);
    const loaded = parse(readback);
    const original = parse(expected);
    assert.deepEqual(loaded, original);
    const actual = loaded.document.annotations[0] as ArrowAnnotation;
    assert.deepEqual(actual, annotation);
    assert.deepEqual(arrowGeometry(actual), arrowGeometry(annotation));
    if (name === 'double-curved') {
      assert.equal(actual.style,'double'); assert.equal(actual.curved,true);
      assert.equal(arrowGeometry(actual).heads.length,2);
      assert.ok(arrowGeometry(actual).points.length > 2);
    } else if (name !== 'double-false') {
      assert.equal(Object.hasOwn(actual,'curved'), false);
    }
  }
  count++;
}
// Frontend remains the strict annotation validator; Rust transports JSON losslessly.
const valid = JSON.parse(serialize({format:'pshot', version:1, image:{w:400,h:300,png}, document:{w:400,h:300,image:{w:400,h:300,ref:'original',transform:IDENTITY},crop:null,annotations:[variants[0][1]]}}));
for (const bad of ['true', 1, null]) {
  const f = structuredClone(valid); f.document.annotations[0].curved = bad;
  assert.throws(() => parse(JSON.stringify(f)), /curved/);
}
for(const [name,radius] of [['filled-legacy',undefined],['filled-zero',0],['filled-rounded',20]] as const){
  const a={id:'stable-id',type:'rectFill' as const,x:40,y:40,w:80,h:60,color:'#ff0000' as const,opacity:1,thickness:4,transform:IDENTITY,...(radius===undefined?{}:{radius,name:'Zone été'})};
  const file:PshotFile={format:'pshot',version:1,image:{w:400,h:300,png},document:{w:400,h:300,crop:null,image:{w:400,h:300,ref:'original',transform:IDENTITY,...(radius===undefined?{}:{name:'Original SYNTH'})},sources:[{w:400,h:300,ref:`data:image/png;base64,${png}`,transform:IDENTITY,...(radius===undefined?{}:{name:'Second SYNTH'})}],annotations:[a]}};
  if(mode==='generate'){mkdirSync(fixtureDir,{recursive:true});writeFileSync(`${fixtureDir}/${name}.pshot`,serialize(file));}
  else {
    const readback=readFileSync(`${root}/target/readback/${name}.pshot`,'utf8');assert.equal(readback,readFileSync(`${fixtureDir}/${name}.pshot`,'utf8'));const loaded=parse(readback);assert.deepEqual(loaded,file);
    const source=createCanvas(400,300);const raster=exportRaster(loaded.document,source as any,{light:'#ffffff',dark:'#000000'},()=>source as any,createCanvas as any);
    const pixel=(x:number,y:number)=>Array.from(raster.rgba.slice((y*raster.w+x)*4,(y*raster.w+x)*4+4));
    assert.deepEqual(pixel(80,70),[255,0,0,255]);assert.deepEqual(pixel(40,40),radius===20?[0,0,0,0]:[255,0,0,255]);assert.deepEqual(pixel(0,0),[0,0,0,0]);
  }
  count++;
}
import {exportWorkspaceRaster} from '../../src/editor/workspaceExport';
import {createWorkspace} from '../../src/editor/workspace';
{
 const a=createCanvas(16,12),b=createCanvas(16,12);a.getContext('2d').fillStyle='#ff0000';a.getContext('2d').fillRect(0,0,16,12);b.getContext('2d').fillStyle='#0000ff';b.getContext('2d').fillRect(0,0,16,12);
 const png=a.toBuffer('image/png').toString('base64'),ref=b.toDataURL('image/png');
 const f:PshotFile={format:'pshot',version:1,image:{w:16,h:12,png},document:{w:16,h:12,workspace:{version:1,imageOrder:[1,0]},image:{w:16,h:12,ref:'original',name:'Original rouge',transform:[1,0,0,1,-2,-1]},sources:[{w:16,h:12,ref,name:'Second bleu',transform:IDENTITY}],crop:{x:-4,y:-3,w:24,h:20},annotations:[{id:'rounded',name:'Zone hors image',type:'rectFill',x:-4,y:-3,w:4,h:4,radius:2,color:'#00ff00',opacity:1,thickness:1,transform:IDENTITY},{id:'text',type:'text',x:17,y:12,w:3,h:3,text:'A',style:'plain',fontFamily:'Geist Variable',fontSize:2,align:'left',color:'#ffffff',opacity:1,thickness:1,transform:IDENTITY}]}};
 if(mode==='generate')writeFileSync(`${fixtureDir}/workspace.pshot`,serialize(f));
 else{
  const readback=readFileSync(`${root}/target/readback/workspace.pshot`,'utf8');assert.equal(readback,serialize(f));const loaded=parse(readback);assert.deepEqual(loaded,f);
  const render=(file:PshotFile)=>exportWorkspaceRaster(createWorkspace(file.document),a as any,{light:'#ffffff',dark:'#000000'},()=>b as any,createCanvas as any);
  const actual=render(loaded);assert.deepEqual(actual,render(f));assert.equal(actual.w,24);assert.equal(actual.h,20);
  assert.deepEqual(Array.from(actual.rgba.slice((8*24+10)*4,(8*24+10)*4+4)),[255,0,0,255]);
 }
 count++;
}
console.log(`${mode}: ${count} real PNG .pshot fixtures; frontend strict validation and rounded export pixels`);
