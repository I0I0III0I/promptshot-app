import { describe, expect, it } from 'vitest';
import { routeOf } from './route';

describe('routeOf', () => {
  it('fenêtre sans rôle -> hub', () => expect(routeOf('')).toEqual({ kind: 'hub' }));
});
