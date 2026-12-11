// Genomic neighbourhood around a gene, from the local catalog (no network).
import type { Gene } from './types';

export const GENOME_LENGTH = 4_411_532; // H37Rv chromosome (bp)

export interface NeighborWindow {
  start: number;
  end: number;
  genes: Gene[];
}

/** Genes overlapping [centre − half, centre + half], sorted by start. The catalog is sorted by start already. */
export function neighborhood(genes: readonly Gene[], gene: Gene, halfWindow: number): NeighborWindow {
  const centre = Math.round((gene.start + gene.end) / 2);
  const half = Math.max(halfWindow, Math.ceil((gene.end - gene.start) / 2) + 500);
  const start = Math.max(1, centre - half);
  const end = Math.min(GENOME_LENGTH, centre + half);
  const inside = genes.filter((g) => g.end >= start && g.start <= end).sort((a, b) => a.start - b.start || a.end - b.end);
  return { start, end, genes: inside };
}

/** Greedy lane packing so overlapping genes on one strand don't draw on top of each other. */
export function packLanes(genes: readonly Gene[]): Map<string, number> {
  const lanes = new Map<string, number>();
  const ends: Record<'+' | '-', number[]> = { '+': [], '-': [] };
  for (const g of genes) {
    const row = ends[g.strand];
    let lane = row.findIndex((end) => end < g.start);
    if (lane === -1) {
      lane = row.length;
      row.push(g.end);
    } else row[lane] = g.end;
    lanes.set(g.orf, lane);
  }
  return lanes;
}

/** Arrow-shaped gene glyph as an SVG path, pointing along the strand. */
export function geneArrowPath(x1: number, x2: number, y: number, h: number, strand: '+' | '-'): string {
  const w = Math.max(x2 - x1, 1);
  const head = Math.min(10, w * 0.45);
  const top = y - h / 2;
  const bot = y + h / 2;
  if (strand === '+') {
    return `M${x1},${top} H${x2 - head} L${x2},${y} L${x2 - head},${bot} H${x1} Z`;
  }
  return `M${x2},${top} H${x1 + head} L${x1},${y} L${x1 + head},${bot} H${x2} Z`;
}
