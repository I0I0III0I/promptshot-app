/**
 * Navigation de PromptShot, reprise du prototype du canvas.
 * Reducer pur et typé : testable sans UI, branchable sur useReducer (ou XState plus tard).
 *
 *   const [state, dispatch] = useReducer(appFlow, initialFlow);
 *   dispatch({ type: 'HOTKEY_ALL_IN_ONE' });
 */

export type Scene =
  | 'idle'          // rien à l'écran, app dans la zone de notification
  | 'allInOne'      // HUD de choix du mode, écran figé
  | 'selectArea'    // sélection de zone (ou de texte si ocr)
  | 'selectWindow'  // survol / clic d'une fenêtre
  | 'timer'         // compte à rebours avant plein écran
  | 'scrolling'     // capture défilante en cours
  | 'quickAccess'   // overlay après capture
  | 'editor'
  | 'background'
  | 'pinned'
  | 'ocrResult'
  | 'history'
  | 'settings';

export type CaptureMode = 'area' | 'window' | 'screen' | 'scroll' | 'ocr';
export type CaptureSource = Exclude<CaptureMode, 'ocr'>;

export interface FlowState {
  scene: Scene;
  mode: CaptureMode;
  timerOn: boolean;
  /** Secondes restantes quand scene === 'timer'. */
  countdown: number;
  /** Origine de la dernière capture (pour l'overlay et l'historique). */
  lastSource: CaptureSource | null;
  /** Une capture fermée reste restaurable tant que ce champ est renseigné. */
  closedCapture: CaptureSource | null;
  pinLocked: boolean;
}

export const TIMER_SECONDS = 3;

export const initialFlow: FlowState = {
  scene: 'idle', mode: 'area', timerOn: false, countdown: TIMER_SECONDS,
  lastSource: null, closedCapture: null, pinLocked: false,
};

export type FlowEvent =
  | { type: 'HOTKEY_ALL_IN_ONE' }
  | { type: 'START'; mode: CaptureMode; withTimer?: boolean }
  | { type: 'SET_MODE'; mode: CaptureMode }
  | { type: 'TOGGLE_TIMER' }
  | { type: 'CONFIRM' }                 // ↵ / « Capturer » / clic sur la fenêtre / « Terminer »
  | { type: 'TICK' }                    // 1 s écoulée pendant le minuteur
  | { type: 'CANCEL' }                  // Échap
  | { type: 'OPEN'; scene: Extract<Scene, 'editor' | 'background' | 'pinned' | 'ocrResult' | 'history' | 'settings'> }
  | { type: 'APPLY_BACKGROUND' }
  | { type: 'CLOSE_OVERLAY' }
  | { type: 'RESTORE_OVERLAY' }
  | { type: 'TOGGLE_PIN_LOCK' }
  | { type: 'CLOSE' };                  // ferme la fenêtre courante

/** Scène de départ pour un mode donné. */
function sceneForMode(mode: CaptureMode, timerOn: boolean): Scene {
  switch (mode) {
    case 'area': case 'ocr': return 'selectArea';
    case 'window': return 'selectWindow';
    case 'scroll': return 'scrolling';
    case 'screen': return timerOn ? 'timer' : 'quickAccess';
  }
}

function captured(s: FlowState, source: CaptureSource): FlowState {
  return { ...s, scene: 'quickAccess', lastSource: source, closedCapture: null, countdown: TIMER_SECONDS };
}

export function appFlow(s: FlowState, e: FlowEvent): FlowState {
  switch (e.type) {
    case 'HOTKEY_ALL_IN_ONE':
      // Raccourci ignoré pendant une capture en cours pour éviter les doubles déclenchements.
      if (s.scene === 'selectArea' || s.scene === 'selectWindow' || s.scene === 'scrolling' || s.scene === 'timer') return s;
      return { ...s, scene: 'allInOne' };

    case 'START': {
      const timerOn = e.withTimer ?? s.timerOn;
      const next = { ...s, mode: e.mode, timerOn, countdown: TIMER_SECONDS };
      // Plein écran sans minuteur : capture immédiate.
      if (e.mode === 'screen' && !timerOn) return captured(next, 'screen');
      return { ...next, scene: sceneForMode(e.mode, timerOn) };
    }

    case 'SET_MODE':
      return s.scene === 'allInOne' ? { ...s, mode: e.mode } : s;

    case 'TOGGLE_TIMER':
      return { ...s, timerOn: !s.timerOn };

    case 'CONFIRM':
      switch (s.scene) {
        case 'allInOne':
          if (s.mode === 'screen' && !s.timerOn) return captured(s, 'screen');
          return { ...s, scene: sceneForMode(s.mode, s.timerOn), countdown: TIMER_SECONDS };
        case 'selectArea':
          return s.mode === 'ocr' ? { ...s, scene: 'ocrResult' } : captured(s, 'area');
        case 'selectWindow': return captured(s, 'window');
        case 'scrolling': return captured(s, 'scroll');
        case 'timer': return captured(s, 'screen');   // « Maintenant »
        default: return s;
      }

    case 'TICK':
      if (s.scene !== 'timer') return s;
      return s.countdown <= 1 ? captured(s, 'screen') : { ...s, countdown: s.countdown - 1 };

    case 'CANCEL':
      if (['allInOne', 'selectArea', 'selectWindow', 'timer', 'scrolling'].includes(s.scene)) {
        return { ...s, scene: 'idle', countdown: TIMER_SECONDS };
      }
      if (s.scene === 'background') return { ...s, scene: 'editor' };
      return s;

    case 'OPEN':
      // Éditeur, arrière-plan, épinglage et OCR exigent une capture.
      if (['editor', 'background', 'pinned', 'ocrResult'].includes(e.scene) && !s.lastSource) return s;
      return { ...s, scene: e.scene, pinLocked: e.scene === 'pinned' ? false : s.pinLocked };

    case 'APPLY_BACKGROUND':
      return s.scene === 'background' ? { ...s, scene: 'editor' } : s;

    case 'CLOSE_OVERLAY':
      return s.scene === 'quickAccess' ? { ...s, scene: 'idle', closedCapture: s.lastSource } : s;

    case 'RESTORE_OVERLAY':
      return s.closedCapture ? { ...s, scene: 'quickAccess', closedCapture: null } : s;

    case 'TOGGLE_PIN_LOCK':
      return s.scene === 'pinned' ? { ...s, pinLocked: !s.pinLocked } : s;

    case 'CLOSE':
      if (s.scene === 'background') return { ...s, scene: 'editor' };
      if (s.scene === 'ocrResult') return { ...s, scene: s.lastSource ? 'quickAccess' : 'idle' };
      return { ...s, scene: 'idle' };
  }
}
