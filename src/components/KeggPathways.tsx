import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Maximize2, Minimize2, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';
import type { Dataset, Gene } from '../lib/types';
import { href } from '../lib/router';
import {
  boxStyle,
  genePathways,
  keggEntryUrl,
  keggGeneUrl,
  keggMapUrl,
  loadKeggIndex,
  pathwayOrfs,
  resetKeggCache,
  type GenePathway,
  type KeggIndex,
} from '../lib/kegg';

function useKeggIndex() {
  const [index, setIndex] = useState<KeggIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    loadKeggIndex()
      .then((data) => alive && setIndex(data))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [nonce]);
  return {
    index,
    error,
    retry: () => {
      resetKeggCache();
      setNonce((n) => n + 1);
    },
  };
}

export function KeggPathways({ gene, dataset }: { gene: Gene; dataset: Dataset }) {
  const { index, error, retry } = useKeggIndex();
  const pathways = useMemo(() => (index ? genePathways(index, gene.orf) : []), [index, gene.orf]);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [gene.orf]);

  const row = index?.genes[gene.orf];
  const active = pathways.find((p) => p.number === selected) ?? pathways.find((p) => !p.overview) ?? pathways[0] ?? null;

  if (error && !index) {
    return (
      <div className="kegg-empty">
        <p className="dim" style={{ margin: 0 }}>
          The KEGG pathway index isn’t available right now ({error}).{' '}
          <button type="button" className="btn btn-sm" onClick={retry}><RefreshCw size={13} /> Retry</button>
        </p>
        <a className="btn btn-sm" href={keggGeneUrl(gene.orf)} target="_blank" rel="noopener noreferrer">
          Open {gene.orf} on KEGG <ExternalLink size={13} />
        </a>
      </div>
    );
  }
  if (!index) return <p className="dim" style={{ margin: 0 }}>Loading KEGG pathways…</p>;

  return (
    <div className="kegg">
      <div className="kegg-ids">
        {(row?.k ?? []).map((ko) => (
          <a key={ko} className="kegg-id" href={keggEntryUrl(ko)} target="_blank" rel="noopener noreferrer" title={index.ko[ko] ?? ko}>
            <span className="kegg-id-kind">KO</span>
            <span className="mono">{ko}</span>
            {index.ko[ko] ? <span className="kegg-id-name">{index.ko[ko].split(';').slice(1).join(';').trim() || index.ko[ko]}</span> : null}
          </a>
        ))}
        {(row?.e ?? []).map((ec) => (
          <a key={ec} className="kegg-id" href={keggEntryUrl(`ec:${ec}`)} target="_blank" rel="noopener noreferrer">
            <span className="kegg-id-kind">EC</span>
            <span className="mono">{ec}</span>
          </a>
        ))}
        <a className="kegg-id" href={keggGeneUrl(gene.orf)} target="_blank" rel="noopener noreferrer">
          <span className="kegg-id-kind">Gene</span>
          <span className="mono">mtu:{gene.orf}</span>
          <ExternalLink size={11} aria-hidden />
        </a>
      </div>

      {pathways.length ? (
        <>
          <div className="chip-row kegg-tabs" role="tablist" aria-label="KEGG pathways for this gene">
            {pathways.map((p) => (
              <button
                key={p.number}
                type="button"
                role="tab"
                aria-selected={active?.number === p.number}
                className={`chip${active?.number === p.number ? ' on' : ''}`}
                onClick={() => setSelected(p.number)}
                title={`mtu${p.number}`}
              >
                {p.title}
                {p.overview ? <span className="faint"> · overview</span> : null}
              </button>
            ))}
          </div>
          {active ? <PathwayMap key={active.number} pathway={active} gene={gene} dataset={dataset} /> : null}
        </>
      ) : (
        <p className="dim" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
          KEGG doesn’t place {gene.name} on a pathway map.
          {row?.k?.length ? ' Its orthology group is linked above.' : ''}
        </p>
      )}
      <p className="panel-note">
        Pathway maps and gene assignments from <a href="https://www.kegg.jp/" target="_blank" rel="noopener noreferrer">KEGG</a>{' '}
        (Kanehisa Laboratories), index built {new Date(index.builtAt).toLocaleDateString()}.
      </p>
    </div>
  );
}

