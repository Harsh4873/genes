import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { Dataset, Gene } from '../lib/types';
import { category } from '../lib/categories';
import { href } from '../lib/router';
import { fetchStringNetwork, radialLayout, stringNetworkUrl, type StringNetwork as Net } from '../lib/stringdb';

const W = 520;
const H = 380;

export function StringNetwork({ gene, dataset }: { gene: Gene; dataset: Dataset }) {
  const [net, setNet] = useState<Net | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(10);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setNet(null);
    setError(false);
    setFocus(null);
    fetchStringNetwork(gene.orf, limit)
      .then((n) => live && setNet(n))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [gene.orf, limit, attempt]);

  const layout = useMemo(() => {
    if (!net) return null;
    const pos = new Map<string, { x: number; y: number }>([[gene.orf, { x: W / 2, y: H / 2 }]]);
    radialLayout(net.partners.length, W / 2, H / 2, Math.min(W, H) / 2 - 46).forEach((p, i) => pos.set(net.partners[i].orf, p));
    return pos;
  }, [net, gene.orf]);

  if (error)
    return (
      <p className="dim" style={{ margin: 0 }}>
        Couldn’t reach STRING just now.{' '}
        <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={13} /> Retry</button>
      </p>
    );
  if (!net || !layout) return <p className="dim" style={{ margin: 0 }}>Loading STRING interaction partners…</p>;
  if (!net.partners.length) return <p className="dim" style={{ margin: 0 }}>STRING lists no interaction partners for {gene.orf}.</p>;

  const nodeColor = (orf: string) => {
    const g = dataset.byOrf.get(orf);
    return g ? category(g.category).color : '#97a3b0';
  };
  const label = (orf: string) => dataset.byOrf.get(orf)?.name ?? net.partners.find((p) => p.orf === orf)?.name ?? orf;
  const active = focus ?? null;

  return (
    <div className="string-net">
      <div className="structure-toolbar">
        <div className="segmented" role="group" aria-label="Number of partners">
          {[10, 20].map((n) => (
            <button key={n} type="button" className={`segmented-item${limit === n ? ' on' : ''}`} onClick={() => setLimit(n)}>
              Top {n}
            </button>
          ))}
        </div>
        <a className="btn btn-sm" href={stringNetworkUrl(gene.orf)} target="_blank" rel="noopener noreferrer">
          Open in STRING <ExternalLink size={12} />
        </a>
      </div>
      <div className="string-layout">
        <svg viewBox={`0 0 ${W} ${H}`} className="string-svg" role="img" aria-label={`STRING network around ${gene.name}`}>
          {net.edges.map((e) => {
            const a = layout.get(e.a);
            const b = layout.get(e.b);
            if (!a || !b) return null;
            const lit = !active || e.a === active || e.b === active;
            return (
              <line
                key={`${e.a}-${e.b}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className="string-edge"
                strokeWidth={0.6 + e.score * 3.2}
                opacity={lit ? 0.25 + e.score * 0.6 : 0.06}
              />
            );
          })}
          {[gene.orf, ...net.partners.map((p) => p.orf)].map((orf) => {
            const p = layout.get(orf)!;
            const centre = orf === gene.orf;
            const known = dataset.byOrf.has(orf);
            const node = (
              <g
                className={`string-node${centre ? ' centre' : ''}`}
                opacity={!active || active === orf || centre ? 1 : 0.45}
                onMouseEnter={() => setFocus(orf)}
                onMouseLeave={() => setFocus(null)}
              >
                <circle cx={p.x} cy={p.y} r={centre ? 17 : 12} fill={nodeColor(orf)} />
                <text x={p.x} y={p.y + (centre ? 32 : 26)} textAnchor="middle">{label(orf)}</text>
                <title>{`${label(orf)} (${orf})`}</title>
              </g>
            );
            return centre || !known ? <g key={orf}>{node}</g> : <a key={orf} href={href(`gene/${orf}`)}>{node}</a>;
          })}
        </svg>
        <ol className="string-list">
          {net.partners.map((p) => (
            <li key={p.orf} className={focus === p.orf ? 'on' : ''} onMouseEnter={() => setFocus(p.orf)} onMouseLeave={() => setFocus(null)}>
              <span className="string-score mono">{p.score.toFixed(3)}</span>
              {dataset.byOrf.has(p.orf) ? <a href={href(`gene/${p.orf}`)}>{label(p.orf)}</a> : <span>{label(p.orf)}</span>}
              <span className="faint mono"> {p.orf}</span>
              <div className="faint string-ev">{p.evidence.join(' · ') || 'Combined score'}</div>
            </li>
          ))}
        </ol>
      </div>
      <p className="panel-note">STRING combined scores (0–1) for M. tuberculosis H37Rv. Node colour is the functional category; click a node to open that gene.</p>
    </div>
  );
}
