import { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { Button, Input, Segmented, Toggle, SettingRow, TitleBar, PanelSection, Skeleton, useTheme, type IconName } from '../ds/components';
import { getSettings, setSettings } from '../settings/api';
import { SettingsValidationError, validateSettings, type Settings as SettingsModel } from '../settings/model';
import './Settings.css';

const tabs = ['Général', 'Raccourcis', 'Capture', 'Quick Access', 'Éditeur', 'À propos'] as const;
type Tab = typeof tabs[number];
const icons: Record<Tab, IconName> = { Général: 'settings', Raccourcis: 'keyboard', Capture: 'area', 'Quick Access': 'layers', Éditeur: 'annotate', 'À propos': 'info' };

/** Settings are a draft until explicitly saved. Must be under PsRoot. */
export function Settings({ initialSettings, initialTab = 'Général' }: { initialSettings?: SettingsModel; initialTab?: Tab }) {
  const [settings, update] = useState<SettingsModel | null>(initialSettings ?? null);
  const [saved, setSaved] = useState<SettingsModel | null>(initialSettings ?? null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [error, setError] = useState<string | SettingsValidationError>('');
  const [busy, setBusy] = useState(false);

  const { setPref, theme } = useTheme();
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);
  const closeGuard = useRef({ dirty, busy });
  closeGuard.current = { dirty, busy };
  useEffect(() => {
    const un = getCurrentWindow().onCloseRequested(event => {
      if (closeGuard.current.dirty || closeGuard.current.busy) {
        event.preventDefault();
        setError(closeGuard.current.busy ? 'Veuillez attendre la fin de l’opération.' : 'Enregistrez ou annulez vos modifications avant de fermer.');
      }
    });
    un.catch(e => setError(String(e)));
    return () => { un.then(f => f()).catch(() => {}); };
  }, []);
  useEffect(() => {
    if (initialSettings) return;
    let live = true;
    getSettings().then(s => { if (live) { update(s); setSaved(s); setPref(s.theme); } }).catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [initialSettings, setPref]);
  function change<K extends keyof SettingsModel>(key: K, value: SettingsModel[K]) {
    if (!settings || busy) return;
    update({ ...settings, [key]: value }); setError('');
  }
  async function apply() {
    if (!settings) return;
    try {
      const valid = validateSettings(settings);
      setBusy(true); setError('');
      const result = await setSettings(valid);
      update(result); setSaved(result); setPref(result.theme);
    } catch (e) { setError(e instanceof SettingsValidationError ? e : e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function reset() { if (saved) { update(saved); setError(''); } }
  async function chooseDirectory() {
    setBusy(true); setError('');
    try {
      const directory = await invoke<string | null>('choose_save_directory', { directory: settings?.saveDirectory ?? '' });
      if (directory !== null) update(s => s && ({ ...s, saveDirectory: directory }));
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  function close() {
    if (busy) { setError('Veuillez attendre la fin de l’opération.'); return; }
    if (dirty) { setError('Enregistrez ou annulez vos modifications avant de fermer.'); return; }
    getCurrentWindow().close().catch(e => setError(String(e)));
  }
  return <div className="settings-window">
    <TitleBar title="Réglages" icon="settings" onClose={close} />
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Sections des réglages">
        {tabs.map(t => <Button key={t} variant={tab === t ? 'secondary' : 'ghost'} icon={icons[t]} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{t}</Button>)}
      </nav>
      <main className="settings-content" aria-busy={busy} style={{ colorScheme: theme }}>
        <h1 className="t-h2">{tab}</h1>
        <p className="t-sm t-3">Tout reste sur cette machine.</p>
        {!settings && !error && <Skeleton width="100%" height={48} />}
        {settings && <fieldset disabled={busy} className="settings-fields">
          {tab === 'Général' && <>
            <PanelSection title="Apparence">
              <SettingRow label="Thème"><Segmented ariaLabel="Thème" value={settings.theme} options={[{ value: 'dark', label: 'Sombre', icon: 'moon' }, { value: 'light', label: 'Clair', icon: 'sun' }, { value: 'system', label: 'Système', icon: 'screen' }]} onChange={v => change('theme', v)} /></SettingRow>
              <SettingRow label="Lancer au démarrage de Windows" description="L’icône reste dans la zone de notification."><Toggle label="Lancer au démarrage" checked={settings.launchAtStartup} onChange={v => change('launchAtStartup', v)} /></SettingRow>
            </PanelSection>
            <PanelSection title="Enregistrement">
              <SettingRow label="Dossier" description={<span className="t-mono t-trunc" title={settings.saveDirectory}>{settings.saveDirectory || 'Images / PromptShot'}</span>}><Button variant="secondary" size="sm" icon="folder" onClick={() => void chooseDirectory()}>Changer…</Button></SettingRow>
              <SettingRow label="Format" description="Sauvegarde rapide uniquement. L’export de l’éditeur et les glissers restent en PNG."><Segmented ariaLabel="Format" value={settings.imageFormat} options={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }]} onChange={v => change('imageFormat', v)} /></SettingRow>
            </PanelSection>
          </>}
          {tab === 'Raccourcis' && <PanelSection title="Capture de zone">
            <Input label="Raccourci de capture de zone" mono error={error instanceof SettingsValidationError && error.field === 'areaShortcut' ? error.message : undefined} value={settings.areaShortcut} onChange={e => change('areaShortcut', e.target.value)} help="Ctrl+Shift+S par défaut. Ctrl/Alt/Shift + lettre, chiffre ou F1–F24. Windows vérifie les conflits à l’enregistrement ; Raycast et PowerToys doivent être actifs." />
          </PanelSection>}
          {tab === 'Capture' && <PanelSection title="Précision et minuteur">
            <SettingRow label="Afficher la loupe"><Toggle label="Afficher la loupe" checked={settings.showMagnifier} onChange={v => change('showMagnifier', v)} /></SettingRow>
            <SettingRow label="Afficher le viseur"><Toggle label="Afficher le viseur" checked={settings.showCrosshair} onChange={v => change('showCrosshair', v)} /></SettingRow>
            <Input label="Durée du minuteur" type="number" min={1} max={60} step={1} trailing="s" error={error instanceof SettingsValidationError && error.field === 'timerSeconds' ? error.message : undefined} value={Number.isNaN(settings.timerSeconds) ? '' : settings.timerSeconds} onChange={e => change('timerSeconds', e.target.valueAsNumber)} />
          </PanelSection>}
          {tab === 'Quick Access' && <PanelSection title="Après la capture">
            <Input label="Fermeture automatique" type="number" min={0} max={300} step={1} trailing="s" error={error instanceof SettingsValidationError && error.field === 'quickAccessSeconds' ? error.message : undefined} value={Number.isNaN(settings.quickAccessSeconds) ? '' : settings.quickAccessSeconds} onChange={e => change('quickAccessSeconds', e.target.valueAsNumber)} help="0 = jamais. Par défaut : 8 secondes." />
            <SettingRow label="Position" description="Sur l’écran où se trouve le curseur."><Segmented ariaLabel="Position" value={settings.quickAccessPosition} options={[{ value: 'bottom-left', label: 'Bas gauche' }, { value: 'bottom-right', label: 'Bas droite' }]} onChange={v => change('quickAccessPosition', v)} /></SettingRow>
            <SettingRow label="Taille"><Segmented ariaLabel="Taille" value={settings.quickAccessSize} options={[{ value: 'small', label: 'Petite' }, { value: 'medium', label: 'Moyenne' }, { value: 'large', label: 'Grande' }]} onChange={v => change('quickAccessSize', v)} /></SettingRow>
          </PanelSection>}
          {tab === 'Éditeur' && <PanelSection title="Outils d’annotation"><p className="t-body t-2">Les styles, couleurs favorites, ratios de recadrage et options des outils se règlent dans l’éditeur. Aucun réglage global supplémentaire n’est prévu en V1.</p></PanelSection>}
          {tab === 'À propos' && <PanelSection title="PromptShot"><p className="t-body">Version 0.1.0 · Windows 11 · 100 % local.</p><p className="t-sm t-3">Les projets .pshot conservent les annotations éditables. Les exports image sont aplatis.</p></PanelSection>}
        </fieldset>}
        {error && <p role="alert" className="t-sm" style={{ color: 'var(--danger)' }}>{error instanceof Error ? error.message : error}</p>}
        {settings && <footer className="settings-actions">
          <span role="status" className="t-sm t-3">{busy ? 'Enregistrement…' : dirty ? 'Modifications non enregistrées' : 'Réglages enregistrés'}</span>
          <Button variant="secondary" disabled={!dirty || busy} onClick={reset}>Annuler</Button>
          <Button variant="primary" disabled={!dirty || busy} onClick={apply}>Enregistrer</Button>
        </footer>}
        {!settings && error && <Button variant="secondary" onClick={() => getSettings().then(s => { update(s); setSaved(s); setPref(s.theme); setError(''); }).catch(e => setError(String(e)))}>Réessayer</Button>}
      </main>
    </div>
  </div>;
}
