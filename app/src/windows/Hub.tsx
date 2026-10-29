import { useEffect, useReducer } from 'react';
import { listen } from '@tauri-apps/api/event';
import { appFlow, initialFlow, type FlowEvent } from '../ds/flow/appFlow';

/**
 * Fenêtre invisible qui porte l'état de navigation (appFlow) de toute l'application.
 * Les événements viennent du raccourci global et du menu de la zone de notification (côté Rust).
 */
export function Hub() {
  const [flow, dispatch] = useReducer(appFlow, initialFlow);

  useEffect(() => {
    const un = listen<FlowEvent>('flow', (e) => dispatch(e.payload));
    return () => { un.then((f) => f()); };
  }, []);

  useEffect(() => {
    // Trace de développement : l'état courant est visible dans les outils de la WebView.
    console.debug('[flow]', flow.scene, flow);
  }, [flow]);

  return null;
}