function PathwayMap({ pathway, gene, dataset }: { pathway: GenePathway; gene: Gene; dataset: Dataset }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<'fit' | 'full'>('fit');
  const [expanded, setExpanded] = useState(false);
  const orfs = useMemo(() => pathwayOrfs(pathway.boxes), [pathway.boxes]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [expanded]);

  const label = (orf: string) => {
    const g = dataset.byOrf.get(orf);
    return g?.gene ? `${orf} ${g.gene}` : orf;
  };

  const toolbar = (
    <div className="kegg-toolbar">
      <span className="dim" style={{ fontSize: 12.5 }}>
        <span className="mono">mtu{pathway.number}</span>
        {pathway.boxes.length ? <> · {orfs.length} H37Rv genes on this map, click one to open it</> : null}
      </span>
      <span className="kegg-toolbar-actions">
        {pathway.image && !failed ? (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setZoom(zoom === 'fit' ? 'full' : 'fit')}>
              {zoom === 'fit' ? <><ZoomIn size={14} /> Actual size</> : <><ZoomOut size={14} /> Fit</>}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(!expanded)} aria-pressed={expanded}>
              {expanded ? <><Minimize2 size={14} /> Close</> : <><Maximize2 size={14} /> Full screen</>}
            </button>
          </>
        ) : null}
        <a className="btn btn-sm" href={keggMapUrl(pathway.number, gene.orf)} target="_blank" rel="noopener noreferrer">
          KEGG <ExternalLink size={13} />
        </a>
      </span>
    </div>
  );

  if (!pathway.image || failed) {
    return (
      <div className="kegg-map-card">
        {toolbar}
        <p className="dim" style={{ fontSize: 13.5 }}>
          {pathway.overview
            ? 'This is a KEGG overview map, too large to draw here. Open it on KEGG to see the gene coloured.'
            : 'The map image couldn’t be loaded. Open it on KEGG to see the gene coloured.'}
        </p>
        {orfs.length ? <GeneChips orfs={orfs} current={gene.orf} label={label} /> : null}
      </div>
    );
  }

  return (
    <div className={`kegg-map-card${expanded ? ' kegg-expanded' : ''}`} role={expanded ? 'dialog' : undefined} aria-modal={expanded || undefined} aria-label={expanded ? pathway.title : undefined}>
      {expanded ? <h3 className="kegg-expanded-title">{pathway.title}</h3> : null}
      {toolbar}
      <div className={`kegg-scroller${zoom === 'full' || expanded ? ' kegg-scroller-full' : ''}`}>
        <div className="kegg-stage" style={zoom === 'full' || expanded ? { width: size?.w } : undefined}>
          <img
            className="kegg-img"
            src={pathway.image}
            alt={`KEGG map ${pathway.title} with ${gene.name} highlighted`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onError={() => setFailed(true)}
          />
          {size
            ? pathway.boxes.map((box, i) => {
                const on = box[4].includes(gene.orf);
                const target = on ? gene.orf : box[4][0];
                const title = box[4].map(label).join(', ');
                return (
                  <a
                    key={i}
                    className={`kegg-box${on ? ' on' : ''}`}
                    style={boxStyle(box, size.w, size.h)}
                    href={href(`gene/${target}`)}
                    title={on ? `${title} (this gene)` : title}
                    aria-label={on ? `${title}, this gene` : `Open ${title}`}
                    onClick={() => setExpanded(false)}
                  />
                );
              })
            : null}
        </div>
      </div>
      {!pathway.boxes.some((b) => b[4].includes(gene.orf)) ? (
        <p className="faint" style={{ fontSize: 12.5, margin: '8px 0 0' }}>
          KEGG links {gene.name} to this pathway but doesn’t draw it as a box on the map.
        </p>
      ) : null}
    </div>
  );
}

function GeneChips({ orfs, current, label }: { orfs: string[]; current: string; label: (orf: string) => string }) {
  const shown = orfs.slice(0, 40);
  return (
    <div className="chip-row" style={{ marginTop: 8 }}>
      {shown.map((orf) => (
        <a key={orf} className={`chip${orf === current ? ' on' : ''}`} href={href(`gene/${orf}`)}>{label(orf)}</a>
      ))}
      {orfs.length > shown.length ? <span className="faint" style={{ fontSize: 12.5 }}>+{orfs.length - shown.length} more</span> : null}
    </div>
  );
}
