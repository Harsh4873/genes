// AlphaFold DB prediction lookup (EMBL-EBI public API).
import { normalizeUniprot } from './external';

export interface AlphaFoldModel {
  entryId: string;
  version: number | null;
  pdbUrl: string;
  cifUrl: string | null;
  paeImageUrl: string | null;
  meanPlddt: number | null;
  fractions: { veryHigh: number; confident: number; low: number; veryLow: number } | null;
  created: string | null;
  pageUrl: string;
}

const API = 'https://alphafold.ebi.ac.uk/api/prediction';
const FILES = /^https:\/\/alphafold\.ebi\.ac\.uk\/files\//;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fileUrl = (v: unknown): string | null => (typeof v === 'string' && FILES.test(v) ? v : null);

/** pLDDT bands as AlphaFold DB colours them. */
export const PLDDT_BANDS = [
  { min: 90, label: 'Very high (pLDDT > 90)', color: '#0053d6' },
  { min: 70, label: 'Confident (90 > pLDDT > 70)', color: '#65cbf3' },
  { min: 50, label: 'Low (70 > pLDDT > 50)', color: '#ffdb13' },
  { min: -Infinity, label: 'Very low (pLDDT < 50)', color: '#ff7d45' },
] as const;

export function plddtColor(score: number): string {
  return (PLDDT_BANDS.find((b) => score > b.min) ?? PLDDT_BANDS[PLDDT_BANDS.length - 1]).color;
}

export function alphaFoldPageUrl(accession: string): string {
  return `https://alphafold.ebi.ac.uk/entry/${encodeURIComponent(accession)}`;
}

/** Picks the canonical full-length model from the API's list and keeps only https file links. */
export function parseAlphaFoldPrediction(raw: unknown, accession: string): AlphaFoldModel | null {
  const list = Array.isArray(raw) ? raw : [];
  const rows = list.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object');
  const row =
    rows.find((r) => r.uniprotAccession === accession && /-F1$/.test(String(r.entryId ?? r.modelEntityId ?? ''))) ??
    rows.find((r) => r.uniprotAccession === accession) ??
    rows[0];
  if (!row) return null;
  const pdbUrl = fileUrl(row.pdbUrl);
  if (!pdbUrl) return null;
  const veryHigh = num(row.fractionPlddtVeryHigh);
  const confident = num(row.fractionPlddtConfident);
  const low = num(row.fractionPlddtLow);
  const veryLow = num(row.fractionPlddtVeryLow);
  return {
    entryId: String(row.entryId ?? row.modelEntityId ?? `AF-${accession}-F1`),
    version: num(row.latestVersion),
    pdbUrl,
    cifUrl: fileUrl(row.cifUrl),
    paeImageUrl: fileUrl(row.paeImageUrl),
    meanPlddt: num(row.globalMetricValue),
    fractions:
      veryHigh !== null && confident !== null && low !== null && veryLow !== null ? { veryHigh, confident, low, veryLow } : null,
    created: typeof row.modelCreatedDate === 'string' ? row.modelCreatedDate.slice(0, 10) : null,
    pageUrl: alphaFoldPageUrl(accession),
  };
}

const cache = new Map<string, Promise<AlphaFoldModel | null>>();

export function fetchAlphaFold(accession: string | null | undefined): Promise<AlphaFoldModel | null> {
  const acc = normalizeUniprot(accession);
  if (!acc) return Promise.resolve(null);
  let request = cache.get(acc);
  if (!request) {
    request = fetch(`${API}/${encodeURIComponent(acc)}`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`AlphaFold HTTP ${res.status}`);
        return parseAlphaFoldPrediction(await res.json(), acc);
      })
      .catch((error: unknown) => {
        cache.delete(acc);
        throw error;
      });
    cache.set(acc, request);
  }
  return request;
}
