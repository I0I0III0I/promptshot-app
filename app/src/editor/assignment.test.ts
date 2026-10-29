import { describe, it, expect, vi } from 'vitest';
import { receiveAssignment } from './assignment';
const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('affectation éditeur sans événement perdu', () => {
  it('ne lit pending qu’après abonnement effectif ; rattrape une affectation pendant le démarrage', async () => {
    const subscribed = deferred<() => void>();
    let assigned: number | null = null;
    const pending = vi.fn(async () => assigned);
    const receive = vi.fn();
    const cancel = receiveAssignment(() => subscribed.promise, pending, receive, vi.fn());
    await tick();
    expect(pending).not.toHaveBeenCalled();
    assigned = 42; // émission avant abonnement : l’événement est perdu, le snapshot doit le rattraper
    subscribed.resolve(vi.fn());
    await tick();
    expect(receive).toHaveBeenCalledWith(42);
    cancel();
  });
  it('nettoie même si démonté avant la fin de listen, sans lire ni notifier', async () => {
    const subscribed = deferred<() => void>();
    const stop = vi.fn(), pending = vi.fn(async () => 5), receive = vi.fn();
    const cancel = receiveAssignment(() => subscribed.promise, pending, receive, vi.fn());
    cancel(); subscribed.resolve(stop); await tick(); cancel();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(pending).not.toHaveBeenCalled();
    expect(receive).not.toHaveBeenCalled();
  });
  it('ignore les événements et le snapshot reçus après démontage', async () => {
    const snapshot = deferred<number | null>();
    let event!: (id: number) => void;
    const receive = vi.fn(), stop = vi.fn();
    const cancel = receiveAssignment(async (r) => { event = r; return stop; }, () => snapshot.promise, receive, vi.fn());
    await tick(); cancel(); event(8); snapshot.resolve(9); await tick();
    expect(receive).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it('remonte un échec d’abonnement sans lancer pending', async () => {
    const error = new Error('listen refusé');
    const pending = vi.fn(async () => null), fail = vi.fn();
    const cancel = receiveAssignment(() => Promise.reject(error), pending, vi.fn(), fail);
    // Ancienne implémentation : l’échec est récupéré lors du nettoyage.
    cancel(); await tick();
    expect(fail).toHaveBeenCalledWith(error);
    expect(pending).not.toHaveBeenCalled();
  });
});
