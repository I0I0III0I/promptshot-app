import { useEffect, useRef, useState } from 'react';
import { call, reported } from '../ipc';
import { listen } from '@tauri-apps/api/event';
import { getSettings } from '../settings/api';
import { migrateSettings } from '../settings/model';
import { IconButton, PanelSection, Swatch } from '../ds/components';
import { friendlyError } from './editorGestures';
const SPECTRUM = [
  ['red', 'Rouge'], ['orange', 'Orange'], ['yellow', 'Jaune'], ['lime', 'Lime'],
  ['cyan', 'Cyan'], ['blue', 'Bleu'], ['violet', 'Violet'], ['pink', 'Rose'],
  ['white', 'Blanc'], ['black', 'Noir'],
] as const;
export function Palette({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [spectrum, setSpectrum] = useState<Record<string, string>>({});
  const [custom,setCustom]=useState(color);
  const [customError,setCustomError]=useState('');
  useEffect(()=>{setCustom(color);setCustomError('');},[color]);
  const applyCustom=()=>{
    const value=custom.trim().startsWith('#')?custom.trim():`#${custom.trim()}`;
    if(value.toUpperCase()===color)return;
    if(!/^#[0-9a-f]{6}$/i.test(value)){setCustomError('Format attendu : #RRGGBB');return;}
    setCustomError('');onChange(value.toUpperCase());
  };
  useEffect(() => {
    const styles = getComputedStyle(root.current!);
    setSpectrum(Object.fromEntries(SPECTRUM.map(([token]) => [token, styles.getPropertyValue(`--ps-${token}`).trim().toUpperCase()])));
  }, []);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const request = useRef<string | null>(null);
  const latestChange = useRef(onChange); latestChange.current = onChange;
  const pick = async () => {
    if (request.current) return;
    const token = crypto.randomUUID(); request.current = token;
    setPicking(true); setError('');
    try {
      const value = await call('pick_screen_color', { request: token });
      if (live.current && request.current === token && value !== null) {
        if (!/^#[0-9A-F]{6}$/.test(value)) throw new Error('Couleur de pipette invalide');
        latestChange.current(value);
      }
    } catch (e) { if (live.current && request.current === token) setError(friendlyError(e, 'Pipette indisponible pour le moment.')); }
    finally { if (live.current && request.current === token) { request.current = null; setPicking(false); } }
  };
  const [error, setError] = useState('');
  const live = useRef(true);
  const revision = useRef(0);
  useEffect(() => {
    live.current = true;
    let alive = true;
    const unlisten = listen<unknown>('settings-changed', e => {
      if (!alive) return;
      try { const s = migrateSettings(e.payload); revision.current++; setFavorites(s.favoriteColors); setLoaded(true); }
      catch (e) { setError(friendlyError(e, 'Favoris illisibles.')); }
    });
    unlisten.then(async () => {
      if (!alive) return;
      const before = revision.current;
      const settings = await getSettings();
      if (alive && revision.current === before) { setFavorites(settings.favoriteColors); setLoaded(true); }
    }).catch(e => { if (alive) setError(friendlyError(e, 'Favoris indisponibles pour le moment.')); });
    return () => { alive = false; live.current = false; unlisten.then(un => un()).catch(reported('désabonnement settings-changed')); };
  }, []);
  useEffect(() => () => {
    const token = request.current; request.current = null;
    // Démontage : plus d'interface où l'afficher, l'échec reste journalisé.
    if (token) void call('cancel_screen_color', { request: token }).catch(reported('annulation de la pipette'));
  }, []);
  const favorite = favorites.includes(color);
  const saveFavorite = async () => {
    if (!loaded || saving) return;
    setSaving(true); setError('');
    const before = revision.current;
    try {
      const saved = await call('set_favorite_color', { color, present: !favorite });
      if (live.current && revision.current === before) setFavorites(saved);
    } catch (e) { if (live.current) setError(friendlyError(e, 'Le favori n’a pas pu être enregistré.')); }
    finally { if (live.current) setSaving(false); }
  };
  return <div ref={root}>
    <PanelSection title="Couleur" aside={
      // E8 : valeur hexadécimale éditable sur place (Entrée ou sortie du champ), sans bouton dédié.
      <input className="ed-hex t-mono" aria-label="Couleur personnalisée" aria-invalid={customError?true:undefined} spellCheck={false} maxLength={9}
        value={custom} onChange={e=>{setCustom(e.target.value);setCustomError('');}} onBlur={()=>{if(custom!==color)applyCustom();}}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();applyCustom();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setCustom(color);setCustomError('');}}}/>}>
      <div className="ed-swatches">
        {SPECTRUM.map(([token, name]) => <Swatch key={token} color={`var(--ps-${token})`} name={name} selected={spectrum[token] === color}
          onClick={() => { const value = getComputedStyle(root.current!).getPropertyValue(`--ps-${token}`).trim().toUpperCase(); if (/^#[0-9A-F]{6}$/.test(value)) onChange(value); }} />)}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--ps-s-2)' }}>
        <span className="t-sm t-3">Favoris</span>
        {favorites.map(c => <Swatch key={c} color={c} name={`Favori ${c}`} selected={c === color} onClick={() => onChange(c)} />)}
        <IconButton icon="star" label={favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'} active={favorite}
          disabled={!loaded || saving || !/^#[0-9A-F]{6}$/.test(color) || (!favorite && favorites.length >= 64)} onClick={saveFavorite} />
        <IconButton icon="eyedropper" label="Pipette écran" active={picking} disabled={picking} onClick={pick} />

      </div>
      {customError && <p role="alert" className="t-sm ed-warn">{customError}</p>}
      {picking && <p role="status" className="t-sm t-3">Cliquez un pixel de l’écran · Échap pour annuler</p>}
      {error && <p role="alert" className="t-sm t-3">{error}</p>}
    </PanelSection>
  </div>;
}
