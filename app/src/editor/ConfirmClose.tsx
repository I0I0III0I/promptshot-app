import {useEffect,useRef} from 'react';
import {Button,PanelSection} from '../ds/components';
export type CloseChoice='save'|'discard'|'cancel';
/** Native modal semantics/focus isolation; existing DS surfaces and buttons. */
export function ConfirmClose({onChoice}:{onChoice:(choice:CloseChoice)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current!,previous=document.activeElement as HTMLElement|null;const supported=typeof el.showModal==='function';if(supported)el.showModal();else el.open=true;el.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();return ()=>{if(supported)el.close();previous?.focus();};},[]);
 return <dialog ref={ref} role="dialog" aria-modal="true" aria-labelledby="ed-close-title" className="ps-panel ed-close" onCancel={e=>{e.preventDefault();onChoice('cancel');}} onKeyDown={e=>{
 e.stopPropagation();if(e.key==='Escape'){e.preventDefault();onChoice('cancel');}
 if(e.key==='Tab'){const all=Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button'));const index=all.indexOf(document.activeElement as HTMLButtonElement);if(e.shiftKey&&index<=0){e.preventDefault();all.at(-1)?.focus();}else if(!e.shiftKey&&index===all.length-1){e.preventDefault();all[0].focus();}}
 }}>
 <PanelSection title="Projet"><h2 id="ed-close-title" className="t-body">Enregistrer les modifications ?</h2><div className="ed-close-actions"><Button onClick={()=>onChoice('save')}>Enregistrer</Button><Button variant="ghost" onClick={()=>onChoice('discard')}>Ne pas enregistrer</Button><Button variant="ghost" data-cancel onClick={()=>onChoice('cancel')}>Annuler</Button></div></PanelSection>
 </dialog>;
}
