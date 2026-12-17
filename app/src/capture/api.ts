import { invoke } from '@tauri-apps/api/core';
import type { Rect } from './geometry';

export interface Monitor { index: number; name: string; primary: boolean; x: number; y: number; w: number; h: number; scale: number }
export type ScrollAxis = 'vertical' | 'horizontal';
export interface SelectionMessage { sessionId: string; active: number; revision: number; snapshot: unknown; op?: string; data?: unknown }

export const captureApi = {
  selectionRelay: (sessionId: string, index: number, op: string, data?: unknown, target?: number) => invoke<SelectionMessage>('selection_relay', {sessionId, index, op, ...(data === undefined ? {} : {data}), ...(target === undefined ? {} : {target})}),
  scrollStart: (sessionId: string, index: number, rect: Rect, axis: ScrollAxis = 'vertical') => invoke<void>('scroll_start', { sessionId, index, rect, ...(axis === 'vertical' ? {} : { axis }) }),
  /** Read-only native status replay; legacy wire name, never an acquisition. */
  scrollStatus: (sessionId: string) => invoke<void>('scroll_step', { sessionId }),
  scrollBegin: (sessionId: string) => invoke<void>('scroll_begin', { sessionId }),
  scrollStop: (sessionId: string) => invoke<void>('scroll_stop', { sessionId }),
  scrollCancel: (sessionId: string) => invoke<void>('scroll_cancel', { sessionId }),
  monitor: (index: number) => invoke<Monitor | null>('overlay_monitor', { index }),
  painted: (index: number, dpr: number, innerW: number, innerH: number) =>
    invoke<void>('overlay_painted', { index, dpr, innerW, innerH }),
  /** Rectangle en pixels physiques ABSOLUS (bureau virtuel). */
  finish: (index: number, rect: Rect) => invoke<void>('finish_area', { index, rect }),
  ocrCapabilities: () => invoke<import('../editor/ocr').OcrCapabilities>('all_in_one_ocr_capabilities'),
  /** S3 « Copier du texte » : OCR natif de la zone figée, texte copié, capture terminée. */
  copyText: (sessionId: string, index: number, rect: Rect) => invoke<{ sessionId: string; lines: number }>('all_in_one_copy_text', { sessionId, index, rect }),
  ocr: (sessionId: string, index: number, rect: Rect, language: import('../editor/ocr').OcrLanguage) => invoke<import('../editor/ocr').OcrResult & {sessionId:string}>('all_in_one_ocr', {sessionId,index,rect,language}),
  /** `rect` (absolu, physique) : minuteur appliqué à une zone (C6) ; capturée en direct à la fin du compte. */
  /** `target: 'window'` (minuteur seul) : à la fin du compte, la fenêtre sous le curseur est capturée en direct. */
  choose: (mode: 'window' | 'screen' | 'timer', index: number, rect?: Rect, target?: 'window') => invoke<void>('all_in_one_choose', { mode, index, ...(rect ? { rect } : {}), ...(target ? { target } : {}) }),
  cancel: () => invoke<void>('cancel_capture'),
  cancelSelection: (sessionId?: string) => sessionId === undefined ? invoke<void>('cancel_capture') : invoke<void>('cancel_capture', { sessionId }),
  finishWindow: (hwnd: number, presentationShadow?: boolean, sessionId?: string) => invoke<void>('finish_window', { hwnd, ...(presentationShadow === undefined ? {} : { presentationShadow }), ...(sessionId === undefined ? {} : { sessionId }) }),
  /** Only a HWND from the native Window selection; native attests identity/bounds. */
  reserveWindowTransparent: (hwnd: number, sessionId?: string) => invoke<number>('reserve_window_transparent', { hwnd, ...(sessionId === undefined ? {} : { sessionId }) }),
  finishWindowTransparent: (requestId: number, sessionId?: string, presentationShadow?: boolean) => invoke<void>('finish_window_transparent', { requestId, ...(sessionId === undefined ? {} : { sessionId }), ...(presentationShadow === undefined ? {} : { presentationShadow }) }),
  cancelWindowTransparent: (requestId: number) => invoke<void>('cancel_window_transparent', { requestId }),
  dismissWindowTransparent: (requestId: number) => invoke<void>('cancel_window_transparent', { requestId, dismiss: true }),
  timerFire: (sessionId: string) => invoke<void>('timer_fire', { sessionId }),
  /** 11 × 11 couleurs 0xRRGGBB de l'image figée autour d'un pixel local ; -1 hors écran. */
  magnifier: (index: number, x: number, y: number) => invoke<number[]>('magnifier', { index, x, y }),
};
