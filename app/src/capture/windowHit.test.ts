import { describe, expect, it } from 'vitest';
import { windowAt, type WinInfo } from './windowHit';

const list: WinInfo[] = [
  { hwnd: 1, title: 'Haut', x: 100, y: 100, w: 200, h: 100 },
  { hwnd: 2, title: 'Dessous', x: 0, y: 0, w: 1000, h: 800 },
  { hwnd: 3, title: 'Écran gauche', x: -1920, y: 960, w: 800, h: 600 },
];

describe('windowAt', () => {
  it('la fenêtre la plus haute gagne', () => expect(windowAt(list, 150, 150)?.hwnd).toBe(1));
  it('bord droit exclu, bord gauche inclus', () => {
    expect(windowAt(list, 299, 150)?.hwnd).toBe(1);
    expect(windowAt(list, 300, 150)?.hwnd).toBe(2);
  });
  it('coordonnées négatives', () => expect(windowAt(list, -1500, 1000)?.hwnd).toBe(3));
  it('rien sous le curseur', () => expect(windowAt(list, 5000, 5000)).toBeNull());
});
