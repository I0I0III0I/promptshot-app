import { describe, expect, it } from 'vitest';
import { routeOf } from './route';

describe('routeOf', () => {
  it('fenêtre sans rôle -> hub', () => expect(routeOf('')).toEqual({ kind: 'hub' }));
  it('overlay avec index', () => expect(routeOf('?w=overlay&i=1')).toEqual({ kind: 'overlay', index: 1 }));
  it('pile d’accès rapide', () => expect(routeOf('?w=quick')).toEqual({ kind: 'quick' }));
  it('réglages', () => expect(routeOf('?w=settings')).toEqual({ kind: 'settings' }));
  it('éditeur', () => {
    expect(routeOf('?w=editor')).toEqual({ kind: 'editor' });
  });
  it('overlay sans index valide -> hub', () => {
    expect(routeOf('?w=overlay&i=x')).toEqual({ kind: 'hub' });
    expect(routeOf('?w=overlay')).toEqual({ kind: 'hub' });
  });
});
