import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { call, reported } from '../ipc';
import { getVersion } from '@tauri-apps/api/app';
import { Button, GooeyScroll, Icon, IconButton, Input, NumberField, Segmented, Swatch, Toggle, SettingRow, TitleBar, PanelSection, Skeleton, useTheme, type IconName } from '../ds/components';
import { getSettings, setSettings } from '../settings/api';
import { BACKGROUND_PADDING_MAX, DEFAULT_BACKGROUNDS, EDITOR_TOOLS, SettingsValidationError, validateSettings, type DefaultBackground, type EditorDefaultTool, type OcrLanguageSetting, type Settings as SettingsModel, type ShortcutKey } from '../settings/model';
import { BACKGROUND_PRESET_LABELS, backgroundSwatch } from '../editor/model/backgroundPresetLabels';
import { ShortcutRecorder } from '../settings/ShortcutRecorder';
import { settingsError } from '../settings/errors';
import { animateOut } from '../capture/motion';
import './Settings.css';

export type SettingsTab = 'general' | 'shortcuts' | 'capture' | 'quick' | 'editor' | 'background' | 'recognition' | 'history' | 'about';
const TABS: { id: SettingsTab; label: string; icon: IconName; hint: string }[] = [
  { id: 'general', label: 'Général', icon: 'settings', hint: 'Apparence, démarrage et enregistrement.' },
  { id: 'shortcuts', label: 'Raccourcis', icon: 'keyboard', hint: 'Des raccourcis valables partout dans Windows.' },
  { id: 'capture', label: 'Capture', icon: 'area', hint: 'Précision de la sélection et minuteur.' },
  { id: 'quick', label: 'Accès rapide', icon: 'layers', hint: 'La pile de vignettes qui apparaît après chaque capture.' },
  { id: 'editor', label: 'Éditeur', icon: 'annotate', hint: 'Comment l’éditeur s’ouvre, et vos couleurs.' },
  { id: 'background', label: 'Arrière-plan', icon: 'background', hint: 'Le fond posé sur chaque nouvelle capture ouverte dans l’éditeur.' },
  { id: 'recognition', label: 'Reconnaissance de texte', icon: 'ocr', hint: 'Lecture du texte des captures, entièrement sur ce PC.' },
  { id: 'history', label: 'Historique', icon: 'history', hint: 'Les captures récentes, gardées sur ce PC.' },
  { id: 'about', label: 'À propos', icon: 'info', hint: '' },
];
const TOOL_LABELS: Record<EditorDefaultTool, [string, IconName]> = {
  arrow: ['Flèche', 'arrow'], line: ['Ligne', 'line'], rect: ['Rectangle', 'rect'], rectFill: ['Rectangle plein', 'rectfill'],
  ellipse: ['Ellipse', 'ellipse'], text: ['Texte', 'text'], counter: ['Compteur', 'counter'], pencil: ['Crayon', 'pencil'],
  highlighter: ['Surligneur', 'highlighter'], blur: ['Flou', 'blur'], pixelate: ['Pixeliser', 'pixelate'], spotlight: ['Projecteur', 'spotlight'],
};
const OCR_LANGUAGE_OPTIONS: { value: OcrLanguageSetting; label: string }[] = [
  { value: 'auto', label: 'Automatique' }, { value: 'fr-FR', label: 'Français' }, { value: 'en-US', label: 'Anglais' },
];
const OCR_LANGUAGE_HELP: Record<OcrLanguageSetting, string> = {
  auto: 'Français s’il est installé sur ce PC, sinon anglais.',
  'fr-FR': 'Le texte est toujours lu en français.',
  'en-US': 'Le texte est toujours lu en anglais.',
};
const backgroundLabel = (id: DefaultBackground) => id === 'none' ? 'Aucun' : BACKGROUND_PRESET_LABELS[id];
const SHORTCUT_ROWS: { key: ShortcutKey; label: string; description?: string; icon: IconName }[] = [
  { key: 'areaShortcut', label: 'Capture tout-en-un', description: 'Tous les modes depuis un seul raccourci.', icon: 'apps' },
  { key: 'shortcutArea', label: 'Zone', icon: 'area' },
  { key: 'shortcutWindow', label: 'Fenêtre', icon: 'window' },
  { key: 'shortcutScreen', label: 'Plein écran', icon: 'screen' },
  { key: 'shortcutTimer', label: 'Plein écran avec minuteur', icon: 'timer' },
  { key: 'shortcutScroll', label: 'Défilante', icon: 'scroll' },
  { key: 'shortcutText', label: 'Copier du texte', description: 'Tracez une zone : son texte part dans le presse-papiers.', icon: 'ocr' },
  { key: 'shortcutHistory', label: 'Ouvrir l’historique', icon: 'history' },
];

