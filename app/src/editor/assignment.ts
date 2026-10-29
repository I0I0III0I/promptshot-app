/** Abonnement d'affectation de la capture : logique extraite d'EditorWindow. */
export function receiveAssignment(
  subscribe: (receive: (id: number) => void) => Promise<() => void>,
  pending: () => Promise<number | null>,
  receive: (id: number) => void,
  onError: (error: unknown) => void,
): () => void {
  let disposed = false;
  let stop: (() => void) | undefined;
  const deliver = (id: number) => { if (!disposed) receive(id); };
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
