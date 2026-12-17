import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Button, Icon, Kbd } from '../ds/components';
import { captureApi, type ScrollAxis } from './api';
import { friendly } from './messages';
import './scrollCapture.css';

type View = { extent?: [number, number]; preview?: { src: string; w: number; h: number } };
type Progress = { sessionId: string; status: string; error?: string; view?: View };

const fmt = (n: number) => n.toLocaleString('fr-FR');

/**
 * Capture défilante (C5) : la fenêtre de commandes est placée nativement HORS de la zone (jamais capturée).
 * Écoute dès l'ouverture : la capture part au premier cran de molette, sans bouton « Commencer ».
 * Panneau latéral avec l'aperçu qui grandit et la taille cumulée ; barre compacte si la place manque.
 */
export function ScrollCapture({ sessionId, axis = 'vertical' }: { sessionId: string; axis?: ScrollAxis }) {
  const arrow = axis === 'horizontal' ? '→' : '↓';
  const [ready, setReady] = useState(false), [listening, setListening] = useState(false), [moved, setMoved] = useState(false);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [error, setError] = useState('');
  const [status, setStatus] = useState(''), [lost, setLost] = useState(false);
  const [view, setView] = useState<View>({});
  const [panel, setPanel] = useState(() => window.innerHeight >= 200);
  const live = useRef(false), pending = useRef(false), cancelling = useRef(false), begun = useRef(false);
  useEffect(() => {
    const resize = () => setPanel(window.innerHeight >= 200);
    window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    live.current = true;
    const un = listen<Progress>('scroll-progress', ({ payload: p }) => {
      if (!live.current || p.sessionId !== sessionId || cancelling.current) return;
      if (p.view) setView(p.view);
      // Raccord perdu : récupérable tant que l'on remonte jusqu'à la dernière partie capturée.
      setLost(p.status === 'lost');
      switch (p.status) {
        case 'error': setFailed(true); setError(friendly(p.error, 'La capture défilante a échoué. Annulez puis recommencez.')); break;
        case 'finishing': pending.current = true; setBusy(true); setStatus(''); break;
        case 'prepared': setListening(false); break;
        case 'moved': setListening(true); setMoved(true); setStatus(''); break;
        case 'quarantine': setStatus('Contenu en mouvement : vérification…'); break;
        case 'lost': setListening(true); setStatus(''); break;
        case 'full': pending.current = true; setBusy(true); setStatus('Taille maximale atteinte (8192 px) : l’image est enregistrée jusqu’ici.'); break;
        case 'no_motion': setStatus('Aucun défilement détecté. Défilez, ou terminez.'); break;
        default: setListening(true); setStatus('');
      }
    });
    un.then(async () => {
      if (!live.current) return;
      setReady(true);
      try {
        await captureApi.scrollStatus(sessionId);
        // C5 : écoute immédiate, le premier cran de molette lance l'acquisition.
        if (live.current && !begun.current && !cancelling.current) {
          begun.current = true;
          await captureApi.scrollBegin(sessionId);
          if (live.current && !cancelling.current) setListening(true);
        }
      } catch (e) { if (live.current) setError(friendly(e, 'La capture défilante n’a pas pu démarrer. Annulez puis recommencez.')); }
    }, e => { if (live.current) setError(friendly(e, 'La capture défilante n’a pas pu démarrer. Annulez puis recommencez.')); });
    return () => { live.current = false; un.then(f => f(), () => {}); };
  }, [sessionId]);
  const finish = async () => {
    if (!ready || !moved || lost || pending.current || failed || cancelling.current) return;
    pending.current = true; setBusy(true); setError('');
    try { await captureApi.scrollStop(sessionId); }
    catch (e) { if (live.current && !cancelling.current) { pending.current = false; setBusy(false); setError(friendly(e, 'La capture n’a pas pu être terminée. Réessayez.')); } }
  };
  const cancel = async () => {
    if (cancelling.current) return;
    cancelling.current = true;
    try { await captureApi.scrollCancel(sessionId); }
    catch (e) { if (live.current) { cancelling.current = false; setError(friendly(e, 'Annulation impossible. Réessayez.')); } }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); void cancel(); }
      if (e.key === 'Enter') { e.preventDefault(); void finish(); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  const back = axis === 'horizontal' ? 'revenez un peu vers la gauche' : 'remontez un peu';
  const message = busy ? status || 'Assemblage de l’image…'
    : lost ? `Raccord perdu : ${back} jusqu’à la fin de l’aperçu, puis reprenez ${arrow}.`
    : status || (moved ? `Continuez ${arrow}, puis Terminer.` : listening ? `Faites défiler ${arrow} : la capture démarre au premier cran.` : 'Préparation…');
  const size = view.extent ? `${fmt(view.extent[0])} × ${fmt(view.extent[1])} px` : '';
  const title = `Défilement ${axis === 'horizontal' ? 'horizontal' : 'vertical'} automatique : contenu statique, sans retour arrière.`;
  const actions = <>
    <Button size="sm" variant="ghost" onClick={() => void cancel()}>Annuler<Kbd keys="Échap" /></Button>
    {/* Après un échec, Terminer est sans effet : en barre compacte il cède sa place au message. */}
    {!(failed && !panel) && <Button size="sm" variant="primary" disabled={!ready || !moved || lost || busy || failed} onClick={() => void finish()}>Terminer<Kbd keys="↵" /></Button>}
  </>;
  return <div className={`ps-scroll-hud${panel ? ' is-panel' : ''}`}>
    <div className="ps-float ps-scroll ps-anim-float-in" role="toolbar" aria-label="Capture défilante" data-tip={title}>
      {panel && <div className="ps-scroll__head"><Icon name="scroll" size={14} /><span className="t-sm">Capture défilante</span>{listening && !busy && !failed && <span className="ps-scroll__rec" aria-hidden="true" />}</div>}
      {panel && <div className="ps-scroll__preview" data-testid="scroll-preview">
        {view.preview ? <img src={view.preview.src} alt="Aperçu de la capture" width={view.preview.w} height={view.preview.h} />
          : <span className="ps-scroll__placeholder t-sm t-3"><span className="ps-scroll__arrow" aria-hidden="true">{arrow}</span>Molette pour commencer</span>}
      </div>}
      <div className="ps-scroll__info">
        {error ? <span className="ps-help is-error ps-scroll__error" role="alert">{error}</span> : <>
          <span className="t-sm ps-scroll__status" role="status">{message}</span>
          {size && <span className="t-mono t-sm ps-scroll__size" data-testid="scroll-size">{size}</span>}
        </>}
      </div>
      <div className="ps-scroll__actions">{actions}</div>
    </div>
  </div>;
}
