import { invoke } from '@tauri-apps/api/core';
import type { Rect } from './geometry';

export interface Monitor { index: number; name: string; primary: boolean; x: number; y: number; w: number; h: number; scale: number }

export const captureApi = {
  monitor: (index: number) => invoke<Monitor | null>('overlay_monitor', { index }),
  painted: (index: number, dpr: number, innerW: number, innerH: number) =>
    invoke<void>('overlay_painted', { index, dpr, innerW, innerH }),
  /** Rectangle en pixels physiques ABSOLUS (bureau virtuel). */
  finish: (index: number, rect: Rect) => invoke<void>('finish_area', { index, rect }),
  cancel: () => invoke<void>('cancel_capture'),
  finishWindow: (hwnd: number) => invoke<void>('finish_window', { hwnd }),
  timerFire: () => invoke<void>('timer_fire'),
  /** 11 × 11 couleurs 0xRRGGBB de l'image figée autour d'un pixel local ; -1 hors écran. */
  magnifier: (index: number, x: number, y: number) => invoke<number[]>('magnifier', { index, x, y }),
};
