import { useMemo, useState } from 'react';
import { ExternalLink, ZoomIn, ZoomOut } from 'lucide-react';
import type { Dataset, Gene } from '../lib/types';
import { category } from '../lib/categories';
import { href } from '../lib/router';
import { fmtCoord } from '../lib/format';
import { geneArrowPath, neighborhood, packLanes } from '../lib/neighborhood';

/** The same window in NCBI's graphical sequence viewer. */
export function ncbiRegionUrl(start: number, end: number): string {
  return `https://www.ncbi.nlm.nih.gov/nuccore/NC_000962.3?report=graph&from=${Math.max(1, Math.round(start))}&to=${Math.round(end)}`;
}

const WINDOWS = [4_000, 8_000, 16_000, 32_000];
const W = 900;
const LANE = 22;

export function GenomeNeighborhood({ gene, dataset }: { gene: Gene; dataset: Dataset }) {
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<Gene | null>(null);
  const half = WINDOWS[zoom];
  const win = useMemo(() => neighborhood(dataset.genes, gene, half), [dataset, gene, half]);
  const lanes = useMemo(() => packLanes(win.genes), [win]);
  const plusLanes = Math.max(1, ...win.genes.filter((g) => g.strand === '+').map((g) => (lanes.get(g.orf) ?? 0) + 1));
  const minusLanes = Math.max(1, ...win.genes.filter((g) => g.strand === '-').map((g) => (lanes.get(g.orf) ?? 0) + 1));
  const axisY = 22 + plusLanes * LANE + 8;
  const H = axisY + 8 + minusLanes * LANE + 26;
  const x = (pos: number) => ((pos - win.start) / Math.max(win.end - win.start, 1)) * W;
  const tickStep = half >= 16_000 ? 5_000 : half >= 8_000 ? 2_000 : 1_000;
  const ticks: number[] = [];
  for (let t = Math.ceil(win.start / tickStep) * tickStep; t <= win.end; t += tickStep) ticks.push(t);
  const shown = hover ?? gene;

  return (
    <div className="nbhd">
      <div className="structure-toolbar">
        <span className="dim mono" style={{ fontSize: 12.5 }}>
          {fmtCoord(win.start)} – {fmtCoord(win.end)} · {win.genes.length} genes
        </span>
        <div className="structure-actions">
          <button type="button" className="btn btn-sm" onClick={() => setZoom((z) => Math.max(0, z - 1))} disabled={zoom === 0} aria-label="Zoom in">
            <ZoomIn size={13} /> Zoom in
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setZoom((z) => Math.min(WINDOWS.length - 1, z + 1))} disabled={zoom === WINDOWS.length - 1} aria-label="Zoom out">
            <ZoomOut size={13} /> Zoom out
          </button>
          <a className="btn btn-sm" href={ncbiRegionUrl(win.start, win.end)} target="_blank" rel="noopener noreferrer">
            Open in NCBI <ExternalLink size={12} />
          </a>
        </div>
      </div>
      <div className="nbhd-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} className="nbhd-svg" role="img" aria-label={`Genes around ${gene.name}`} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={axisY - 4} y2={axisY + 4} className="fm-axis" />
              <text x={x(t)} y={H - 8} textAnchor="middle" className="fm-tick">{(t / 1000).toLocaleString()} kb</text>
            </g>
          ))}
          <line x1={0} x2={W} y1={axisY} y2={axisY} className="fm-axis" />
          <text x={4} y={14} className="fm-tick">+ strand</text>
          <text x={4} y={H - 24} className="fm-tick">− strand</text>
          {win.genes.map((g) => {
            const lane = lanes.get(g.orf) ?? 0;
            const y = g.strand === '+' ? axisY - 14 - lane * LANE : axisY + 14 + lane * LANE;
            const x1 = Math.max(x(g.start), -12);
            const x2 = Math.min(x(g.end), W + 12);
            const current = g.orf === gene.orf;
            const showLabel = x2 - x1 > 34;
            return (
              <a key={g.orf} href={href(`gene/${g.orf}`)} aria-label={`${g.name} ${g.orf}`}>
                <g className={`nbhd-gene${current ? ' on' : ''}`} onMouseEnter={() => setHover(g)} onFocus={() => setHover(g)}>
                  <path d={geneArrowPath(x1, x2, y, 14, g.strand)} fill={category(g.category).color} />
                  {showLabel ? (
                    <text x={(x1 + x2) / 2} y={y + 3.5} textAnchor="middle" className="nbhd-label">
                      {g.name.length * 6.8 > x2 - x1 - 8 ? g.orf.replace(/^Rv/, '') : g.name}
                    </text>
                  ) : null}
                </g>
              </a>
            );
          })}
        </svg>
      </div>
      <p className="fm-readout dim">
        <strong>{shown.name}</strong> <span className="mono">{shown.orf}</span> · {fmtCoord(shown.start)}–{fmtCoord(shown.end)} ({shown.strand}) ·{' '}
        {shown.annotation}
      </p>
      <p className="panel-note">
        Coordinates, strands and products from the H37Rv reference annotation (
        <a href={ncbiRegionUrl(win.start, win.end)} target="_blank" rel="noreferrer noopener">
          NCBI RefSeq NC_000962.3
        </a>
        ), as published by the{' '}
        <a href="https://orca2.tamu.edu/U19/" target="_blank" rel="noreferrer noopener">
          TB Genome Portal
        </a>
        . Colour is the functional category; click a gene to open it.
      </p>
    </div>
  );
}
