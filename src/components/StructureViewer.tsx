import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Maximize2, RefreshCw, RotateCcw, Pause, Play } from 'lucide-react';
import type { Gene } from '../lib/types';
import { fetchAlphaFold, PLDDT_BANDS, plddtColor, type AlphaFoldModel } from '../lib/alphafold';

type ColorMode = 'plddt' | 'rainbow';
type Viewer = {
  addModel: (data: string, format: string) => unknown;
  setStyle: (sel: object, style: object) => void;
  zoomTo: () => void;
  render: () => void;
  resize: () => void;
  spin: (axis: string | boolean, speed?: number) => void;
  clear: () => void;
  setHoverable: (sel: object, hoverable: boolean, onHover: (atom: Atom) => void, onUnhover: () => void) => void;
};
type Atom = { resn?: string; resi?: number; b?: number };

export function StructureViewer({ gene }: { gene: Gene }) {
  const [model, setModel] = useState<AlphaFoldModel | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'none' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<ColorMode>('plddt');
  const [spinning, setSpinning] = useState(false);
  const [hovered, setHovered] = useState<Atom | null>(null);
  const [showPae, setShowPae] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);

  useEffect(() => {
    let live = true;
    setStatus('loading');
    setModel(null);
    setHovered(null);
    setSpinning(false);
    (async () => {
      const m = await fetchAlphaFold(gene.uniprot);
      if (!live) return;
      if (!m) {
        setStatus('none');
        return;
      }
      setModel(m);
      const [pdbText, lib] = await Promise.all([
        fetch(m.pdbUrl).then((r) => {
          if (!r.ok) throw new Error(`AlphaFold file HTTP ${r.status}`);
          return r.text();
        }),
        import('3dmol'),
      ]);
      if (!live || !host.current) return;
      const $3Dmol = ((lib as { createViewer?: unknown }).createViewer ? lib : (lib as { default: unknown }).default) as {
        createViewer: (el: HTMLElement, opts: object) => Viewer;
      };
      host.current.innerHTML = '';
      const v = $3Dmol.createViewer(host.current, { backgroundColor: 'white', antialias: true });
      v.addModel(pdbText, 'pdb');
      viewer.current = v;
      v.setHoverable({}, true, (atom) => setHovered(atom), () => setHovered(null));
      setStatus('ready');
    })().catch(() => live && setStatus('error'));
    return () => {
      live = false;
      viewer.current?.clear();
      viewer.current = null;
    };
  }, [gene.uniprot, attempt]);

  useEffect(() => {
    const v = viewer.current;
    if (status !== 'ready' || !v) return;
    const cartoon =
      mode === 'plddt'
        ? { cartoon: { colorfunc: (atom: Atom) => plddtColor(atom.b ?? 0) } }
        : { cartoon: { color: 'spectrum' } };
    v.setStyle({}, cartoon);
    v.zoomTo();
    v.render();
  }, [status, mode]);

  useEffect(() => {
    const v = viewer.current;
    if (status !== 'ready' || !v) return;
    v.spin(spinning ? 'y' : false, 0.6);
  }, [status, spinning]);

  useEffect(() => {
    const onResize = () => viewer.current?.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!gene.uniprot) return <p className="dim" style={{ margin: 0 }}>No UniProt accession is mapped, so there is no AlphaFold model to show.</p>;
  if (status === 'none') return <p className="dim" style={{ margin: 0 }}>AlphaFold DB has no model for {gene.uniprot}.</p>;
  if (status === 'error')
    return (
      <p className="dim" style={{ margin: 0 }}>
        Couldn’t load the AlphaFold model just now.{' '}
        <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={13} /> Retry</button>
      </p>
    );

  return (
    <div className="structure">
      <div className="structure-toolbar">
        <div className="segmented" role="group" aria-label="Colour the model by">
          <button type="button" className={`segmented-item${mode === 'plddt' ? ' on' : ''}`} onClick={() => setMode('plddt')}>Confidence</button>
          <button type="button" className={`segmented-item${mode === 'rainbow' ? ' on' : ''}`} onClick={() => setMode('rainbow')}>N → C</button>
        </div>
        <div className="structure-actions">
          <button type="button" className="btn btn-sm" onClick={() => setSpinning((s) => !s)} disabled={status !== 'ready'}>
            {spinning ? <Pause size={13} /> : <Play size={13} />} {spinning ? 'Stop' : 'Spin'}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => { viewer.current?.zoomTo(); viewer.current?.render(); }} disabled={status !== 'ready'}>
            <RotateCcw size={13} /> Reset view
          </button>
          <button type="button" className="btn btn-sm" onClick={() => host.current?.requestFullscreen?.()} disabled={status !== 'ready'}>
            <Maximize2 size={13} /> Full screen
          </button>
          {model ? (
            <a className="btn btn-sm" href={model.pageUrl} target="_blank" rel="noopener noreferrer">
              AlphaFold DB <ExternalLink size={12} />
            </a>
          ) : null}
        </div>
      </div>
      <div className="structure-stage">
        <div ref={host} className="structure-canvas" aria-label={`AlphaFold model of ${gene.name}`} />
        {status === 'loading' ? <div className="structure-overlay dim">Loading the AlphaFold model…</div> : null}
        {hovered?.resi ? (
          <div className="structure-hover mono">
            {hovered.resn} {hovered.resi} · pLDDT {hovered.b?.toFixed(1)}
          </div>
        ) : null}
      </div>
      {model ? (
        <div className="structure-meta">
          {mode === 'plddt' ? (
            <div className="plddt-legend">
              {PLDDT_BANDS.map((b) => (
                <span key={b.label}><i style={{ background: b.color }} />{b.label}</span>
              ))}
            </div>
          ) : null}
          {model.fractions ? (
            <div className="plddt-bar" title="Share of residues in each confidence band">
              <span style={{ flex: model.fractions.veryHigh, background: PLDDT_BANDS[0].color }} />
              <span style={{ flex: model.fractions.confident, background: PLDDT_BANDS[1].color }} />
              <span style={{ flex: model.fractions.low, background: PLDDT_BANDS[2].color }} />
              <span style={{ flex: model.fractions.veryLow, background: PLDDT_BANDS[3].color }} />
            </div>
          ) : null}
          <p className="panel-note" style={{ marginTop: 6 }}>
            {model.entryId}
            {model.version ? ` v${model.version}` : ''}
            {model.meanPlddt !== null ? ` · mean pLDDT ${model.meanPlddt.toFixed(1)}` : ''}
            {model.created ? ` · model ${model.created}` : ''} · drag to rotate, scroll to zoom, point at a residue for its score.
            {model.paeImageUrl ? (
              <>
                {' '}
                <button type="button" className="linklike" onClick={() => setShowPae((v) => !v)}>
                  {showPae ? 'Hide' : 'Show'} predicted aligned error
                </button>
              </>
            ) : null}
          </p>
          {showPae && model.paeImageUrl ? (
            <figure className="pae">
              <img src={model.paeImageUrl} alt={`Predicted aligned error plot for ${model.entryId}`} loading="lazy" />
              <figcaption className="faint">Predicted aligned error (Å). Dark blocks off the diagonal mean domains whose relative position is confident.</figcaption>
            </figure>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
