// CPU-only fixture bridge: exercise the existing Background core, no UI/native IPC.
import {createCanvas} from '@napi-rs/canvas';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {backgroundGeometry} from '../../src/editor/model/background';
import {paintBackground} from '../../src/editor/backgroundDrawing';
import type {Background} from '../../src/editor/model/types';

const check=process.argv.includes('--check');
const root=fileURLToPath(new URL('./fixtures/',import.meta.url));
function publish(name:string,bytes:Buffer){
 if(check){if(!readFileSync(root+name).equals(bytes))throw new Error(`Fixture differs: ${name}`);}
 else writeFileSync(root+name,bytes);
}
const image=createCanvas(2,2),ctx=image.getContext('2d');
// Distinct quadrants make cover/contain and centering observable, unlike a solid image.
for(const [x,y,color] of [[0,0,'#102030'],[1,0,'#90a0b0'],[0,1,'#305070'],[1,1,'#d0e0f0']] as const){ctx.fillStyle=color;ctx.fillRect(x,y,1,1);}
const ref=image.toDataURL('image/png');
for(const fit of ['solid','cover','contain'] as const){
 const background:Background={version:1,padding:1,ratio:'4:3',alignment:'center',fill:fit==='solid'?{type:'solid',color:'#204060'}:{type:'image',w:2,h:2,ref,fit}};
 const geometry=backgroundGeometry(4,3,background);
 if(JSON.stringify(geometry)!==JSON.stringify({w:8,h:6,x:2,y:1}))throw new Error('Background placement contract changed');
 const out=createCanvas(geometry.w,geometry.h);
 paintBackground(out.getContext('2d') as unknown as CanvasRenderingContext2D,geometry.w,geometry.h,background.fill,image as unknown as CanvasImageSource);
 publish(`background-${fit}.png`,out.toBuffer('image/png'));
}
console.log(`Existing Background core: 3 ${check?'verified':'generated'} raster fixtures; 4×3 source -> 8×6 output at (2,1), no source resize`);
