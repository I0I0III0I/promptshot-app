/** Abonnement d'affectation de la capture : logique extraite d'EditorWindow. */
export function receiveAssignment<T = number>(
  subscribe: (receive: (id: T) => void) => Promise<() => void>,
  pending: () => Promise<T | null>,
  receive: (id: T) => void,
  onError: (error: unknown) => void,
): () => void {
  let disposed = false;
  let stop: (() => void) | undefined;
  const deliver = (id: T) => { if (!disposed) receive(id); };
  void (async () => {
    try {
      const registered = await subscribe(deliver);
      if (disposed) { registered(); return; }
      stop = registered;
      const id = await pending();
      if (id !== null) deliver(id);
    } catch (error) { onError(error); }
  })();
  return () => {
    if (disposed) return;
    disposed = true;
    stop?.();
    stop = undefined;
  };
}
