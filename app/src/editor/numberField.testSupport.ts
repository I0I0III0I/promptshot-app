import {act} from 'react';
/** Query the official field by its accessible label association, not legacy aria-label. */
export function numberInput(host:Element,label:string):HTMLInputElement|null {
 const el=Array.from(host.querySelectorAll('label')).find(e=>e.textContent===label);
 return el?host.querySelector<HTMLInputElement>(`input[id="${el.htmlFor}"]`):null;
}
export async function setNumber(input:HTMLInputElement,value:string):Promise<void> {
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
}
