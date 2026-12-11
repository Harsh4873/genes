import { useMemo } from 'react';
import { ArrowRight, BookOpen, Columns3, FlaskConical, Table2 } from 'lucide-react';
import type { Dataset } from '../lib/types';
import { CATEGORIES, category } from '../lib/categories';
import { href, navigate } from '../lib/router';
import { SELECTION_VISIBLE } from '../lib/selectionVisibility';
import { fmtInt } from '../lib/format';
import { GeneSearch } from '../components/GeneSearch';
import { Donut } from '../components/Charts';
import { SourceBadge } from '../components/common';
import { GenomeRing } from '../components/GenomeRing';

const FEATURED = ['Rv1908c', 'Rv0667', 'Rv1484', 'Rv0006', 'Rv0001', 'Rv3875', 'Rv3133c', 'Rv2031c'];

export function Home({ dataset }: { dataset: Dataset }) {
  const stats = useMemo(() => {
    const genomeLen = Math.max(...dataset.genes.map((g) => g.end));
    const named = dataset.genes.filter((g) => g.gene).length;
    const avgLen = Math.round(dataset.genes.reduce((s, g) => s + g.length, 0) / dataset.genes.length);
    return { genomeLen, named, avgLen };
  }, [dataset]);

  const donut = useMemo(
    () =>
      CATEGORIES.filter((c) => dataset.categories[c.id]).map((c) => ({
        label: c.label,
        value: dataset.categories[c.id] ?? 0,
        color: c.color,
      })),
    [dataset],
  );

  const featured = FEATURED.map((o) => dataset.byOrf.get(o)).filter(Boolean);

  return (
    <div className="container">
      <section className="hero hero-split">
        <div className="hero-copy">
          <div className="hero-kicker">Mycobacterium tuberculosis H37Rv</div>
          <h1>Every TB gene, one search away.</h1>
          <p className="lede">
            Look up a gene, see what's known about it, read the papers, and line a few up side by side.
          </p>
          <div className="hero-search">
            <GeneSearch genes={dataset.genes} variant="hero" placeholder="Try katG, Rv0667, gyrase or efflux" />
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
            <a className="btn btn-primary" href={href('browse')}><Table2 size={16} /> Browse genes</a>
            <a className="btn" href={href('lookup')}><BookOpen size={16} /> GeneLookup</a>
            <a className="btn" href={href('compare')}><Columns3 size={16} /> Compare</a>
          </div>
          <div style={{ marginTop: 18, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="faint" style={{ fontSize: 13 }}>Jump to:</span>
            {featured.map((g) => (
              <a key={g!.orf} className="chip" href={href(`gene/${g!.orf}`)}>
                <span className="mono">{g!.orf}</span>
                {g!.gene ? <span style={{ color: 'var(--accent-strong)' }}>{g!.gene}</span> : null}
              </a>
            ))}
          </div>
          <div className="source-strip home-source-strip" aria-label="Data source">
            <SourceBadge kind="reference" />
            <span className="dim">{fmtInt(dataset.count)} genes from the H37Rv reference annotation.</span>
          </div>
        </div>
        <GenomeRing genes={dataset.genes} />
      </section>

      <section className="section">
        <div className="stat-row">
          <div className="stat"><div className="num tabnum">{fmtInt(dataset.count)}</div><div className="lab">Protein-coding genes</div></div>
          <div className="stat"><div className="num tabnum">{(stats.genomeLen / 1e6).toFixed(2)} Mb</div><div className="lab">Genome length</div></div>
          <div className="stat"><div className="num tabnum">{fmtInt(stats.named)}</div><div className="lab">Genes with a symbol</div></div>
          <div className="stat"><div className="num tabnum">{stats.avgLen}</div><div className="lab">Mean protein length (aa)</div></div>
        </div>
      </section>

      <section className="section">
        <div className="grid-2">
          <div className="card card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', marginBottom: 4 }}>
              <h3 style={{ fontSize: 16, margin: 0 }}>Functional classes</h3>
              <SourceBadge kind="reference" compact />
            </div>
            <p className="dim" style={{ fontSize: 13.5, margin: '0 0 8px' }}>
              Click a slice to see those genes.
            </p>
            <div style={{ display: 'flex', gap: 22, alignItems: 'center', flexWrap: 'wrap' }}>
              <Donut data={donut} size={190} onSlice={(label) => {
                const c = CATEGORIES.find((x) => x.label === label);
                if (c) navigate(`browse?cat=${c.id}`);
              }} />
              <div style={{ display: 'grid', gap: 5, flex: 1, minWidth: 210 }}>
                {donut.map((d) => {
                  const c = CATEGORIES.find((x) => x.label === d.label)!;
                  return (
                    <a key={d.label} href={href(`browse?cat=${c.id}`)} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <span className="dot" style={{ background: d.color }} />
                      <span style={{ flex: 1 }}>{c.short}</span>
                      <span className="dim tabnum">{fmtInt(d.value)}</span>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
            <a className="link-card" href={href('lookup')}>
              <h3><BookOpen size={18} style={{ color: 'var(--accent)' }} /> GeneLookup</h3>
              <p>Find papers on a gene, or on a gene and a topic.</p>
              <span className="btn btn-ghost btn-sm" style={{ marginTop: 10, paddingLeft: 0 }}>Look up a gene <ArrowRight size={15} /></span>
            </a>
            {SELECTION_VISIBLE ? (
              <a className="link-card" href={href('selection')}>
                <h3><FlaskConical size={18} style={{ color: 'var(--accent)' }} /> Selection Lab</h3>
                <p>Genome-wide selection data. Needs a passphrase.</p>
                <span className="btn btn-ghost btn-sm" style={{ marginTop: 10, paddingLeft: 0 }}>Open the Lab <ArrowRight size={15} /></span>
              </a>
            ) : null}
            <a className="link-card" href={href('compare')}>
              <h3><Columns3 size={18} style={{ color: 'var(--accent)' }} /> Compare genes</h3>
              <p>Put a few genes next to each other. The link keeps your picks.</p>
              <span className="btn btn-ghost btn-sm" style={{ marginTop: 10, paddingLeft: 0 }}>Compare genes <ArrowRight size={15} /></span>
            </a>
            <a className="link-card" href={href('browse')}>
              <h3><Table2 size={18} style={{ color: 'var(--accent)' }} /> Gene browser</h3>
              <p>Filter every gene by class, strand and length.</p>
            </a>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="card card-pad" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <span className="dim" style={{ fontSize: 13.5, fontWeight: 600 }}>Browse a class:</span>
          {CATEGORIES.filter((c) => dataset.categories[c.id]).map((c) => (
            <a key={c.id} className="chip" href={href(`browse?cat=${c.id}`)}>
              <span className="dot" style={{ background: category(c.id).color }} /> {c.short}
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
