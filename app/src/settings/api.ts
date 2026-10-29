import { invoke } from '@tauri-apps/api/core';
import { migrateSettings, validateSettings, type Settings } from './model';

export async function getSettings(): Promise<Settings> {
  return migrateSettings(await invoke<unknown>('get_settings'));
}
export async function setSettings(settings: Settings): Promise<Settings> {
  const value = validateSettings(settings);
  const acknowledged = validateSettings(await invoke<unknown>('set_settings', { settings: value }));
  const saved = await getSettings();
  if (JSON.stringify(saved) !== JSON.stringify(acknowledged)) throw new Error('La relecture des réglages diffère de la sauvegarde');
  return saved;
}
