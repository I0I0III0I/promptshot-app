import { useEffect, useRef, useState } from 'react';
import { collectHistory, type HistoryApi, type HistoryRecord, type HistoryStats, type HistoryStatus } from './api';

/** No history event/revision exists in the adapter. One serial cursor collector,
 * explicit refresh + focus + 60 s polling; coalesce invalidations, drop old replies.
 * Counts/filters are derived from the same completed record collection. Stats and
 * status are later observations, never claimed to be an atomic list revision. */
export function useHistory(api: HistoryApi, paused: { current: boolean }) {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<HistoryStatus | null>(null);
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    const cancel = new AbortController();
    let running = false, pending = false, generation = 0;
    async function drain() {
      running = true;
      while (pending && !cancel.signal.aborted) {
        pending = false; const current = generation;
        try {
          const snapshot = await collectHistory(api, cancel.signal);
          if (current !== generation) continue;
          const observedStats = await api.stats(cancel.signal);
          const observedStatus = await api.status(cancel.signal);
          if (cancel.signal.aborted || current !== generation) continue;
          setRecords(snapshot); setStats(observedStats); setStatus(observedStatus); setError('');
        } catch (e) {
          if (!cancel.signal.aborted && current === generation) { console.debug('[PromptShot] historique', e); setError(e instanceof Error ? e.message : typeof e === 'string' ? e : 'unexpected'); }
        } finally {
          if (!cancel.signal.aborted && current === generation) setLoading(false);
        }
      }
      running = false;
    }
    function request() {
      if (cancel.signal.aborted || paused.current) return;
      generation++; pending = true; setLoading(true); setError('');
      if (!running) void drain();
    }
    refresh.current = request;
    request();
    window.addEventListener('focus', request);
    const timer = window.setInterval(request, 60_000);
    return () => {
      cancel.abort(); generation++; pending = false; refresh.current = () => {};
      window.removeEventListener('focus', request); window.clearInterval(timer);
    };
  }, [api, paused]);
  return { records, loading, error, status, stats, refresh: () => refresh.current() };
}
