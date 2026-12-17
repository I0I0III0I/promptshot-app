import { useEffect } from 'react';
import { AVAILABLE, toolByKey, type ToolId } from './tools';
import { useLatest } from './editorHooks';

/** État et actions de l'éditeur dont dépendent les raccourcis (relus au moment de la touche). */
export interface EditorShortcuts {
  /** Dialogue de fermeture ouvert : il garde le clavier pour lui. */
  closePromptOpen(): boolean;
  projectMenu: boolean;
  closeProjectMenu(): void;
  recognition: boolean;
  closeRecognition(): void;
  backgroundOpen: boolean;
  closeBackground(): void;
  loadError: boolean;
  save(saveAs: boolean): void;
  open(): void;
  /** Saisie de texte en cours sur le canevas. */
  textEditing: boolean;
  holdSpace(): void;
  releaseSpace(): void;
  undo(): void;
  redo(): void;
  zoom(direction: 1 | -1): void;
  resetView(): void;
  /** Ctrl+A : absent tant qu'aucun document n'est chargé. */
  selectAll: (() => void) | null;
  copy(): void;
  canPaste(): boolean;
  paste(): void;
  duplicate(): void;
  /** Au moins une annotation sélectionnée (suppression, déplacement aux flèches). */
  hasSelectedAnnotations: boolean;
  deleteSelection(): void;
  nudge(dx: number, dy: number): void;
  /** Entrée : valide le recadrage en attente, sinon ouvre le texte sélectionné. */
  confirmCrop: (() => void) | null;
  editSelectedText: (() => void) | null;
  escape(): void;
  chooseToolFromKey(id: ToolId): void;
}

/**
 * Clavier : outils (lettres du design), annuler/rétablir, suppression, Échap, et gestes
 * standard (E6) : flèches 1 px / Maj 10 px, Ctrl+C/V/D/A, Entrée (texte, recadrage), Espace.
 */
export function handleEditorKey(e: KeyboardEvent, s: EditorShortcuts): void {
  if(s.closePromptOpen())return;
  if(s.projectMenu&&e.key==='Escape'){e.preventDefault();s.closeProjectMenu();return;}
  if(s.recognition){if(e.key==='Escape'){e.preventDefault();s.closeRecognition();}return;}
  if(s.backgroundOpen&&e.key==='Escape'){e.preventDefault();s.closeBackground();return;}
  if(s.loadError)return;
  if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();s.save(e.altKey);return;}
  if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();s.open();return;}
  const tag=(e.target as HTMLElement)?.tagName;
  if (['INPUT','TEXTAREA','SELECT'].includes(tag)||(e.target as HTMLElement)?.isContentEditable) return;
  if (s.textEditing) return;
  const k = e.key.toLowerCase();
  if (e.key === ' ' && !e.repeat && !['BUTTON','A'].includes(tag)) { e.preventDefault(); s.holdSpace(); return; }
  if (e.ctrlKey && k === 'z' && !e.shiftKey) { e.preventDefault(); s.undo(); return; }
  if (e.ctrlKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); s.redo(); return; }
  if (e.ctrlKey && (k === '+' || k === '=')) { e.preventDefault(); s.zoom(1); return; }
  if (e.ctrlKey && k === '-') { e.preventDefault(); s.zoom(-1); return; }
  if (e.ctrlKey && k === '0') { e.preventDefault(); s.resetView(); return; }
  if (e.ctrlKey && k === 'a' && s.selectAll) { e.preventDefault(); s.selectAll(); return; }
  // Sans annotation sélectionnée, Ctrl+C copie l'image finale, comme le bouton Copier.
  if (e.ctrlKey && k === 'c') { e.preventDefault(); s.copy(); return; }
  if (e.ctrlKey && k === 'v') { if (s.canPaste()) { e.preventDefault(); s.paste(); } return; }
  if (e.ctrlKey && k === 'd') { e.preventDefault(); s.duplicate(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && s.hasSelectedAnnotations) {
    e.preventDefault(); s.deleteSelection(); return;
  }
  if (e.key.startsWith('Arrow') && !e.ctrlKey && !e.altKey && s.hasSelectedAnnotations) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    s.nudge(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
    return;
  }
  if (e.key === 'Enter') {
    if (s.confirmCrop) { e.preventDefault(); s.confirmCrop(); return; }
    if (s.editSelectedText) { e.preventDefault(); s.editSelectedText(); return; }
  }
  if (e.key === 'Escape') { s.escape(); return; }
  if (!e.ctrlKey && !e.altKey && !e.metaKey) {
    const t = toolByKey(e.key);
    if (t && AVAILABLE.has(t.id)) s.chooseToolFromKey(t.id);
  }
}

/** Raccourcis globaux de la fenêtre : un seul abonnement, qui lit l'état du dernier rendu. */
export function useEditorShortcuts(shortcuts: EditorShortcuts): void {
  const latest = useLatest(shortcuts);
  useEffect(() => {
    const down = (e: KeyboardEvent) => handleEditorKey(e, latest.current);
    const up = (e: KeyboardEvent) => { if (e.key === ' ') latest.current.releaseSpace(); };
    const blur = () => latest.current.releaseSpace();
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, [latest]);
}
