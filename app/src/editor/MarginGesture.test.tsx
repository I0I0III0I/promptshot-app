// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {BackgroundPanel,DEFAULT_BACKGROUND} from './BackgroundPanel';
import {numberInput,setNumber} from './numberField.testSupport';
import {createHistory,push,undo,redo} from './model/history';
import type {Background} from './model/types';
vi.mock('./LayoutPresets',()=>({LayoutPresets:()=>null}));
it('previews typed zero and Auto immediately, then commits margin and ratio once and restores both on undo',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 let history=createHistory<Background>({...DEFAULT_BACKGROUND,ratio:'1:1',padding:12});const preview=vi.fn();
 const render=()=>root.render(<BackgroundPanel value={history.present} onChange={b=>{history=push(history,b!);render();}} onMarginPreview={preview} onClose={()=>{}} onImport={async()=>{}} busy={false}/>);
 try{await act(async()=>render());const input=()=>numberInput(host,'Marge')!;
 await act(async()=>input().focus());
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),'0');input().dispatchEvent(new Event('input',{bubbles:true}));});
 expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({padding:0,ratio:'auto'}),false);expect(history.present.padding).toBe(12);
 expect(host.querySelector('[aria-label="Ratio du fond"] [aria-checked="true"]')?.textContent).toBe('Libre');
 await act(async()=>input().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
 expect(history.present).toMatchObject({padding:0,ratio:'auto'});history=undo(history);expect(history.present).toMatchObject({padding:12,ratio:'1:1'});
 history=redo(history);await act(async()=>render());await setNumber(input(),'24');expect(history.present).toMatchObject({padding:24,ratio:'auto'});
 }finally{await act(async()=>root.unmount());host.remove();}
});
it('groups an active wheel burst, ignores hovered wheel, and cancels Escape without committing the typed draft',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.useFakeTimers();
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const change=vi.fn(),preview=vi.fn();
 try{await act(async()=>root.render(<BackgroundPanel value={{...DEFAULT_BACKGROUND,padding:12}} onChange={change} onMarginPreview={preview} onClose={()=>{}} onImport={async()=>{}} busy={false}/>));const input=numberInput(host,'Marge')!;
 await act(async()=>input.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-1,cancelable:true})));expect(change).not.toHaveBeenCalled();
 await act(async()=>input.focus());
 for(let i=0;i<3;i++){await act(async()=>{vi.advanceTimersByTime(50);input.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-1,cancelable:true}));});}
 expect(change).not.toHaveBeenCalled();expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({padding:15}),undefined);
 await act(async()=>vi.advanceTimersByTime(250));expect(change).toHaveBeenCalledTimes(1);expect(change).toHaveBeenLastCalledWith(expect.objectContaining({padding:15}),undefined);change.mockClear();
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'0');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 expect(change).not.toHaveBeenCalled();expect(numberInput(host,'Marge')!.value).toBe('12');
 }finally{await act(async()=>root.unmount());host.remove();vi.useRealTimers();}
});
