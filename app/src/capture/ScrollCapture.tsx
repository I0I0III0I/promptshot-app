import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Button } from '../ds/components';
import { captureApi, type ScrollAxis } from './api';
import './scrollCapture.css';

/** Same overlay, resized natively outside the physical viewport. No pixel IPC. */
export function ScrollCapture({ sessionId, axis = 'vertical' }: { sessionId: string; axis?: ScrollAxis }) {
  const direction = axis === 'horizontal' ? 'vers la droite' : 'vers le bas';
  const [ready,setReady]=useState(false), [busy,setBusy]=useState(false), [active,setActive]=useState(false);
  const [failed,setFailed]=useState(false), [error,setError]=useState('');
  const [message,setMessage]=useState('Choisissez Commencer, puis pointez la cible et utilisez la molette.');
  const live=useRef(false), pending=useRef(false), cancelling=useRef(false);
  useEffect(()=>{
    live.current=true;
    const un=listen<{sessionId:string;status:string;error?:string}>('scroll-progress',({payload:p})=>{
      if(!live.current || p.sessionId!==sessionId || cancelling.current)return;
      if(p.status==='error'){setFailed(true);setError(p.error??'Assemblage refusé. Annulez cette session.');}
      else if(p.status==='finishing'){pending.current=true;setBusy(true);}
      else if(p.status==='prepared'){setActive(false);}
      else if(p.status==='moved'){setActive(true);setMessage(`Assemblage automatique. Continuez ${direction}, ou choisissez Arrêter.`);}
      else if(p.status==='quarantine')setMessage('Contenu instable : vérification automatique en cours…');
      else if(p.status==='no_motion')setMessage('Aucun mouvement observé : fin non certaine. Défilez puis réessayez, ou arrêtez explicitement.');
      else {setActive(true);setMessage(`Écoute automatique. Faites défiler la cible ${direction}.`);}
    });
    un.then(()=>{if(live.current){setReady(true);void captureApi.scrollStatus(sessionId).catch(e=>{if(live.current)setError(String(e));});}},e=>{if(live.current)setError(String(e));});
    return()=>{live.current=false;un.then(f=>f(),()=>{});};
  },[sessionId,direction]);
  const run=async()=>{
    if(!ready || pending.current || failed || cancelling.current)return;
    pending.current=true;setBusy(true);setError('');
    try {
      if(active) await captureApi.scrollStop(sessionId);
      else {
        await captureApi.scrollBegin(sessionId);
        if(live.current && !cancelling.current){setActive(true);pending.current=false;setBusy(false);}
      }
    }
    catch(e){if(live.current && !cancelling.current){pending.current=false;setBusy(false);setError(String(e));}}
  };
  const cancel=async()=>{
    if(cancelling.current)return;
    cancelling.current=true;
    try{await captureApi.scrollCancel(sessionId);}
    catch(e){if(live.current){cancelling.current=false;setError(String(e));}}
  };
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();void cancel();}};
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  });
  const help=`Défilement ${axis === 'horizontal' ? 'horizontal' : 'vertical'} automatique ${direction}. Contenu statique uniquement, sans retour arrière. Gardez la cible immobile au départ, puis défilez progressivement à la molette ; sauts et animations peuvent être refusés.`;
  return <div className="ps-scroll-hud">
    <div className="ps-scroll-bar ps-glass" role="toolbar" aria-label="Capture défilante" title={help}>
      <Button size="sm" variant="primary" disabled={!ready||busy||failed} onClick={()=>void run()}>{active?'Arrêter':'Commencer'}</Button>
      <Button size="sm" variant="ghost" title="Annuler (Échap)" onClick={()=>void cancel()}>Annuler</Button>
    </div>
    <span className="ps-scroll-status" role="status">{busy?'Finalisation automatique… Annuler reste disponible.':message}</span>
    {error&&<span className="ps-scroll-error" role="alert" title={error}>{error}</span>}
  </div>;
}
