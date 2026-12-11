import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { Gene } from '../lib/types';
import {
  FEATURE_TRACKS,
  fetchProteinSummary,
  goTermsByAspect,
  interproUrl,
  pdbImageUrl,
  quickGoUrl,
  rcsbEntryUrl,
  type GoAspect,
  type ProteinFeature,
  type ProteinSummary,
} from '../lib/uniprot';

const ASPECTS: { id: GoAspect; label: string }[] = [
  { id: 'F', label: 'Molecular function' },
  { id: 'P', label: 'Biological process' },
  { id: 'C', label: 'Cellular component' },
];

const TRACK_COLORS: Record<string, string> = {
  domain: '#0f766e',
  site: '#e5484d',
  topology: '#a06bd6',
  structure: '#4a7dff',
};

function useProtein(accession: string | null) {
  const [state, setState] = useState<{ data: ProteinSummary | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: !!accession,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ data: null, error: null, loading: !!accession });
    fetchProteinSummary(accession)
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((e: unknown) => live && setState({ data: null, error: e instanceof Error ? e.message : String(e), loading: false }));
    return () => {
      live = false;
    };
  }, [accession, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export function ProteinPanel({ gene }: { gene: Gene }) {
  const { data, error, loading, retry } = useProtein(gene.uniprot);
  if (!gene.uniprot) return <p className="dim" style={{ margin: 0 }}>No UniProt accession is mapped for {gene.orf}.</p>;
  if (loading) return <p className="dim" style={{ margin: 0 }}>Loading UniProt function, GO terms and structures…</p>;
  if (error || !data)
    return (
      <p className="dim" style={{ margin: 0 }}>
        Couldn’t reach UniProt just now.{' '}
        <button type="button" className="btn btn-sm" onClick={retry}><RefreshCw size={13} /> Retry</button>
      </p>
    );
  return (
    <div className="protein">
      <div className="protein-head">
        <div>
          <div className="protein-name">{data.name ?? gene.annotation}</div>
          <div className="faint" style={{ fontSize: 12.5 }}>
            <a href={`https://www.uniprot.org/uniprotkb/${data.accession}/entry`} target="_blank" rel="noopener noreferrer">
              UniProt {data.accession} <ExternalLink size={11} />
            </a>
            {' · '}
            {data.reviewed ? 'Swiss-Prot (reviewed)' : 'TrEMBL (unreviewed)'}
            {data.annotationScore ? ` · annotation score ${data.annotationScore}/5` : ''}
            {data.length ? ` · ${data.length} aa` : ''}
          </div>
        </div>
        {data.ecNumbers.length ? (
          <div className="chip-row">
            {data.ecNumbers.map((ec) => (
              <a key={ec} className="chip" href={`https://enzyme.expasy.org/EC/${ec}`} target="_blank" rel="noopener noreferrer">
                EC {ec}
              </a>
            ))}
          </div>
        ) : null}
      </div>

      {data.functionText.length ? (
        <div className="protein-block">
          <h5>Function</h5>
          {data.functionText.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
      ) : null}

      {data.catalytic.length || data.cofactors.length || data.locations.length ? (
        <dl className="kv protein-kv">
          {data.catalytic.length ? (
            <>
              <dt>Catalysis</dt>
              <dd>
                {data.catalytic.map((c, i) => (
                  <div key={i} className="protein-reaction">{c.reaction}</div>
                ))}
              </dd>
            </>
          ) : null}
          {data.cofactors.length ? (
            <>
              <dt>Cofactor</dt>
              <dd>{data.cofactors.join('; ')}</dd>
            </>
          ) : null}
          {data.locations.length ? (
            <>
              <dt>Location</dt>
              <dd>{data.locations.join('; ')}</dd>
            </>
          ) : null}
        </dl>
      ) : null}

      {data.features.length && data.length ? <FeatureMap features={data.features} length={data.length} /> : null}

      <GoTerms summary={data} />

      {data.domains.length ? (
        <div className="protein-block">
          <h5>Domains</h5>
          <div className="chip-row">
            {data.domains.map((d) => (
              <a key={`${d.db}:${d.id}`} className="chip" href={interproUrl(d)} target="_blank" rel="noopener noreferrer" title={d.id}>
                <span className="faint">{d.db}</span> {d.name ?? d.id}
              </a>
            ))}
          </div>
        </div>
      ) : null}

      {data.pdb.length ? <PdbGallery summary={data} /> : null}
      <p className="panel-note">Function, GO and features from UniProtKB; structure renders from PDBe. Fetched live in your browser.</p>
    </div>
  );
}

function GoTerms({ summary }: { summary: ProteinSummary }) {
  const [experimentalOnly, setExperimentalOnly] = useState(false);
  const groups = useMemo(() => goTermsByAspect(summary.go), [summary]);
  const hasExperimental = summary.go.some((g) => g.experimental);
  if (!summary.go.length) return null;
  return (
    <div className="protein-block">
      <div className="card-title-row" style={{ marginBottom: 6 }}>
        <h5 style={{ margin: 0 }}>Gene Ontology</h5>
        {hasExperimental ? (
          <button
            type="button"
            className={`chip${experimentalOnly ? ' on' : ''}`}
            aria-pressed={experimentalOnly}
            onClick={() => setExperimentalOnly((v) => !v)}
          >
            Experimental evidence only
          </button>
        ) : null}
      </div>
      <div className="go-grid">
        {ASPECTS.map(({ id, label }) => {
          const terms = groups[id].filter((t) => !experimentalOnly || t.experimental);
          return (
            <div key={id} className="go-col">
              <div className="go-aspect">{label} <span className="faint">{terms.length}</span></div>
              {terms.length ? (
                <ul className="go-list">
                  {terms.map((t) => (
                    <li key={t.id}>
                      <a href={quickGoUrl(t.id)} target="_blank" rel="noopener noreferrer" title={t.id}>
                        {t.term}
                      </a>
                      {t.evidence ? <span className={`go-ev${t.experimental ? ' exp' : ''}`} title={t.experimental ? 'Experimental evidence' : 'Evidence code'}>{t.evidence}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>None</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FeatureMap({ features, length }: { features: ProteinFeature[]; length: number }) {
  const [hover, setHover] = useState<ProteinFeature | null>(null);
  const tracks = FEATURE_TRACKS.map((t) => ({ ...t, items: features.filter((f) => t.types.includes(f.type)) })).filter((t) => t.items.length);
  if (!tracks.length) return null;
  const W = 720;
  const left = 132;
  const right = 12;
  const rowH = 22;
  const scale = (pos: number) => left + ((pos - 1) / Math.max(length - 1, 1)) * (W - left - right);
  const ticks = niceTicks(length);
  const H = 26 + tracks.length * rowH + 8;
  return (
    <div className="protein-block">
      <h5>Protein features</h5>
      <div className="feature-map">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Protein feature map" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={scale(t)} x2={scale(t)} y1={18} y2={H - 6} className="fm-grid" />
              <text x={scale(t)} y={12} textAnchor="middle" className="fm-tick">{t}</text>
            </g>
          ))}
          {tracks.map((track, i) => {
            const y = 26 + i * rowH;
            return (
              <g key={track.id}>
                <text x={0} y={y + 12} className="fm-label">{track.label}</text>
                <line x1={left} x2={W - right} y1={y + 8} y2={y + 8} className="fm-axis" />
                {track.items.map((f, j) => {
                  const x1 = scale(f.start);
                  const x2 = Math.max(scale(f.end), x1 + 3);
                  return (
                    <rect
                      key={j}
                      x={x1}
                      y={y + 1}
                      width={x2 - x1}
                      height={14}
                      rx={3}
                      fill={TRACK_COLORS[track.id]}
                      opacity={hover && hover !== f ? 0.35 : 0.85}
                      onMouseEnter={() => setHover(f)}
                      onFocus={() => setHover(f)}
                      tabIndex={0}
                    >
                      <title>{`${f.type}${f.description ? `: ${f.description}` : ''} (${f.start}–${f.end})`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="fm-readout dim">
        {hover ? (
          <>
            <strong>{hover.type}</strong>
            {hover.description ? ` · ${hover.description}` : ''} · residues {hover.start}
            {hover.end !== hover.start ? `–${hover.end}` : ''}
          </>
        ) : (
          'Point at a feature to see what it is.'
        )}
      </p>
    </div>
  );
}

export function niceTicks(length: number): number[] {
  const steps = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  const step = steps.find((s) => length / s <= 8) ?? 5000;
  const out = [1];
  for (let t = step; t < length; t += step) out.push(t);
  if (length - out[out.length - 1] > step / 3) out.push(length);
  return out;
}

function PdbGallery({ summary }: { summary: ProteinSummary }) {
  const [showAll, setShowAll] = useState(false);
  const list = showAll ? summary.pdb : summary.pdb.slice(0, 8);
  return (
    <div className="protein-block">
      <div className="card-title-row" style={{ marginBottom: 6 }}>
        <h5 style={{ margin: 0 }}>Experimental structures <span className="faint">{summary.pdb.length}</span></h5>
        {summary.pdb.length > 8 ? (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer' : `Show all ${summary.pdb.length}`}
          </button>
        ) : null}
      </div>
      <div className="pdb-grid">
        {list.map((p) => (
          <a key={p.id} className="pdb-card" href={rcsbEntryUrl(p.id)} target="_blank" rel="noopener noreferrer">
            <img src={pdbImageUrl(p.id)} alt={`PDB ${p.id} structure`} loading="lazy" width={200} height={200} onError={(e) => ((e.currentTarget.style.visibility = 'hidden'))} />
            <span className="pdb-id mono">{p.id}</span>
            <span className="pdb-meta faint">
              {[p.method, p.resolution].filter(Boolean).join(' · ') || 'PDB entry'}
            </span>
          </a>
        ))}
      </div>
    </div>
  );
}
