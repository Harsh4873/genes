export interface PortalAnnotations {
  TBDB?: string;
  REFSEQ?: string;
  PATRIC?: string;
  TUBERCULIST?: string;
  NCBI?: string;
}

export interface PortalPnps {
  overall?: number;
  L1?: number;
  L2?: number;
  L3?: number;
  L4?: number;
}

/** Per-ORF enrichment scraped from the TB Genome Portal gene page. */
export interface PortalGeneEnrichment {
  annotations?: PortalAnnotations;
  pnps?: PortalPnps;
  underSelection?: boolean;
  omegaPeak?: number;
  omegaLower?: number;
  sequence?: string;
  uniprot?: string;
}

interface PortalEnrichmentFile {
  source: string;
  builtAt: string;
  count: number;
  genes: Record<string, {
    a?: PortalAnnotations;
    p?: PortalPnps;
    u?: boolean;
    op?: number;
    ol?: number;
    s?: string;
    up?: string;
  }>;
}

const DATA_URL = `${import.meta.env.BASE_URL}data/portal-enrichment.json`;

let cache: Map<string, PortalGeneEnrichment> | null = null;
let loadPromise: Promise<Map<string, PortalGeneEnrichment>> | null = null;

function expand(raw: PortalEnrichmentFile['genes'][string]): PortalGeneEnrichment {
  return {
    annotations: raw.a,
    pnps: raw.p,
    underSelection: raw.u,
    omegaPeak: raw.op,
    omegaLower: raw.ol,
    sequence: raw.s,
    uniprot: raw.up,
  };
}

export function resetPortalEnrichmentCache(): void {
  cache = null;
  loadPromise = null;
}

export async function loadPortalEnrichment(): Promise<Map<string, PortalGeneEnrichment>> {
  if (cache) return cache;
  if (!loadPromise) {
    const request = fetch(DATA_URL)
      .then(async (res) => {
        if (!res.ok) throw new Error(`portal enrichment HTTP ${res.status}`);
        const data = (await res.json()) as PortalEnrichmentFile;
        const map = new Map<string, PortalGeneEnrichment>();
        for (const [orf, row] of Object.entries(data.genes ?? {})) map.set(orf, expand(row));
        cache = map;
        return map;
      })
      .catch((error) => {
        if (loadPromise === request) loadPromise = null;
        throw error;
      });
    loadPromise = request;
  }
  return loadPromise;
}

const SOURCE_NAMES: Record<string, string> = {
  TBDB: 'TBDB',
  REFSEQ: 'RefSeq',
  PATRIC: 'PATRIC',
  TUBERCULIST: 'TubercuList',
  NCBI: 'NCBI',
  CATALOG: 'Reference annotation',
};

/** Wording differs between databases without the meaning differing. */
function sameWording(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * What each database says this gene does, with the ones that agree on a single line.
 * Five rows of the same sentence say no more than one row naming five sources.
 */
export function annotationRows(
  enrichment: PortalGeneEnrichment | null | undefined,
  fallbackProduct: string,
): { source: string; value: string }[] {
  const a = enrichment?.annotations;
  const found = [
    { source: 'TBDB', value: a?.TBDB },
    { source: 'REFSEQ', value: a?.REFSEQ },
    { source: 'PATRIC', value: a?.PATRIC },
    { source: 'TUBERCULIST', value: a?.TUBERCULIST },
    { source: 'NCBI', value: a?.NCBI },
  ].filter((row): row is { source: string; value: string } => Boolean(row.value?.trim()));
  if (!found.length) return fallbackProduct ? [{ source: SOURCE_NAMES.CATALOG, value: fallbackProduct }] : [];

  const groups: { sources: string[]; value: string }[] = [];
  for (const row of found) {
    // The longest wording of an agreeing group is the one that says the most.
    const match = groups.find((group) => sameWording(group.value) === sameWording(row.value));
    if (match) {
      match.sources.push(row.source);
      if (row.value.length > match.value.length) match.value = row.value;
    } else groups.push({ sources: [row.source], value: row.value });
  }
  return groups.map((group) => ({
    source: group.sources.map((name) => SOURCE_NAMES[name] ?? name).join(', '),
    value: group.value,
  }));
}

export function formatPnps(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  return value.toFixed(3);
}
