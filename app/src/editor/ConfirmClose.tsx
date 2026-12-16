import {useEffect,useRef} from 'react';
import {Button,Icon} from '../ds/components';
export type CloseChoice='save'|'discard'|'cancel';
/** E16 : dialogue modal natif (focus isolé), titre explicite, action principale nommée. */
export function ConfirmClose({onChoice,project=false}:{onChoice:(choice:CloseChoice)=>void;project?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current!,previous=document.activeElement as HTMLElement|null;const supported=typeof el.showModal==='function';if(supported)el.showModal();else el.open=true;el.querySelector<HTMLButtonElement>('[data-primary]')?.focus();return ()=>{if(supported)el.close();previous?.focus();};},[]);
 return <dialog ref={ref} role="dialog" aria-modal="true" aria-labelledby="ed-close-title" aria-describedby="ed-close-text" className="ed-close" onCancel={e=>{e.preventDefault();onChoice('cancel');}} onKeyDown={e=>{
 e.stopPropagation();if(e.key==='Escape'){e.preventDefault();onChoice('cancel');}
 if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();onChoice('save');}
 if(e.key==='Tab'){const all=Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button'));const index=all.indexOf(document.activeElement as HTMLButtonElement);if(e.shiftKey&&index<=0){e.preventDefault();all.at(-1)?.focus();}else if(!e.shiftKey&&index===all.length-1){e.preventDefault();all[0].focus();}}
 }}>
 <div className="ed-close__body">
  <span className="ed-close__icon" aria-hidden="true"><Icon name="save" size={20}/></span>
  <div className="ed-close__text">
   <h2 id="ed-close-title" className="t-h3">Enregistrer les modifications ?</h2>
   <p id="ed-close-text" className="t-sm t-3">{project?'Les retouches apportées à ce projet seront perdues si vous fermez sans enregistrer.':'Vos annotations seront perdues si vous fermez sans les enregistrer dans un projet PromptShot.'}</p>
  </div>
 </div>
 <div className="ed-close-actions">
  <Button variant="ghost" className="ed-close__discard" onClick={()=>onChoice('discard')}>Ne pas enregistrer</Button>
  <span style={{flex:1}}/>
  <Button variant="secondary" data-cancel onClick={()=>onChoice('cancel')}>Annuler</Button>
  <Button variant="primary" data-primary aria-keyshortcuts="Control+S" onClick={()=>onChoice('save')}>Enregistrer…</Button>
 </div>
 </dialog>;
}
