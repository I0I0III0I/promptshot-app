import type { OpeningTrace } from './openingTrace';

/**
 * Commandes IPC propres à la fenêtre d'éditeur (axe 5 de l'audit) : déclarées ici par fusion
 * d'interface dans la table typée de ../ipc, pour que l'éditeur passe entièrement par `call`.
 * À regrouper dans la table de ../ipc.ts lors d'une prochaine passe sur ce fichier (hors périmètre ici).
 */

/** Capture affichée : réponse de quick_info. */
export interface CaptureInfo { id: number; w: number; h: number; bytes: number; at: number; presentationShadow?: boolean }
/** Projet .pshot ouvert par le natif (route projet). */
export type ProjectAssignment = { json: string; path: string };
/** Ce que reçoit une fenêtre d'éditeur préparée à l'avance. */
export type Assignment = number | ProjectAssignment | { id: number; opening_trace_id: string };
/** Signal « fenêtre prête » : jalons d'ouverture, et trace de diagnostic quand elle est active. */
export interface EditorReadyArgs { marks?: Record<string, number>; openingTrace?: ReturnType<OpeningTrace['snapshot']> }

declare module '../ipc' {
  interface Commands {
    editor_pending: [undefined, Assignment | null];
    editor_ready: [EditorReadyArgs, void];
    editor_report: [{ data: unknown }, void];
    quick_info: [{ id: number }, CaptureInfo | null];
    project_accept: [undefined, void];
    project_reject: [undefined, void];
    project_open: [undefined, boolean];
  }
}
