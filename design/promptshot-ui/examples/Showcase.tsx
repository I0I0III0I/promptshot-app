/**
 * Page de démonstration : tous les composants branchés.
 * À monter dans une route de dev (ex. /__ds) pour vérifier le rendu des deux thèmes.
 */
import { useReducer, useState } from 'react';
import '../src/styles/promptshot.css';
import {
  PsRoot, useTheme, ToastProvider, useToast,
  Button, IconButton, GooeyButton, Input, Segmented, Toggle, Checkbox, Slider, SettingRow,
  Kbd, Badge, Chip, Swatch, Skeleton, Menu, FloatingBar, Divider, TitleBar, PanelSection, EmptyState,
  type IconName,
} from '../src/components';
import { appFlow, initialFlow } from '../src/flow/appFlow';

const TOOLS: Array<[string, IconName]> = [
  ['Flèche', 'arrow'], ['Rectangle', 'rect'], ['Texte', 'text'], ['Compteur', 'counter'], ['Flou', 'blur'], ['Pixeliser', 'pixelate'],
];
const SPECTRUM = [['Rouge', '#FF4B3E'], ['Orange', '#FF8A3D'], ['Jaune', '#FFD43B'], ['Lime', '#C8FF4D'], ['Bleu', '#3D7BFF'], ['Violet', '#8B6CFF']] as const;

function Demo() {
  const { pref, setPref } = useTheme();
  const toast = useToast();
  const [tool, setTool] = useState('Flèche');
  const [color, setColor] = useState<string>('Rouge');
  const [freeze, setFreeze] = useState(true);
  const [shadow, setShadow] = useState(true);
  const [stroke, setStroke] = useState(4);
  const [filter, setFilter] = useState('Tout');
  const [flow, dispatch] = useReducer(appFlow, initialFlow);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <TitleBar title="Design system — démonstration" icon="apps" onClose={() => toast.show('Fermeture simulée')} />
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <main style={{ flex: 1, padding: 32, display: 'flex', flexDirection: 'column', gap: 24, background: 'var(--grad-app)', overflow: 'auto' }}>
          <FloatingBar ariaLabel="Outils" style={{ alignSelf: 'flex-start' }}>
            {TOOLS.map(([label, icon]) => (
              <IconButton key={label} icon={icon} label={label} size="sm" active={tool === label} onClick={() => setTool(label)} />
            ))}
            <Divider />
            <IconButton icon="undo" label="Annuler" size="sm" />
          </FloatingBar>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <GooeyButton label="Copier" icon="copy" onClick={() => toast.show('Copié dans le presse-papiers')}
              secondaryIcon="save" secondaryLabel="Enregistrer" onSecondary={() => toast.show('Enregistré')} />
            <Button variant="secondary" icon="save">Enregistrer</Button>
            <Button variant="ghost">Annuler</Button>
            <Button variant="danger" icon="trash" onClick={() => toast.show('Capture supprimée', { action: { label: 'Annuler', onClick: () => toast.show('Restaurée') } })}>Supprimer</Button>
            <Button variant="primary" loading>Export…</Button>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {['Tout', 'Zone', 'Fenêtre', 'Plein écran', 'OCR'].map((f) => <Chip key={f} selected={filter === f} onClick={() => setFilter(f)}>{f}</Chip>)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16 }}>
            <Skeleton height={110} /><Skeleton height={110} />
            <Input label="Raccourci" defaultValue="Ctrl+Maj+S" error="Déjà utilisé par PowerToys" mono />
            <Input label="Marge" defaultValue="64" trailing="px" mono />
          </div>

          <EmptyState icon="history" title="Aucune capture" text="Vos captures des 30 derniers jours apparaîtront ici."
            action={<Button size="sm" onClick={() => dispatch({ type: 'HOTKEY_ALL_IN_ONE' })}>Lancer une capture</Button>} />
          <p className="t-mono t-3">scène courante : {flow.scene}</p>
        </main>

        <aside className="ps-panel" style={{ width: 300, flex: 'none', overflow: 'auto' }}>
          <PanelSection title="Thème">
            <Segmented ariaLabel="Thème" value={pref} onChange={setPref}
              options={[{ value: 'dark', label: 'Sombre', icon: 'moon' }, { value: 'light', label: 'Clair', icon: 'sun' }, { value: 'system', label: 'Système', icon: 'screen' }]} />
          </PanelSection>
          <PanelSection title="Couleur" aside={<Badge>{color}</Badge>}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {SPECTRUM.map(([n, hex]) => <Swatch key={n} name={n} color={hex} selected={color === n} onClick={() => setColor(n)} />)}
            </div>
          </PanelSection>
          <PanelSection title="Style">
            <Slider label="Épaisseur" value={stroke} min={1} max={12} onChange={setStroke} format={(v) => `${v} px`} />
            <Checkbox checked={shadow} onChange={setShadow} label="Ombre portée" />
          </PanelSection>
          <PanelSection title="Capture" last>
            <SettingRow label="Gel de l’écran"><Toggle label="Gel de l’écran" checked={freeze} onChange={setFreeze} /></SettingRow>
            <SettingRow label="All-In-One" description="Tous les modes"><Kbd keys={['Ctrl', 'Maj', 'S']} /></SettingRow>
            <Menu ariaLabel="Actions" items={[
              { label: 'Copier', icon: 'copy', keys: 'Ctrl C', onSelect: () => toast.show('Copié') },
              { label: 'Épingler', icon: 'pin', keys: 'P', onSelect: () => toast.show('Épinglée') },
              'separator',
              { label: 'Supprimer', icon: 'trash', danger: true, onSelect: () => toast.show('Échec de suppression', { tone: 'danger', duration: 0, action: { label: 'Réessayer', onClick: () => undefined } }) },
            ]} />
          </PanelSection>
        </aside>
      </div>
    </div>
  );
}

export default function Showcase() {
  return (
    <PsRoot initial="dark">
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </PsRoot>
  );
}