interface Row { label: string; keywords?: string; render: () => ReactNode }
interface Section { title: string; rows: Row[] }

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Réglages appliqués immédiatement (pas de brouillon) : chaque changement est validé puis enregistré. */
export function Settings({ initialSettings, initialTab }: { initialSettings?: SettingsModel; initialTab?: SettingsTab }) {
  const search = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
  const [settings, setLocal] = useState<SettingsModel | null>(initialSettings ?? null);
  const saved = useRef<SettingsModel | null>(initialSettings ?? null);
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? (TABS.some(t => t.id === search.get('tab')) ? search.get('tab') as SettingsTab : 'general'));
  const [query, setQuery] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof SettingsModel, string>>>({});
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [version, setVersion] = useState('');
  // Valeur concrète requise (champ couleur natif, favoris stockés en hex) : c'est le rouge du spectre DS (--ps-red).
  const [newColor, setNewColor] = useState('#FF4B3E');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const savedTimer = useRef<number>();
  const { setPref, theme } = useTheme();
  const mica = search.get('mica') === '1';

  useEffect(() => {
    let live = true;
    if (!initialSettings) {
      getSettings().then(s => { if (live) { setLocal(s); saved.current = s; setPref(s.theme); } })
        .catch(e => { if (live) setLoadError(settingsError(e)); });
    }
    // Échecs non bloquants (avertissement de conflits, numéro de version) : journalisés, sans message à l'écran.
    call('shortcut_conflicts').then(list => { if (live && Array.isArray(list)) setConflicts(list); }).catch(reported('conflits de raccourcis'));
    getVersion().then(v => { if (live && typeof v === 'string') setVersion(v); }).catch(reported('version de l’application'));
    return () => { live = false; window.clearTimeout(savedTimer.current); };
  }, [initialSettings, setPref]);

  function persist(next: SettingsModel, field: keyof SettingsModel) {
    pending.current++; setStatus('saving'); window.clearTimeout(savedTimer.current);
    queue.current = queue.current.then(async () => {
      try {
        const result = await setSettings(next);
        saved.current = result;
        if (pending.current === 1) { setLocal(result); setPref(result.theme); }
        if (SHORTCUT_ROWS.some(r => r.key === field)) setConflicts([]);
        setStatus('saved');
        savedTimer.current = window.setTimeout(() => setStatus('idle'), 1800);
      } catch (e) {
        // Rien n'a changé sur le disque : l'écran revient à l'état enregistré et explique pourquoi.
        const message = e instanceof SettingsValidationError ? e.message : settingsError(e);
        setFieldErrors(f => ({ ...f, [field]: message }));
        if (saved.current) { setLocal(saved.current); setPref(saved.current.theme); }
        setStatus('idle');
      } finally { pending.current--; }
    });
  }
  function change<K extends keyof SettingsModel>(key: K, value: SettingsModel[K]) {
    if (!settings) return;
    const next = { ...settings, [key]: value };
    try { validateSettings(next); }
    catch (e) { setFieldErrors(f => ({ ...f, [key]: e instanceof SettingsValidationError ? e.message : settingsError(e) })); return; }
    setFieldErrors(f => { const { [key]: _, ...rest } = f; return rest; }); setError('');
    setLocal(next);
    if (key === 'theme') setPref(value as SettingsModel['theme']);
    persist(next, key);
  }
  async function chooseDirectory() {
    setError('');
    try {
      const directory = await call('choose_save_directory', { directory: settings?.saveDirectory ?? '' });
      if (directory) change('saveDirectory', directory);
    } catch (e) { setError(settingsError(e)); }
  }
  async function favorite(color: string, present: boolean) {
    setError('');
    try {
      const list = await call('set_favorite_color', { color, present });
      setLocal(s => s && ({ ...s, favoriteColors: list }));
      if (saved.current) saved.current = { ...saved.current, favoriteColors: list };
    } catch (e) { setError(settingsError(e)); }
  }
  async function command(request: SettingsCommand) {
    setError('');
    try { await (request.name === 'open_folder' ? call(request.name, request.args) : call(request.name)); } catch (e) { setError(settingsError(e)); }
  }
  // X3 : sortie animée (jetons DS), immédiate en mouvement réduit.
  function close() {
    const el = document.querySelector('.settings-window');
    void animateOut(el, 'ps-anim-pop-out', 140).then(() => getCurrentWindow().close())
      .catch(e => { el?.classList.remove('ps-anim-pop-out'); setError(settingsError(e)); });
  }
  function minimize() { getCurrentWindow().minimize().catch(e => setError(settingsError(e))); }

  // L'erreur s'ajoute sous la description (le chemin du dossier, l'aide) sans la remplacer.
  const fieldNote = (key: keyof SettingsModel, description?: ReactNode) => fieldErrors[key]
    ? <span className="settings-note">{description}<span className="settings-field-error" role="alert"><Icon name="warn" size={14} />{fieldErrors[key]}</span></span>
    : description;

  const sections = useMemo<Record<SettingsTab, Section[]>>(() => {
    if (!settings) return { general: [], shortcuts: [], capture: [], quick: [], editor: [], background: [], recognition: [], history: [], about: [] };
    const owner = (key: ShortcutKey) => (value: string) => {
      const other = SHORTCUT_ROWS.find(r => r.key !== key && settings[r.key] === value);
      return other ? other.label : null;
    };
    return {
      general: [
        { title: 'Apparence', rows: [
          { label: 'Thème', keywords: 'sombre clair système couleur', render: () => <SettingRow label="Thème" description={fieldNote('theme')}><Segmented ariaLabel="Thème" value={settings.theme} options={[{ value: 'dark', label: 'Sombre', icon: 'moon' }, { value: 'light', label: 'Clair', icon: 'sun' }, { value: 'system', label: 'Système', icon: 'screen' }]} onChange={v => change('theme', v)} /></SettingRow> },
          { label: 'Lancer au démarrage de Windows', keywords: 'ouverture session automatique', render: () => <SettingRow label="Lancer au démarrage de Windows" description={fieldNote('launchAtStartup', 'L’icône reste dans la zone de notification.')}><Toggle label="Lancer au démarrage de Windows" checked={settings.launchAtStartup} onChange={v => change('launchAtStartup', v)} /></SettingRow> },
        ] },
        { title: 'Enregistrement', rows: [
          { label: 'Dossier', keywords: 'emplacement sauvegarde chemin', render: () => <SettingRow label="Dossier" description={fieldNote('saveDirectory', <span className="t-mono t-trunc" data-tip={settings.saveDirectory || undefined}>{settings.saveDirectory || 'Images\\PromptShot'}</span>)}><Button variant="secondary" size="sm" icon="folder" onClick={() => void chooseDirectory()}>Changer…</Button></SettingRow> },
          { label: 'Format', keywords: 'png jpg jpeg image', render: () => <SettingRow label="Format" description={fieldNote('imageFormat', 'Pour « Enregistrer » depuis l’accès rapide. L’éditeur et le glisser produisent du PNG.')}><Segmented ariaLabel="Format" value={settings.imageFormat} options={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }]} onChange={v => change('imageFormat', v)} /></SettingRow> },
        ] },
      ],
      shortcuts: [
        { title: 'Capture', rows: SHORTCUT_ROWS.filter(r => r.key !== 'shortcutHistory').map(r => ({
          label: r.label, keywords: 'raccourci clavier touche ' + (r.description ?? ''),
          render: () => <SettingRow label={r.label} description={fieldNote(r.key, conflicts.includes(settings[r.key]) ? <span className="settings-warn"><Icon name="warn" size={14} />Windows a refusé ce raccourci au démarrage : choisissez-en un autre.</span> : r.description)}>
            <ShortcutRecorder label={r.label} value={settings[r.key]} optional={r.key !== 'areaShortcut'} conflict={conflicts.includes(settings[r.key])}
              usedBy={owner(r.key)} check={checkShortcut} onRecording={suspend} onChange={v => change(r.key, v)} />
          </SettingRow>,
        })) },
        { title: 'Fenêtres', rows: SHORTCUT_ROWS.filter(r => r.key === 'shortcutHistory').map(r => ({
          label: r.label, keywords: 'raccourci clavier historique',
          render: () => <SettingRow label={r.label} description={fieldNote(r.key, conflicts.includes(settings[r.key]) ? <span className="settings-warn"><Icon name="warn" size={14} />Windows a refusé ce raccourci au démarrage.</span> : undefined)}>
            <ShortcutRecorder label={r.label} value={settings[r.key]} optional conflict={conflicts.includes(settings[r.key])}
              usedBy={owner(r.key)} check={checkShortcut} onRecording={suspend} onChange={v => change(r.key, v)} />
          </SettingRow>,
        })) },
      ],
      capture: [
        { title: 'Précision', rows: [
          { label: 'Afficher la loupe', keywords: 'zoom pixel', render: () => <SettingRow label="Afficher la loupe" description={fieldNote('showMagnifier', 'Agrandit les pixels autour du curseur pendant la sélection.')}><Toggle label="Afficher la loupe" checked={settings.showMagnifier} onChange={v => change('showMagnifier', v)} /></SettingRow> },
          { label: 'Afficher le viseur', keywords: 'croix réticule', render: () => <SettingRow label="Afficher le viseur" description={fieldNote('showCrosshair', 'Lignes guides qui suivent le curseur.')}><Toggle label="Afficher le viseur" checked={settings.showCrosshair} onChange={v => change('showCrosshair', v)} /></SettingRow> },
        ] },
        { title: 'Retour', rows: [
          { label: 'Son de capture', keywords: 'obturateur bruit audio déclic', render: () => <SettingRow label="Son de capture" description={fieldNote('captureSound', 'Un déclic discret quand la capture est prise.')}><Toggle label="Son de capture" checked={settings.captureSound} onChange={v => change('captureSound', v)} /></SettingRow> },
        ] },
        { title: 'Minuteur', rows: [
          { label: 'Durée du minuteur', keywords: 'délai compte à rebours secondes', render: () => <SettingRow label="Durée du minuteur" description={fieldNote('timerSeconds', 'Pour « Plein écran avec minuteur ».')}><NumberField className="settings-num" label="Durée du minuteur" hideLabel min={1} max={60} step={1} unit="s" value={settings.timerSeconds} onChange={v => change('timerSeconds', v)} /></SettingRow> },
        ] },
      ],
      quick: [
        { title: 'Après la capture', rows: [
          { label: 'Fermeture automatique', keywords: 'délai disparaître secondes', render: () => <SettingRow label="Fermeture automatique" description={fieldNote('quickAccessSeconds', '0 = la vignette reste jusqu’à ce que vous la fermiez.')}><NumberField className="settings-num" label="Fermeture automatique" hideLabel min={0} max={300} step={1} unit="s" value={settings.quickAccessSeconds} onChange={v => change('quickAccessSeconds', v)} /></SettingRow> },
          { label: 'Position', keywords: 'coin gauche droite', render: () => <SettingRow label="Position" description={fieldNote('quickAccessPosition', 'Sur l’écran où se trouve le curseur.')}><Segmented ariaLabel="Position" value={settings.quickAccessPosition} options={[{ value: 'bottom-left', label: 'Bas gauche' }, { value: 'bottom-right', label: 'Bas droite' }]} onChange={v => change('quickAccessPosition', v)} /></SettingRow> },
          { label: 'Taille', keywords: 'vignette petite moyenne grande', render: () => <SettingRow label="Taille" description={fieldNote('quickAccessSize')}><Segmented ariaLabel="Taille" value={settings.quickAccessSize} options={[{ value: 'small', label: 'Petite' }, { value: 'medium', label: 'Moyenne' }, { value: 'large', label: 'Grande' }]} onChange={v => change('quickAccessSize', v)} /></SettingRow> },
        ] },
      ],
      editor: [
        { title: 'À l’ouverture', rows: [
          { label: 'Outil sélectionné', keywords: 'outil par défaut flèche rectangle texte', render: () => <SettingRow label="Outil sélectionné" description={fieldNote('editorDefaultTool', `${TOOL_LABELS[settings.editorDefaultTool][0]} : prêt à dessiner dès l’ouverture.`)}>
            <Segmented className="settings-tools" ariaLabel="Outil sélectionné à l’ouverture" value={settings.editorDefaultTool}
              options={EDITOR_TOOLS.map(t => ({ value: t, icon: TOOL_LABELS[t][1], ariaLabel: TOOL_LABELS[t][0] }))} onChange={v => change('editorDefaultTool', v)} />
          </SettingRow> },
          { label: 'Épaisseur du trait', keywords: 'taille épaisseur ligne', render: () => <SettingRow label="Épaisseur du trait" description={fieldNote('editorThickness', 'Flèches, lignes, formes et crayon. Modifiable ensuite pour chaque annotation.')}><NumberField className="settings-num" label="Épaisseur du trait" hideLabel min={1} max={32} step={1} unit="px" value={settings.editorThickness} onChange={v => change('editorThickness', v)} /></SettingRow> },
        ] },
        { title: 'Couleurs favorites', rows: [
          { label: 'Couleurs favorites', keywords: 'palette couleur favori', render: () => <div className="settings-favorites">
            <p className="t-sm t-3">Elles apparaissent en tête de la palette de l’éditeur. Ajoutez-en aussi depuis l’éditeur avec l’étoile.</p>
            <div className="settings-swatches" role="list" aria-label="Couleurs favorites">
              {settings.favoriteColors.map(c => <span key={c} role="listitem" className="settings-swatch">
                <Swatch color={c} name={c} selected={false} size={24} onClick={() => setNewColor(c)} />
                <IconButton size="sm" icon="close" label={`Retirer ${c} des favoris`} onClick={() => void favorite(c, false)} />
              </span>)}
              {!settings.favoriteColors.length && <span className="t-sm t-3">Aucune couleur favorite pour l’instant.</span>}
            </div>
            <div className="settings-add-color">
              <label className="settings-color-well" style={{ background: newColor }} data-tip="Choisir une couleur">
                <input type="color" aria-label="Nouvelle couleur" value={newColor.toLowerCase()} onChange={e => setNewColor(e.target.value.toUpperCase())} />
              </label>
              <span className="t-mono t-2">{newColor}</span>
              <Button size="sm" variant="secondary" icon="star" disabled={settings.favoriteColors.includes(newColor) || settings.favoriteColors.length >= 64} onClick={() => void favorite(newColor, true)}>Ajouter aux favoris</Button>
            </div>
          </div> },
        ] },
      ],
      background: [
        { title: 'Nouvelle capture', rows: [
          { label: 'Fond par défaut', keywords: 'arrière-plan fond dégradé couleur aucun ' + DEFAULT_BACKGROUNDS.map(backgroundLabel).join(' '), render: () => <div className="settings-backgrounds">
            <div className="settings-backgrounds__head">
              <span className="t-body">Fond par défaut</span>
              <span className="t-sm t-3">{fieldNote('defaultBackground', <><strong className="settings-bg-name">{backgroundLabel(settings.defaultBackground)}</strong>{settings.defaultBackground === 'none' ? ' : la capture s’ouvre telle quelle.' : ' : posé à l’ouverture, modifiable ou retirable dans l’éditeur.'}</>)}</span>
            </div>
            <BackgroundChoice value={settings.defaultBackground} onChange={v => change('defaultBackground', v)} />
          </div> },
          { label: 'Marge du fond', keywords: 'arrière-plan marge espace bord pixels', render: () => <SettingRow label="Marge du fond" description={fieldNote('defaultBackgroundPadding', settings.defaultBackground === 'none' ? 'Utilisée quand un fond par défaut est choisi.' : 'Espace entre la capture et le bord du fond.')}><NumberField className="settings-num" label="Marge du fond" hideLabel min={0} max={BACKGROUND_PADDING_MAX} step={8} unit="px" value={settings.defaultBackgroundPadding} disabled={settings.defaultBackground === 'none'} onChange={v => change('defaultBackgroundPadding', v)} /></SettingRow> },
          { label: 'Projets rouverts', keywords: 'arrière-plan pshot projet', render: () => <p className="t-sm t-3 settings-aside">Un projet .pshot rouvert garde toujours son propre fond.</p> },
        ] },
      ],
      recognition: [
        { title: 'Langue', rows: [
          { label: 'Langue par défaut', keywords: 'reconnaissance texte ocr langue français anglais automatique lecture', render: () => <SettingRow label="Langue par défaut" description={fieldNote('ocrLanguage', OCR_LANGUAGE_HELP[settings.ocrLanguage])}><Segmented ariaLabel="Langue par défaut" value={settings.ocrLanguage} options={OCR_LANGUAGE_OPTIONS} onChange={v => change('ocrLanguage', v)} /></SettingRow> },
          { label: 'Où elle s’applique', keywords: 'reconnaissance texte ocr capture tout-en-un éditeur', render: () => <p className="t-sm t-3 settings-aside">Utilisée par « Copier le texte » dans l’éditeur et par le mode Texte de la capture tout-en-un. Vous pouvez changer de langue à tout moment dans le panneau.</p> },
        ] },
      ],
      history: [
        { title: 'Conservation', rows: [
          { label: 'Durée de conservation', keywords: 'historique trente jours supprimer purge', render: () => <SettingRow label="Durée de conservation" description="Les captures de plus de 30 jours sont effacées automatiquement. Les projets .pshot ne sont jamais supprimés."><span className="t-mono settings-value">30 jours</span></SettingRow> },
          { label: 'Ouvrir l’historique', keywords: 'historique captures récentes', render: () => <SettingRow label="Captures récentes" description="Retrouvez, copiez, annotez ou épinglez une capture."><Button variant="secondary" size="sm" icon="history" onClick={() => void command({ name: 'open_history' })}>Ouvrir l’historique</Button></SettingRow> },
        ] },
      ],
      about: [],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, conflicts, fieldErrors, newColor]);

  const folded = fold(query.trim());
  const matches = (row: Row) => fold(`${row.label} ${row.keywords ?? ''}`).includes(folded);
  const results = folded ? TABS.flatMap(t => sections[t.id].map(s => ({ tab: t, section: s, rows: s.rows.filter(matches) })).filter(r => r.rows.length)) : [];
  const current = TABS.find(t => t.id === tab)!;

  return <div className="settings-window" data-mica={mica || undefined}>
    <TitleBar title="Réglages" icon="settings" onMinimize={minimize} onClose={close}
      meta={<span className={`settings-status${status === 'idle' ? '' : ' is-on'}`} role="status" aria-live="polite">{status === 'saving' ? 'Enregistrement…' : status === 'saved' ? <><Icon name="check" size={14} />Enregistré</> : ''}</span>} />
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Sections des réglages">
        <div className="settings-search">
          <Input size="sm" type="search" leadingIcon="search" placeholder="Rechercher" aria-label="Rechercher un réglage" value={query}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} />
        </div>
        <GooeyScroll className="settings-nav-scroll" ariaLabel="Sections des réglages">
          {TABS.map(t => <Button key={t.id} variant={!folded && tab === t.id ? 'secondary' : 'ghost'} icon={t.icon} aria-current={!folded && tab === t.id ? 'page' : undefined} onClick={() => { setQuery(''); setTab(t.id); }}>{t.label}</Button>)}
        </GooeyScroll>
      </nav>
      <main className="settings-content" aria-busy={status === 'saving'} style={{ colorScheme: theme }}>
        <GooeyScroll className="settings-scroll" ariaLabel="Réglages">
          <div className="settings-page" key={folded ? 'search' : tab}>
            {folded ? <header className="settings-head"><h1 className="t-h2">Résultats</h1><p className="t-sm t-3">{results.length ? `Pour « ${query.trim()} »` : `Aucun réglage ne correspond à « ${query.trim()} ».`}</p></header>
              : <header className="settings-head"><h1 className="t-h2">{current.label}</h1>{tab === 'general' ? <p className="t-sm t-3">{version ? `Version ${version} · ` : ''}tout reste sur cette machine.</p> : current.hint && <p className="t-sm t-3">{current.hint}</p>}</header>}
            {error && <div className="settings-notice" role="alert"><Icon name="warn" />{error}</div>}
            {!settings && !loadError && <Skeleton width="100%" height={48} />}
            {!settings && loadError && <div className="settings-notice" role="alert"><Icon name="warn" /><span>{loadError}</span><Button size="sm" variant="secondary" onClick={() => getSettings().then(s => { setLocal(s); saved.current = s; setPref(s.theme); setLoadError(''); }).catch(e => setLoadError(settingsError(e)))}>Réessayer</Button></div>}
            {settings && folded && results.map(({ tab: t, section, rows }) => <PanelSection key={`${t.id}-${section.title}`} title={`${t.label} · ${section.title}`}>{rows.map(r => <div key={r.label}>{r.render()}</div>)}</PanelSection>)}
            {settings && folded && !results.length && <Button size="sm" variant="secondary" onClick={() => setQuery('')}>Effacer la recherche</Button>}
            {settings && !folded && tab !== 'about' && sections[tab].map(section => <PanelSection key={section.title} title={section.title}>{section.rows.map(r => <div key={r.label}>{r.render()}</div>)}</PanelSection>)}
            {!folded && tab === 'about' && <About version={version} onCommand={command} />}
          </div>
        </GooeyScroll>
      </main>
    </div>
  </div>;
}

