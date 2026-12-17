import type { HistoryApi } from './api';

type Job = { run: () => Promise<void>; signal: AbortSignal; remove: () => void };
type Queue = { active: boolean; jobs: Set<Job> };
const queues = new WeakMap<HistoryApi, Queue>();

/** Only one thumbnail read may enter the shared IPC queue at a time. Keep
 * waiting thumbnails here, so controls/pages never sit behind 512 reads.
 * Aborting removes waiting work immediately; admitted IPC cannot be retracted. */
export function scheduleThumbnail(api: HistoryApi, signal: AbortSignal, run: () => Promise<void>) {
  if (signal.aborted) return;
  let queue = queues.get(api);
  if (!queue) { queue = { active: false, jobs: new Set() }; queues.set(api, queue); }
  const state = queue;
  const job: Job = { run, signal, remove: () => { state.jobs.delete(job); } };
  signal.addEventListener('abort', job.remove, { once: true });
  state.jobs.add(job);
  function drain() {
    if (state.active) return;
    const next = state.jobs.values().next().value;
    if (!next) return;
    state.jobs.delete(next);
    next.signal.removeEventListener('abort', next.remove);
    if (next.signal.aborted) { drain(); return; }
    state.active = true;
    // The caller owns delivery/error state. Always release the slot on failure.
    void next.run().finally(() => { state.active = false; drain(); });
  }
  drain();
}
