import { invoke } from '@tauri-apps/api/core';

/**
 * Client IPC typé (axe 7 de l'audit) : une seule table commande → arguments / retour pour les commandes
 * migrées, un seul point d'appel, une politique d'erreur explicite.
 *
 * Les clés de la table ne sont volontairement pas entre guillemets et le module ne contient aucun nom
 * de commande à l'exécution : le contrat ipcCapabilities lit les littéraux aux sites d'appel (`call('…')`)
 * pour vérifier les permissions de chaque fenêtre.
 */

/** Carte de l'accès rapide, telle que la renvoie quick_list. */
export interface QuickItem { id: number; w: number; h: number; bytes: number; at: number; mode: string; saved: string | null; copied: boolean; presentationShadow?: boolean }
/** Résultat d'une sortie de l'éditeur (copier, enregistrer, glisser). */
export interface ExportResult { status: string; path?: string }
export type ExportAction = 'copy' | 'save' | 'drag';
export type PinnedAction = 'copy' | 'save' | 'annotate' | 'topmost';

/** [arguments, retour] ; `undefined` = commande sans argument. */
export interface Commands {
  // Accès rapide
  quick_list: [undefined, QuickItem[]];
  quick_copy: [{ id: number }, void];
  quick_save: [{ id: number }, string];
  quick_close: [{ id: number }, void];
  quick_drag: [{ id: number }, void];
  quick_annotate: [{ id: number }, void];
  quick_pin: [{ id: number }, void];
  quick_layout: [{ w: number; h: number; rects: unknown }, void];
  // Réglages
  shortcut_conflicts: [undefined, string[]];
  choose_save_directory: [{ directory: string }, string | null];
  set_favorite_color: [{ color: string; present: boolean }, string[]];
  check_shortcut: [{ value: string }, 'free' | 'ours' | 'taken'];
  suspend_shortcuts: [{ suspend: boolean }, void];
  open_history: [undefined, void];
  open_folder: [{ kind: 'captures' | 'config' }, void];
  open_welcome: [undefined, void];
  // Flottante : pinned_read renvoie les octets PNG bruts (tauri::ipc::Response), jamais un data-URL.
  pinned_read: [undefined, ArrayBuffer];
  pinned_resize: [{ percent: number }, void];
  pinned_close: [undefined, void];
  pinned_action: [{ action: PinnedAction; on?: boolean }, string | null];
  pinned_move: [{ direction: string; accelerated: boolean }, void];
  // Éditeur : palette, projet
  pick_screen_color: [{ request: string }, string | null];
  cancel_screen_color: [{ request: string }, void];
  project_original: [undefined, string];
  project_save: [{ json: string; saveAs: boolean }, string | null];
}
export type Command = keyof Commands;
export type ArgsOf<C extends Command> = Commands[C][0];
export type ResultOf<C extends Command> = Commands[C][1];

/** Appel typé : les arguments sont exigés exactement quand la commande en attend. */
export function call<C extends Command>(command: C, ...args: ArgsOf<C> extends undefined ? [] : [ArgsOf<C>]): Promise<ResultOf<C>> {
  // Sans argument, invoke(cmd) tel quel : le corps reste {} côté Tauri. Appel synchrone, résultat
  // toujours promis (un `.catch` en aval ne casse jamais).
  return Promise.resolve(args.length ? invoke<ResultOf<C>>(command, args[0] as Record<string, unknown>) : invoke<ResultOf<C>>(command));
}

/** Commandes à corps binaire (tauri::ipc::Request, InvokeBody::Raw) : métadonnées en en-têtes. */
export interface BinaryCommands {
  editor_export: [ExportHeaders, ExportResult];
}
export interface ExportHeaders { action: ExportAction; w: number; h: number }
/** Nom des en-têtes lus par export.rs (`x-export-*`). */
export const EXPORT_HEADER = { action: 'x-export-action', w: 'x-export-w', h: 'x-export-h' } as const;

/** Sortie de l'éditeur : les pixels RGBA voyagent en octets bruts, sans base64 ni JSON. */
export function exportPixels(meta: ExportHeaders, rgba: Uint8Array | Uint8ClampedArray): Promise<ExportResult> {
  // Vue sur le même tampon : aucune copie côté JS avant l'envoi.
  const body = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  return Promise.resolve(invoke<ExportResult>('editor_export', body, { headers: {
    [EXPORT_HEADER.action]: meta.action, [EXPORT_HEADER.w]: String(meta.w), [EXPORT_HEADER.h]: String(meta.h),
  } }));
}

/**
 * Politique d'erreur : aucune erreur n'est avalée en silence. Toujours journalisée (console.error, avec
 * le contexte), puis remontée à l'interface quand l'appelant en fournit une (`toUi`). Une ignorance voulue
 * passe quand même par ici, pour rester visible dans le journal.
 */
export function reportError(context: string, error: unknown, toUi?: (error: unknown) => void): void {
  console.error(`[PromptShot] ${context}`, error);
  toUi?.(error);
}
/** Raccourci pour `promise.catch(...)` : `void p.catch(reported('contexte'))`. */
export function reported(context: string, toUi?: (error: unknown) => void): (error: unknown) => void {
  return error => reportError(context, error, toUi);
}
