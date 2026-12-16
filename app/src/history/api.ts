import { invoke } from '@tauri-apps/api/core';

/** Exact snake_case serde contract; no paths, project discovery or original pixels. */
export interface HistoryRecord {
  version: number; store_id: string; entry_id: string; captured_at: number; mode: string;
  width: number; height: number; thumbnail_width: number; thumbnail_height: number;
  original_bytes: number; thumbnail_bytes: number;
}
export interface HistoryPage { records: HistoryRecord[]; next: number | null }
export interface HistoryStatus {
  ready: boolean; initialization_error: string | null;
  last_capture: null | { state: 'pending' | 'stored' | 'failed'; quick_id: number; entry_id?: string; error?: string };
  purge: { scanned: number; erased: number; deferred: number; refused: number; error: string | null };
}
export interface HistoryStats { entries: number; asset_bytes: number }
export interface HistoryRead { record: HistoryRecord; thumbnail: number[] }
export type DeleteResult = 'absent' | 'erased' | 'purge_deferred';

/** Serialize even thumbnails behind page collection: native admission is only four.
 * Cancellation skips queued work/ignores replies; cannot retract an admitted IPC. */
export function createHistoryApi() {
  let tail: Promise<unknown> = Promise.resolve();
  function call<T>(command: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const result = tail.then(async () => {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const value = await invoke<T>(command, args);
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      return value;
    });
    tail = result.catch(() => {});
    return result;
  }
  return {
    list: (cursor: number | null, signal?: AbortSignal) => call<HistoryPage>('history_list_page', { cursor }, signal),
    read: (id: string, signal?: AbortSignal) => call<HistoryRead>('history_read', { id }, signal),
    stats: (signal?: AbortSignal) => call<HistoryStats>('history_stats', {}, signal),
    status: (signal?: AbortSignal) => call<HistoryStatus>('history_status', {}, signal),
    restore: (id: string, signal?: AbortSignal) => call<number>('history_restore', { id }, signal),
    delete: (id: string, signal?: AbortSignal) => call<DeleteResult>('history_delete', { id }, signal),
  };
}
export type HistoryApi = ReturnType<typeof createHistoryApi>;

export function historyError(code: unknown): string {
  const key = code instanceof Error ? code.message : String(code);
  const messages: Record<string, string> = {
    storage_full: 'Stockage historique plein. La dernière capture peut rester disponible uniquement dans Quick Access.',
    access_denied: 'Accès refusé au stockage privé.', invalid_data: 'Données historiques invalides ; aucune réparation automatique.',
    invalid_clock: 'Horloge invalide ; purge suspendue.', busy: 'Historique occupé. Réessayez.',
    stale_cursor: 'La liste a changé. Actualisez l’historique.', restore_unavailable: 'Restauration indisponible sur l’écran actuel.',
    unsupported_path: 'Stockage privé indisponible sur ce chemin.', invalid_acl: 'Protection du stockage privé invalide.',
    worker_spawn: 'Démarrage du service historique impossible.', worker_stopped: 'Service historique arrêté.',
    forbidden: 'Fenêtre non autorisée pour l’historique.', not_found: 'Cette capture n’est plus disponible.',
    io: 'Erreur de lecture ou d’écriture du stockage privé.', asset_too_large: 'Capture trop volumineuse pour l’historique.',
    purge_refused: 'Purge refusée ; entrées conservées.',
  };
  return messages[key] ?? 'Erreur historique inattendue. Actualisez pour réessayer.';
}

/** Native cursor is single-use and owns a committed-ID snapshot. Publish only
 * after the whole chain completes. One bounded restart, never partial merge. */
export async function collectHistory(api: HistoryApi, signal: AbortSignal): Promise<HistoryRecord[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const records = new Map<string, HistoryRecord>();
      const seen = new Set<number>();
      let cursor: number | null = null;
      do {
        const page = await api.list(cursor, signal);
        for (const record of page.records) records.set(record.entry_id, record);
        cursor = page.next;
        if (records.size > 512 || (cursor !== null && (seen.has(cursor) || seen.size >= 512))) throw new Error('invalid_data');
        if (cursor !== null) seen.add(cursor);
      } while (cursor !== null);
      return [...records.values()].sort((a, b) => b.captured_at - a.captured_at || a.entry_id.localeCompare(b.entry_id));
    } catch (e) {
      if (e !== 'stale_cursor' || attempt !== 0 || signal.aborted) throw e;
    }
  }
}
