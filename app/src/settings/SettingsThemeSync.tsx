import { useEffect } from 'react';
import { useTheme } from '../ds/components';
import { observeSettings } from './observe';

/** Mount inside every non-capture PsRoot; capture HUD deliberately stays dark. */
export function SettingsThemeSync() {
  const { setPref } = useTheme();
  useEffect(() => observeSettings(s => setPref(s.theme), error => console.error('[settings]', error)), [setPref]);
  return null;
}
