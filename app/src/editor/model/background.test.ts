import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {parse,serialize,type PshotFile} from './pshot';
import {createDocument,rotate,flip,crop} from './ops';
import {createHistory,push,undo,redo} from './history';
import type {Background} from './types';
const solid:Background={version:1,padding:3,ratio:'16:9',alignment:'bottom-right',fill:{type:'solid',color:'#123456'}};
function fixture():PshotFile {const c=createCanvas(5,3);return {format:'pshot',version:1,image:{w:5,h:3,png:c.toDataURL('image/png').split(',')[1]},document:createDocument({w:5,h:3,ref:'SYNTH'})};}
it('roundtrips an optional independently versioned background and preserves originals and undo/redo',()=>{
 const f=fixture(),d={...f.document,background:solid},json=serialize({...f,document:d}),reopened=parse(json);
 expect(reopened.document.background).toEqual(solid);expect(serialize(reopened)).toBe(json);expect(reopened.image).toEqual(f.image);
 const transformed=crop(flip(rotate(reopened.document),'horizontal'),{x:0,y:0,w:2,h:4});expect(transformed.background).toEqual(solid);
 const history=push(createHistory(f.document),transformed);expect(undo(history).present.background).toBeUndefined();expect(redo(undo(history)).present.background).toEqual(solid);
 expect(Object.hasOwn(parse(serialize(f)).document,'background')).toBe(false);
});
it.each([null,{}, {...solid,version:2},{...solid,padding:0.1},{...solid,padding:-1},{...solid,alignment:'diagonal'},{...solid,ratio:'5:4'},{...solid,shadow:60},{...solid,fill:{type:'solid',color:'red'}},{...solid,fill:{type:'preset',id:'missing'}}])('fails closed on malformed or unknown background %j',background=>{
 const f=fixture();expect(()=>parse(JSON.stringify({...f,document:{...f.document,background}}))).toThrow();
});
