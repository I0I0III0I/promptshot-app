import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GooeyScroll, NumberField } from '../src';

const BGS = ['linear-gradient(135deg,#3D7BFF,#8B6CFF)', 'linear-gradient(135deg,#FF8A3D,#FF5EA8)', 'linear-gradient(135deg,#C8FF4D,#3DDCFF)', 'linear-gradient(135deg,#26262C,#08080A)', 'linear-gradient(135deg,#FFD43B,#FF8A3D)'];

function Demo() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [marge, setMarge] = useState(64);
  const [epaisseur, setEpaisseur] = useState(4);
  const [largeur, setLargeur] = useState(1280);
  const [hauteur, setHauteur] = useState(720);
  const [locked, setLocked] = useState(true);
  const [delai, setDelai] = useState(8);
  const [minuteur, setMinuteur] = useState(3);
  const [zoom, setZoom] = useState(100);
  const ratio = hauteur / largeur;
  const setL = (v: number) => { setLargeur(v); if (locked) setHauteur(Math.max(1, Math.min(4320, Math.round(v * ratio)))); };
  const setH = (v: number) => { setHauteur(v); if (locked) setLargeur(Math.max(1, Math.min(7680, Math.round(v / ratio)))); };

  return (
    <div className={theme === 'light' ? 'ps ps-light' : 'ps'} style={{ minHeight: '100vh', background: 'var(--grad-app)', color: 'var(--tx)', padding: 40, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <h1 className="t-h2">Scrollbar liquide · Champ numérique</h1>
        <div className="ps-seg" role="group" aria-label="Thème" style={{ marginLeft: 'auto' }}>
          <button className={theme === 'dark' ? 'is-on' : ''} onClick={() => setTheme('dark')}>Sombre</button>
          <button className={theme === 'light' ? 'is-on' : ''} onClick={() => setTheme('light')}>Clair</button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '420px minmax(0,1fr)', gap: 24, alignItems: 'start' }}>
        <div className="ps-card" style={{ background: 'var(--s1)', height: 480, display: 'flex', overflow: 'hidden' }}>
          <GooeyScroll ariaLabel="Historique" style={{ flex: 1 }}>
            {Array.from({ length: 40 }, (_, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, height: 44, padding: '0 12px', borderBottom: '1px solid var(--line)' }}>
                <span style={{ width: 28, height: 20, borderRadius: 4, background: BGS[i % BGS.length] }} />
                <span className="t-sm t-trunc" style={{ flex: 1 }}>capture_{String(i + 1).padStart(2, '0')}.png</span>
                <span className="t-mono t-3" style={{ fontSize: 11 }}>{i < 12 ? 'aujourd’hui' : 'hier'}</span>
              </div>
            ))}
          </GooeyScroll>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          <div className="ps-card" style={{ background: 'var(--s1)', overflow: 'hidden' }}>
            <GooeyScroll orientation="horizontal" ariaLabel="Images récentes" viewportStyle={{ padding: '16px 0' }}>
              <div style={{ display: 'flex', gap: 12, padding: '0 16px', width: 'max-content' }}>
                {Array.from({ length: 18 }, (_, i) => <div key={i} style={{ width: 200, height: 120, borderRadius: 8, background: BGS[i % BGS.length] }} />)}
              </div>
            </GooeyScroll>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 24 }}>
            <div className="ps-card" style={{ background: 'var(--s1)', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="t-cap">Chevrons empilés</p>
              <NumberField label="Marge" value={marge} onChange={setMarge} min={0} max={256} step={4} unit="px" />
              <NumberField label="Épaisseur" value={epaisseur} onChange={setEpaisseur} min={1} max={24} unit="px" />
              <NumberField label="Largeur" value={largeur} onChange={setL} min={1} max={7680} unit="px"
                trailing={<button type="button" className={'ps-iconbtn ps-iconbtn--sm' + (locked ? ' is-active' : '')} aria-pressed={locked} aria-label="Verrouiller le ratio" onClick={() => setLocked(!locked)}><i className="i i-lock i-14" aria-hidden="true" /></button>} />
              <NumberField label="Hauteur" value={hauteur} onChange={setH} min={1} max={4320} unit="px" trailing={<span style={{ width: 28, flex: 'none' }} />} />
              <NumberField label="Fermeture" value={delai} onChange={setDelai} min={1} max={30} step={0.5} decimals={1} unit="s" />
            </div>
            <div className="ps-card" style={{ background: 'var(--s1)', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="t-cap">Boutons − / +</p>
              <NumberField variant="plusminus" label="Minuteur" value={minuteur} onChange={setMinuteur} min={0} max={10} unit="s" />
              <NumberField variant="plusminus" label="Zoom" value={zoom} onChange={setZoom} min={25} max={800} step={25} unit="%" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Demo />);
