// STRING protein-network lookup for M. tuberculosis H37Rv (taxon 83332).
export const STRING_SPECIES = 83332;
const API = 'https://string-db.org/api/json';
const ORF_RE = /^Rv[0-9A-Za-z.]+$/;

export interface StringPartner {
  orf: string;
  name: string;
  score: number;
  /** Evidence channels that contributed (combined-score inputs). */
  evidence: string[];
}

export interface StringEdge {
  a: string;
  b: string;
  score: number;
}

export interface StringNetwork {
  orf: string;
  partners: StringPartner[];
  edges: StringEdge[];
}

const CHANNELS: [string, string][] = [
  ['escore', 'Experiments'],
  ['dscore', 'Databases'],
  ['tscore', 'Text mining'],
  ['ascore', 'Co-expression'],
  ['nscore', 'Neighbourhood'],
  ['fscore', 'Gene fusion'],
  ['pscore', 'Co-occurrence'],
];

const orfOf = (id: unknown): string | null => {
  const tail = typeof id === 'string' ? id.replace(/^\d+\./, '') : '';
  return ORF_RE.test(tail) ? tail : null;
};

const row = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function parsePartners(raw: unknown, orf: string): StringPartner[] {
  const out = new Map<string, StringPartner>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = row(item);
    const a = orfOf(r.stringId_A);
    const b = orfOf(r.stringId_B);
    const other = a === orf ? b : b === orf ? a : null;
    const score = typeof r.score === 'number' ? r.score : NaN;
    if (!other || !Number.isFinite(score) || out.has(other)) continue;
    const name = String((a === orf ? r.preferredName_B : r.preferredName_A) ?? other);
    const evidence = CHANNELS.filter(([key]) => typeof r[key] === 'number' && (r[key] as number) >= 0.15).map(([, label]) => label);
    out.set(other, { orf: other, name, score, evidence });
  }
  return [...out.values()].sort((x, y) => y.score - x.score);
}

export function parseEdges(raw: unknown, members: ReadonlySet<string>): StringEdge[] {
  const seen = new Set<string>();
  const edges: StringEdge[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = row(item);
    const a = orfOf(r.stringId_A);
    const b = orfOf(r.stringId_B);
    const score = typeof r.score === 'number' ? r.score : NaN;
    if (!a || !b || a === b || !members.has(a) || !members.has(b) || !Number.isFinite(score)) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ a, b, score });
  }
  return edges;
}

/** Places the query gene in the centre and partners on a circle, strongest first from 12 o'clock. */
export function radialLayout(count: number, cx: number, cy: number, r: number): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(count, 1);
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  });
}

export function stringNetworkUrl(orf: string): string {
  return `https://string-db.org/network/${STRING_SPECIES}.${encodeURIComponent(orf)}`;
}

const cache = new Map<string, Promise<StringNetwork>>();

export function fetchStringNetwork(orf: string, limit = 10): Promise<StringNetwork> {
  if (!ORF_RE.test(orf)) return Promise.resolve({ orf, partners: [], edges: [] });
  const key = `${orf}:${limit}`;
  let request = cache.get(key);
  if (!request) {
    request = (async () => {
      const q = new URLSearchParams({ identifiers: orf, species: String(STRING_SPECIES), limit: String(limit) });
      const res = await fetch(`${API}/interaction_partners?${q}`);
      if (!res.ok) throw new Error(`STRING HTTP ${res.status}`);
      const partners = parsePartners(await res.json(), orf);
      if (!partners.length) return { orf, partners, edges: [] };
      const members = new Set([orf, ...partners.map((p) => p.orf)]);
      let edges: StringEdge[] = partners.map((p) => ({ a: orf, b: p.orf, score: p.score }));
      try {
        const net = new URLSearchParams({ identifiers: [...members].join('\r'), species: String(STRING_SPECIES) });
        const netRes = await fetch(`${API}/network?${net}`);
        if (netRes.ok) {
          const extra = parseEdges(await netRes.json(), members);
          if (extra.length) edges = extra;
        }
      } catch {
        // Partner spokes alone are still useful.
      }
      return { orf, partners, edges };
    })().catch((error: unknown) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, request);
  }
  return request;
}
