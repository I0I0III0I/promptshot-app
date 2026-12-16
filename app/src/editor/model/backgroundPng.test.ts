import {expect,it,vi} from 'vitest';
import {validateBackgroundPng} from './backgroundPng';
import {headerCases} from '../../../tests/background-png-fixtures';
import {parse} from './pshot';
import {createDocument} from './ops';
// Exact synthetic bytes from the independent review's png-parity-case.json.
const reviewRef='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAwYAAABoxfWYAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAANSURBVAiZY2BgYPgPAAEEAQB9ssjfAAAAAElFTkSuQmCC';

it.each(headerCases())('PNG IHDR admission: $name',({ref,accepted})=>{
 const original=ref;
 if(accepted)expect(()=>validateBackgroundPng(ref,1,1)).not.toThrow();
 else expect(()=>validateBackgroundPng(ref,1,1)).toThrow(/background PNG/);
 expect(ref).toBe(original);
});
it('rejects the independent review CRC-correct bit-depth-3 project without rewriting bytes',()=>{
 const json=JSON.stringify({format:'pshot',version:1,image:{w:1,h:1,png:headerCases()[0].ref.split(',')[1]},document:{...createDocument({w:1,h:1,ref:'SYNTH'}),background:{version:1,padding:0,ratio:'auto',alignment:'center',fill:{type:'image',w:1,h:1,ref:reviewRef,fit:'cover'}}}});
 expect(()=>parse(json)).toThrow(/background PNG/);
});
it('rejects encoded size exceeding 16 MiB before allocating decoded PNG bytes',()=>{
 const decode=vi.spyOn(globalThis,'atob');
 try{expect(()=>validateBackgroundPng('data:image/png;base64,'+'A'.repeat(22369624),1,1)).toThrow();expect(decode).not.toHaveBeenCalled();}finally{decode.mockRestore();}
});
