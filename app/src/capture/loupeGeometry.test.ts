import { describe, expect, it } from 'vitest';
import { hex, loupePos, LOUPE_GAP, LOUPE_H, LOUPE_W } from './loupeGeometry';

describe('loupe', () => {
  it('couleur hexadécimale', () => {
    expect(hex(0x34343b)).toBe('34343B');
    expect(hex(0x00000a)).toBe('00000A');
    expect(hex(-1)).toBeNull();
    expect(hex(undefined)).toBeNull();
  });
  it('position par défaut : +26 px (design : curseur 964,578 -> loupe 990,604)', () =>
    expect(loupePos(964, 578, 1440, 900)).toEqual([990, 604]));
  it('bascule à gauche près du bord droit', () =>
    expect(loupePos(1400, 100, 1440, 900)).toEqual([1400 - LOUPE_GAP - LOUPE_W, 126]));
  it('bascule au-dessus près du bord bas', () =>
    expect(loupePos(100, 880, 1440, 900)).toEqual([126, 880 - LOUPE_GAP - LOUPE_H]));
  it('jamais hors écran', () => {
    const [x, y] = loupePos(5, 5, 100, 100);
    expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
  });
  it('C11 : ne couvre jamais le HUD quand un autre coin est libre', () => {
    const hud = { left: 400, top: 780, right: 1040, bottom: 880 };
    const [x, y] = loupePos(700, 700, 1440, 900, hud);
    expect(x < hud.right && x + LOUPE_W > hud.left && y < hud.bottom && y + LOUPE_H > hud.top).toBe(false);
    expect(loupePos(964, 100, 1440, 900, hud)).toEqual([990, 126]);
  });
  it('C11 : sélection plein écran, curseur au coin bas droit : la loupe passe au-dessus du HUD', () => {
    // Banc du vérificateur : écran 1280 × 720, HUD en bas (168..1112 × 590..680), curseur en 1200,650.
    const hud = { left: 168, top: 590, right: 1112, bottom: 680 };
    const [x, y] = loupePos(1200, 650, 1280, 720, hud);
    expect(x < hud.right && x + LOUPE_W > hud.left && y < hud.bottom && y + LOUPE_H > hud.top).toBe(false);
    expect(y + LOUPE_H).toBeLessThanOrEqual(hud.top);
    expect(x + LOUPE_W).toBeLessThanOrEqual(1280);
  });
});