/** Groupe de pastilles (un seul arrêt de tabulation, flèches pour se déplacer) : « Aucun » puis les préréglages. */
function BackgroundChoice({ value, onChange }: { value: DefaultBackground; onChange: (value: DefaultBackground) => void }) {
  const group = useRef<HTMLDivElement>(null);
  const index = Math.max(0, DEFAULT_BACKGROUNDS.indexOf(value));
  const move = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = DEFAULT_BACKGROUNDS.length - 1;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(last, index + 1) : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, index - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    if (next !== index) onChange(DEFAULT_BACKGROUNDS[next]);
    group.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };
  return <div ref={group} className="settings-bg-grid" role="radiogroup" aria-label="Fond par défaut" onKeyDown={move}>
    {DEFAULT_BACKGROUNDS.map((id, i) => <button key={id} type="button" role="radio" aria-checked={i === index} aria-label={backgroundLabel(id)} data-tip={backgroundLabel(id)} tabIndex={i === index ? 0 : -1}
      className={`settings-bg-swatch${i === index ? ' is-on' : ''}${id === 'none' ? ' is-none' : ''}`} style={id === 'none' ? undefined : { background: backgroundSwatch(id) }} onClick={() => onChange(id)}>
      {id === 'none' && <Icon name="close" size={14} />}
    </button>)}
  </div>;
}

