import {writeFileSync} from 'node:fs';
import {createCanvas} from '@napi-rs/canvas';
import {parse} from '../src/editor/model/pshot';
import {createDocument} from '../src/editor/model/ops';
import {BACKGROUND_PRESETS} from '../src/editor/model/backgroundPresets';
const c=createCanvas(5,3),png=c.toDataURL('image/png').split(',')[1];
const file={format:'pshot',version:1,image:{w:5,h:3,png},document:createDocument({w:5,h:3,ref:'SYNTH'})};
const solid={version:1,padding:3,ratio:'16:9',alignment:'center',fill:{type:'solid',color:'#123456'}};
const cases:{name:string;file:unknown;accepted:boolean}[]=[];
function add(name:string,background:unknown,expected:boolean){const f={...file,document:{...file.document,background}},json=JSON.stringify(f);let accepted=true;try{parse(json);}catch{accepted=false;}if(accepted!==expected)throw new Error(`Frontend corpus expectation ${name}`);cases.push({name,file:f,accepted});}
cases.push({name:'legacy',file,accepted:true});
add('solid',solid,true);
for(const id of Object.keys(BACKGROUND_PRESETS))add(`preset-${id}`,{...solid,fill:{type:'preset',id}},true);
for(const fit of ['cover','contain'])add(`image-${fit}`,{...solid,fill:{type:'image',w:5,h:3,ref:`data:image/png;base64,${png}`,fit}},true);
for(const [i,b] of [null,{}, {...solid,version:2},{...solid,version:'1'},{...solid,padding:.1},{...solid,padding:-1},{...solid,padding:16384},{...solid,padding:true},{...solid,ratio:'5:4'},{...solid,alignment:'diagonal'},{...solid,extra:true},{...solid,fill:{type:'solid',color:'red'}},{...solid,fill:{type:'solid',color:'#fff'}},{...solid,fill:{type:'preset',id:'missing'}},{...solid,fill:{type:'preset',id:'toString'}},{...solid,fill:{type:'image',w:5,h:3,ref:'https://example.invalid/a.png',fit:'cover'}},{...solid,fill:{type:'image',w:1,h:3,ref:`data:image/png;base64,${png}`,fit:'cover'}},{...solid,fill:{type:'image',w:5,h:3,ref:`data:image/png;base64,${png}`,fit:'stretch'}}].entries())add(`invalid-${i}`,b,false);
const imageFill={type:'image',w:5,h:3,ref:`data:image/png;base64,${png}`,fit:'cover'};
const raw=globalThis.atob(png);
const badCrc=raw.slice(0,raw.length-1)+String.fromCharCode(raw.charCodeAt(raw.length-1)^1);
add('image-bad-crc',{...solid,fill:{...imageFill,ref:`data:image/png;base64,${btoa(badCrc)}`}},false);
add('image-trailing',{...solid,fill:{...imageFill,ref:`data:image/png;base64,${btoa(raw+'x')}`}},false);
add('image-oversize-declared',{...solid,fill:{...imageFill,w:16384,h:16384}},false);
for(const [name,crop,expected] of [
 ['fractional',{x:.2,y:.2,w:4.6,h:2.6},true],
 ['empty-inward',{x:.2,y:.2,w:.5,h:.5},false],
 ['outside',{x:-1,y:0,w:3,h:2},false],
] as const){const f={...file,document:{...file.document,background:solid,crop}};let accepted=true;try{parse(JSON.stringify(f));}catch{accepted=false;}if(accepted!==expected)throw new Error(name);cases.push({name,file:f,accepted});}
writeFileSync('tests/out/v2-background-core/project-corpus.json',JSON.stringify(cases,null,2));
console.log(`${cases.length} real frontend validated corpus cases`);
