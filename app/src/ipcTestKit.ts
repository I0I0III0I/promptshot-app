import { EXPORT_HEADER, type ExportAction } from './ipc';

/** Tests : relit un appel binaire editor_export (corps = pixels bruts, métadonnées en en-têtes). */
export function exportCall(call: readonly unknown[]): { action: ExportAction; w: number; h: number; rgba: Uint8Array } {
  const [command, body, options] = call as [string, unknown, { headers?: Record<string, string> } | undefined];
  // ArrayBuffer.isView plutôt qu'instanceof : les pixels de node-canvas peuvent venir d'un autre royaume JS.
  if (command !== 'editor_export' || !ArrayBuffer.isView(body) || !options?.headers) throw new Error('appel editor_export binaire attendu');
  const headers = options.headers;
  return { action: headers[EXPORT_HEADER.action] as ExportAction, w: Number(headers[EXPORT_HEADER.w]), h: Number(headers[EXPORT_HEADER.h]),
    rgba: new Uint8Array(body.buffer, body.byteOffset, body.byteLength) };
}