function checkShortcut(value: string) {
  return call('check_shortcut', { value });
}
function suspend(recording: boolean) {
  // Les raccourcis de PromptShot interceptent les touches : on les suspend le temps de la saisie.
  void call('suspend_shortcuts', { suspend: recording }).catch(reported('suspension des raccourcis'));
}

/** Commandes sans retour lancées depuis les réglages (À propos, historique). */
type SettingsCommand = { name: 'open_history' | 'open_welcome' } | { name: 'open_folder'; args: { kind: 'captures' | 'config' } };
function About({ version, onCommand }: { version: string; onCommand: (request: SettingsCommand) => void }) {
  return <div className="settings-about">
    <div className="settings-about__brand">
      <svg width="56" height="56" viewBox="0 0 28 28" aria-hidden="true" className="settings-logo">
        <rect width="28" height="28" rx="7" fill="currentColor" />
        <path d="M8 13V8h5M20 15v5h-5" stroke="var(--s1)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="18.5" cy="9.5" r="2.4" style={{ fill: 'var(--ps-accent)' }} />
      </svg>
      <div>
        <p className="t-h2">PromptShot</p>
        <p className="t-sm t-3">{version ? `Version ${version}` : 'Version'} · Windows 11</p>
      </div>
    </div>
    <p className="t-body t-2">Capture et annotation, 100 % local : aucune image ni aucun réglage ne quitte ce PC.</p>
    <PanelSection title="Raccourcis utiles">
      <SettingRow label="Dossier des captures" description="Là où « Enregistrer » range les images."><Button size="sm" variant="secondary" icon="folder" onClick={() => onCommand({ name: 'open_folder', args: { kind: 'captures' } })}>Ouvrir</Button></SettingRow>
      <SettingRow label="Dossier des réglages" description="Pour sauvegarder ou transférer vos préférences."><Button size="sm" variant="secondary" icon="folder" onClick={() => onCommand({ name: 'open_folder', args: { kind: 'config' } })}>Ouvrir</Button></SettingRow>
      <SettingRow label="Bienvenue dans PromptShot" description="Revoir la carte du premier lancement."><Button size="sm" variant="secondary" icon="info" onClick={() => onCommand({ name: 'open_welcome' })}>Afficher</Button></SettingRow>
    </PanelSection>
    <p className="t-sm t-3">© 2026 PromptShot. Projets .pshot : annotations modifiables. Exports : images aplaties.</p>
  </div>;
}
