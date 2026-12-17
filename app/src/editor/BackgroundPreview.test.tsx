// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {createCanvas} from '@napi-rs/canvas';
import {expect,it,vi} from 'vitest';
import {BackgroundPreview} from './BackgroundPreview';
import {createDocument} from './model/ops';
import type {Background} from './model/types';
for(const kind of ['missing personal asset','oversized output'] as const)it(`fails closed without a source fallback for ${kind}`,async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const source=document.createElement('canvas'),ref=createCanvas(1,1).toDataURL('image/png');
 const background:Background={version:1,padding:kind==='oversized output'?16384:0,alignment:'center',ratio:'auto',fill:kind==='oversized output'?{type:'preset',id:'tide'}:{type:'image',w:1,h:1,ref,fit:'cover'}};
 const doc={...createDocument({w:2,h:2,ref:'capture:SYNTH'}),background};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),get=vi.spyOn(HTMLCanvasElement.prototype,'getContext');
 try{await act(async()=>root.render(<BackgroundPreview doc={doc} source={source} colors={{light:'#FAFAFA',dark:'#050506'}} resolve={()=>undefined} zoom={null} view={{w:800,h:600}}/>));expect(host.querySelector('canvas,img')).toBeNull();expect(host.querySelector('[role=alert]')?.textContent).toContain('Aucun original de remplacement');expect(get).not.toHaveBeenCalled();}
 finally{await act(async()=>root.unmount());host.remove();get.mockRestore();}
});
