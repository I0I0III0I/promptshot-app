import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTheme } from '../ds/components';
import { migrateSettings } from './model';
import { getSettings } from './api';

/** Mount inside every non-capture PsRoot; capture HUD deliberately stays dark. */
export function SettingsThemeSync() {
  const { setPref } = useTheme();
  useEffect(() => {
    let live = true;
    const unlisten = listen<unknown>('settings-changed', event => {
      if (live) {
        try { setPref(migrateSettings(event.payload).theme); }
        catch (error) { console.error('[settings]', error); }
      }
    });
    // Subscribe before reading to avoid missing a settings change during mount.
    unlisten.then(() => getSettings()).then(s => { if (live) setPref(s.theme); }).catch(error => console.error('[settings]', error));
    return () => { live = false; unlisten.then(un => un()).catch(() => {}); };
  }, [setPref]);
  return null;
}
