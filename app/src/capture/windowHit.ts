/** Mode fenêtre : fenêtre sous le curseur, coordonnées physiques ABSOLUES. */
export interface WinInfo { hwnd: number; title: string; x: number; y: number; w: number; h: number }

/** La liste est dans l'ordre d'empilement (la plus haute d'abord) : la première qui contient le point gagne. */
export function windowAt(list: WinInfo[], x: number, y: number): WinInfo | null {
  return list.find((w) => x >= w.x && y >= w.y && x < w.x + w.w && y < w.y + w.h) ?? null;
}
