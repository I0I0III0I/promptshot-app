import { listen } from '@tauri-apps/api/event';
import { getSettings } from './api';
import { migrateSettings, type Settings } from './model';

/** Subscribe before snapshot; a newer event always wins over an older in-flight read. */
export function observeSettings(onValue: (settings: Settings) => void, onError: (error: unknown) => void): () => void {
  let live = true, revision = 0;
  const subscription = listen<unknown>('settings-changed', event => {
    if (!live) return;
    try { const value = migrateSettings(event.payload); revision++; onValue(value); }
    catch (error) { onError(error); }
  });
  const read = async () => {
    if (!live) return;
    const at = revision;
    try { const value = await getSettings(); if (live && at === revision) onValue(value); }
    catch (error) { if (live) onError(error); }
  };
  subscription.then(read, error => { if (live) { onError(error); void read(); } });
  return () => { live = false; subscription.then(un => un()).catch(() => {}); };
}
