import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { GooeyScroll, Icon, IconButton, NumberField } from '../ds/components';
import './pinned.css';

/** Original immutable détenu par cette fenêtre ; aucun ID fourni par le renderer. */
export function Pinned() {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [size, setSize] = useState(100);
  const [opacity, setOpacity] = useState(100);
  const moving = useRef(false);
  const sizing = useRef(false);
  const requestedSize = useRef<number | null>(null);
  const appliedSize = useRef(100);
  const resize = async (percent: number) => {
    if (closing.current) return;
    setSize(percent); // Never let an older native acknowledgement rewind the thumb.
    requestedSize.current = percent;
    if (sizing.current) return;
    sizing.current = true;
    while (requestedSize.current !== null && live.current) {
      const next = requestedSize.current;
      requestedSize.current = null;
      try {
        await invoke('pinned_resize', { percent: next });
        appliedSize.current = next;
        if (live.current) setError('');
      } catch (e) {
        if (live.current) {
          if (requestedSize.current === null) {
            setSize(appliedSize.current);
          }
          setError(`Taille impossible : ${String(e)}`);
        }
      }
    }
    sizing.current = false;
  };
  const closing = useRef(false);
  const live = useRef(false);
  const surface = useRef<HTMLElement>(null);

  useEffect(() => {
    const frame = surface.current?.closest('.ps-root');
    frame?.classList.add('ps-pinned-root');
    live.current = true;
    let current = true;
    invoke<string>('pinned_read').then(value => {
      if (current) setSource(value);
    }).catch(e => { if (current) setError(`Lecture impossible : ${String(e)}`); });
    return () => { current = false; live.current = false; frame?.classList.remove('ps-pinned-root'); };
  }, []);
  const close = async () => {
    if (closing.current) return;
    closing.current = true;
    try { await invoke('pinned_close'); }
    catch (e) { if (live.current) setError(`Fermeture impossible : ${String(e)}`); }
    finally { closing.current = false; }
  };
  return <section ref={surface} className="ps-pinned" tabIndex={0} aria-label="Capture épinglée, flèches pour déplacer" onKeyDown={e => {
    const grip = e.target instanceof HTMLElement && e.target.closest('[data-tauri-drag-region]');
    if ((e.target !== e.currentTarget && !(e.target instanceof HTMLImageElement) && !grip) || e.ctrlKey || e.altKey || e.metaKey) return;
    const direction = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string,string>)[e.key];
    if (!direction) return;
    e.preventDefault();
    if (moving.current || sizing.current || closing.current) return;
    moving.current = true;
    void invoke('pinned_move', { direction, accelerated: e.shiftKey })
      .catch(err => { if (live.current) setError(`Déplacement impossible : ${String(err)}`); })
      .finally(() => { moving.current = false; });
  }}>
    <div className="ps-pinned__toolbar-scroll">
      <div className="ps ps-glass pt-bar ps-pinned__controls" role="toolbar" aria-label="Capture épinglée" onFocusCapture={e => {
        if (e.target instanceof HTMLElement) e.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }}>
        <svg className="ps-grain" aria-hidden="true"><rect width="100%" height="100%" filter="url(#ps-noise)" /></svg>
        <IconButton icon="grip" size="sm" label="Déplacer · flèches 1 px · Maj 10 px" title="Glisser pour déplacer · flèches 1 px · Maj 10 px" className="pt-grip" data-tauri-drag-region />
        <span className="ps-divider pt-sep-start" />
        <Icon name="resize" size={14} className="t-2 pt-size-icon" />
        <NumberField label="Taille" hideLabel variant="plusminus" value={size} min={50} max={150} step={10} unit="%" onChange={v => void resize(v)} className="pt-size" />
        <span className="ps-divider pt-sep" />
        <Icon name="opacity" size={14} className="t-2 pt-opacity-icon" />
        <div className="pt-mini">
          <div className="pt-mini__track" /><div className="pt-mini__fill" style={{ width: `${(opacity - 20) / 80 * 100}%` }} /><div className="pt-mini__thumb" style={{ left: `${(opacity - 20) / 80 * 100}%` }} />
          <input type="range" min={20} max={100} step={5} value={opacity} aria-label="Opacité" onChange={e => setOpacity(Number(e.target.value))} />
        </div>
        <span className="pt-val">{opacity} %</span>
        <span className="ps-divider pt-sep" />
        <IconButton icon="rotate" size="sm" label="Réinitialiser taille et opacité" disabled={size === 100 && opacity === 100} onClick={() => { setOpacity(100); void resize(100); }} />
        <IconButton icon="close" size="sm" closeStyle label="Fermer" onClick={() => void close()} />
      </div>
    </div>
    <div className="pt-pin">
      {source ? <img className="pt-img" src={source} alt="Capture originale épinglée" draggable={false} tabIndex={0}
        aria-label="Capture originale épinglée — cliquez puis utilisez les flèches pour déplacer"
        title="Cliquez sur l’image, puis utilisez les flèches : 1 px · Maj : 10 px"
        onError={() => setError('Image indisponible')}
        onPointerDown={e => e.currentTarget.focus({ preventScroll: true })}
        onClick={e => e.currentTarget.focus({ preventScroll: true })}
        style={{ objectFit: 'contain', opacity: opacity / 100 }} />
        : !error && <p role="status">Chargement de l’original…</p>}
      <div className="pt-resize" aria-hidden="true" />
    </div>
    {error && <GooeyScroll className="ps-pinned__error" ariaLabel="Défilement de l’erreur"><p role="alert" className="t-sm">{error}</p></GooeyScroll>}
  </section>;
}
