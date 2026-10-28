import { invoke } from '@tauri-apps/api/core';

export interface MonitorInfo { index: number; name: string; x: number; y: number; w: number; h: number; scale: number; }
export interface Rect { x: number; y: number; w: number; h: number; }
export interface CaptureResult { path: string; rect: Rect; }

export const api = {
  monitors: () => invoke<MonitorInfo[]>('list_monitors'),
  startCapture: () => invoke<void>('start_capture'),
  overlayInfo: (index: number) => invoke<MonitorInfo>('overlay_info', { index }),
  overlayReady: (index: number, dpr: number, innerW: number, innerH: number) =>
    invoke<void>('overlay_ready', { index, dpr, innerW, innerH }),
  finish: (index: number, rect: Rect, pointer: unknown) =>
    invoke<CaptureResult>('finish_capture', { index, rect, pointer }),
  log: (line: string) => invoke<void>('log_event', { line }),
  cancel: () => invoke<void>('cancel_capture'),
};
