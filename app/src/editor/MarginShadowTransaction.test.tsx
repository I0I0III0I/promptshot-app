// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {BackgroundPanel,DEFAULT_BACKGROUND} from './BackgroundPanel';
import {numberInput} from './numberField.testSupport';
import {createHistory,push,undo,redo} from './model/history';
import type {Background} from './model/types';
vi.mock('./LayoutPresets',()=>({LayoutPresets:()=>null}));
it.each([12,0])('zero transaction restores all state, including same-value legacy zero from %s',async padding=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const initial={background:{...DEFAULT_BACKGROUND,padding,ratio:padding===0?'auto':'1:1'} as Background,shadow:true};
 let history=createHistory(initial);
 const render=()=>root.render(<BackgroundPanel value={history.present.background} revision={history.present} presentationShadow={history.present.shadow} onPresentationShadowChange={()=>{}} onChange={(background,shadow)=>{history=push(history,{background:background!,shadow:shadow??history.present.shadow});render();}} onClose={()=>{}} onImport={async()=>{}} busy={false}/>);
 const input=()=>numberInput(host,'Marge')!;
 const shadow=()=>host.querySelector<HTMLButtonElement>('[aria-label="Ombre de présentation"]')!;
 const type=async(text:string)=>act(async()=>{input().focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),text);input().dispatchEvent(new Event('input',{bubbles:true}));});
 const key=async(key:string)=>act(async()=>{input().dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));});
 try{
  await act(async()=>render());expect(history.present).toEqual(initial);expect(shadow().getAttribute('aria-checked')).toBe('true');
  await type('0');expect(shadow().getAttribute('aria-checked')).toBe('false');expect(shadow().disabled).toBe(true);expect(history.present).toEqual(initial);
  await key('Escape');expect(shadow().getAttribute('aria-checked')).toBe('true');expect(history.past).toHaveLength(0);
  await type('0');await type('bad');await key('Enter');expect(history.present).toEqual(initial);expect(history.past).toHaveLength(0);
  await type('0');await key('Enter');expect(history.present).toMatchObject({background:{padding:0,ratio:'auto'},shadow:false});expect(history.past).toHaveLength(1);
  history=undo(history);await act(async()=>render());expect(history.present).toEqual(initial);
  history=redo(history);await act(async()=>render());expect(shadow().disabled).toBe(true);
  await type('12');await key('Enter');expect(history.present).toMatchObject({background:{padding:12,ratio:'auto'},shadow:false});expect(shadow().disabled).toBe(false);
 }finally{await act(async()=>root.unmount());host.remove();}
});
