import type { KeggBox, KeggIndex, KeggPathway } from './keggParse';
import { isOverviewMap } from './keggParse';

export type { KeggBox, KeggIndex, KeggPathway };

const DATA_URL = `${import.meta.env.BASE_URL}data/kegg.json`;

let loadPromise: Promise<KeggIndex> | null = null;

/** Loads the KEGG index built at deploy time. Rejects when the file was not published. */
export function loadKeggIndex(): Promise<KeggIndex> {
  if (!loadPromise) {
    const request = fetch(DATA_URL)
      .then(async (res) => {
        if (!res.ok) throw new Error(`KEGG index HTTP ${res.status}`);
        const data = (await res.json()) as KeggIndex;
        if (!data || typeof data !== 'object' || !data.pathways || !data.genes) throw new Error('KEGG index is malformed');
        return data;
      })
      .catch((error: unknown) => {
        if (loadPromise === request) loadPromise = null;
        throw error;
      });
    loadPromise = request;
  }
  return loadPromise;
}

export function resetKeggCache(): void {
  loadPromise = null;
}

export interface GenePathway {
  number: string;
  title: string;
  image: string | null;
  boxes: KeggBox[];
  overview: boolean;
  /** Boxes on the map that include this gene. */
  hits: number;
}

/** Pathways for a gene, drawable maps that show the gene first, overview maps last. */
export function genePathways(index: KeggIndex, orf: string): GenePathway[] {
  const numbers = index.genes[orf]?.p ?? [];
  const rows = numbers.map((number): GenePathway => {
    const p: KeggPathway | undefined = index.pathways[number];
    const boxes = p?.b ?? [];
    return {
      number,
      title: p?.t ?? `Pathway ${number}`,
      image: p?.img ?? null,
      boxes,
      overview: isOverviewMap(number),
      hits: boxes.filter((box) => box[4].includes(orf)).length,
    };
  });
  const rank = (row: GenePathway) => (row.overview ? 2 : row.image && row.hits ? 0 : 1);
  return rows.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

/** Distinct ORFs drawn on a pathway map, in first-seen order. */
export function pathwayOrfs(boxes: readonly KeggBox[]): string[] {
  const seen = new Set<string>();
  for (const box of boxes) for (const orf of box[4]) seen.add(orf);
  return [...seen];
}

/** Box position as percentages of the map image, from KGML centre coordinates. */
export function boxStyle(box: KeggBox, naturalWidth: number, naturalHeight: number): {
  left: string;
  top: string;
  width: string;
  height: string;
} {
  const [x, y, w, h] = box;
  const pct = (value: number, total: number) => `${((value / total) * 100).toFixed(3)}%`;
  return {
    left: pct(x - w / 2, naturalWidth),
    top: pct(y - h / 2, naturalHeight),
    width: pct(w, naturalWidth),
    height: pct(h, naturalHeight),
  };
}

const ORF_RE = /^Rv[0-9A-Za-z.]+$/;

/** KEGG's own map page with the gene coloured. */
export function keggMapUrl(number: string, orf?: string): string {
  const highlight = orf && ORF_RE.test(orf) ? `+${orf}` : '';
  return `https://www.kegg.jp/pathway/mtu${number}${highlight}`;
}

export function keggEntryUrl(id: string): string {
  return `https://www.kegg.jp/entry/${encodeURIComponent(id)}`;
}

export function keggGeneUrl(orf: string): string {
  return `https://www.kegg.jp/entry/mtu:${encodeURIComponent(orf)}`;
}
