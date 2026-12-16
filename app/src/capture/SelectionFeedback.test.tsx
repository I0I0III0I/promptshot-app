// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {AllInOne} from './AllInOneHud';
vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(async()=>undefined)}));
const mon={index:201,name:'synthetic',primary:true,x:-2400,y:-1200,w:2400,h:1200,scale:1.5};
let clean=async()=>{};
afterEach(async()=>clean());
function pointer(el:Element,type:string,x:number,y:number,shiftKey=false){const e=new Event(type,{bubbles:true});Object.assign(e,{clientX:x,clientY:y,pointerId:1,button:0,shiftKey});el.dispatchEvent(e);}
it('Maj constrains a new drag; Espace moves it and release resumes drawing without a jump',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true}); Object.defineProperty(window,'devicePixelRatio',{value:1.5,configurable:true});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);clean=async()=>{await act(async()=>root.unmount());host.remove();};
 await act(async()=>root.render(<AllInOne mon={mon} onEnd={()=>{}} showMagnifier={false}/>));
 const surface=host.firstElementChild!;
 const rect=()=>{const el=host.querySelector<HTMLElement>('[data-testid="aio-selection"]')!;return [el.style.left,el.style.top,el.style.width,el.style.height];};
 await act(async()=>{pointer(surface,'pointerdown',10,10);pointer(surface,'pointermove',50,30,true);});
 expect(rect()[2]).toBe(rect()[3]);
 const before=rect();
 await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true})));
 await act(async()=>pointer(surface,'pointermove',70,50,true));
 expect(rect().slice(2)).toEqual(before.slice(2));expect(rect()[0]).not.toBe(before[0]);
 const moved=rect();await act(async()=>window.dispatchEvent(new KeyboardEvent('keyup',{key:' ',bubbles:true})));
 await act(async()=>pointer(surface,'pointerup',70,50,true));expect(rect()).toEqual(moved);
 const labelled=(name:string)=>{const label=[...host.querySelectorAll('label')].find(e=>e.textContent===name)!;expect(label).toBeDefined();return document.getElementById(label.htmlFor) as HTMLInputElement;};
 const width=labelled('Largeur'),height=labelled('Hauteur');
 expect(width.getAttribute('role')).toBe('spinbutton');expect(height.getAttribute('role')).toBe('spinbutton');
 expect(width).not.toBeNull();expect(height).not.toBeNull();
 expect(Number(width.value)).toBeCloseTo(parseFloat(moved[2])*1.5);
 expect(Number(height.value)).toBeCloseTo(parseFloat(moved[3])*1.5);
 expect(width.disabled).toBe(false);expect(height.disabled).toBe(false);
});
