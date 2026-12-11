// UniProtKB entry for a gene, reduced to what the gene page shows: function,
// catalytic activity, location, GO terms, sequence features and structures.

import { normalizeUniprot } from './external';

const UNIPROT_ENTRY = 'https://rest.uniprot.org/uniprotkb';

export type GoAspect = 'F' | 'P' | 'C';

export interface GoTerm {
  id: string;
  aspect: GoAspect;
  term: string;
  /** Evidence code, e.g. IDA, IEA. */
  evidence: string | null;
  experimental: boolean;
}

export interface ProteinFeature {
  type: string;
  start: number;
  end: number;
  description: string;
}

export interface PdbStructure {
  id: string;
  method: string | null;
  resolution: string | null;
  chains: string | null;
}

export interface DomainRef {
  db: 'Pfam' | 'InterPro';
  id: string;
  name: string | null;
}

export interface ProteinSummary {
  accession: string;
  reviewed: boolean;
  name: string | null;
  ecNumbers: string[];
  functionText: string[];
  catalytic: { reaction: string; ec: string | null }[];
  cofactors: string[];
  locations: string[];
  go: GoTerm[];
  features: ProteinFeature[];
  pdb: PdbStructure[];
  domains: DomainRef[];
  length: number | null;
  annotationScore: number | null;
}

/** Evidence codes backed by an experiment rather than inference. */
export const EXPERIMENTAL_EVIDENCE = new Set(['EXP', 'IDA', 'IPI', 'IMP', 'IGI', 'IEP', 'HTP', 'HDA', 'HMP', 'HGI', 'HEP']);

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function props(ref: Json): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of arr(ref.properties)) {
    const key = str(obj(p).key);
    const value = str(obj(p).value);
    if (key && value) out.set(key, value);
  }
  return out;
}

/** Strips UniProt's "(PubMed:123, ...)" evidence tails from free text. */
export function cleanUniprotText(text: string): string {
  return text
    .replace(/\s*\((?:PubMed|ECO):[^)]*\)/g, '')
    .replace(/\s*\{ECO:[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Feature types worth drawing, in track order. */
export const FEATURE_TRACKS: { id: string; label: string; types: string[] }[] = [
  { id: 'domain', label: 'Domains & regions', types: ['Domain', 'Region', 'Repeat', 'Zinc finger', 'Coiled coil', 'Compositional bias', 'Motif', 'DNA binding'] },
  { id: 'site', label: 'Sites', types: ['Active site', 'Binding site', 'Site', 'Metal binding', 'Modified residue', 'Disulfide bond', 'Lipidation', 'Cross-link', 'Glycosylation'] },
  { id: 'topology', label: 'Topology', types: ['Transmembrane', 'Intramembrane', 'Signal', 'Transit peptide', 'Topological domain', 'Propeptide'] },
  { id: 'structure', label: 'Secondary structure', types: ['Helix', 'Beta strand', 'Turn'] },
];

const DRAWN = new Set(FEATURE_TRACKS.flatMap((t) => t.types));

export function parseUniprotEntry(raw: unknown): ProteinSummary | null {
  const entry = obj(raw);
  const accession = str(entry.primaryAccession);
  if (!accession) return null;

  const desc = obj(entry.proteinDescription);
  const rec = obj(desc.recommendedName);
  const sub = obj(arr(desc.submissionNames)[0]);
  const name = str(obj(rec.fullName).value) ?? str(obj(sub.fullName).value);
  const ecNumbers = arr(rec.ecNumbers).map((e) => str(obj(e).value)).filter((e): e is string => Boolean(e));

  const functionText: string[] = [];
  const catalytic: ProteinSummary['catalytic'] = [];
  const cofactors: string[] = [];
  const locations: string[] = [];
  for (const c of arr(entry.comments)) {
    const comment = obj(c);
    switch (comment.commentType) {
      case 'FUNCTION':
        for (const t of arr(comment.texts)) {
          const value = str(obj(t).value);
          if (value) functionText.push(cleanUniprotText(value));
        }
        break;
      case 'CATALYTIC ACTIVITY': {
        const reaction = obj(comment.reaction);
        const text = str(reaction.name);
        if (text) catalytic.push({ reaction: text, ec: str(reaction.ecNumber) });
        break;
      }
      case 'COFACTOR':
        for (const f of arr(comment.cofactors)) {
          const value = str(obj(f).name);
          if (value && !cofactors.includes(value)) cofactors.push(value);
        }
        break;
      case 'SUBCELLULAR LOCATION':
        for (const l of arr(comment.subcellularLocations)) {
          const value = str(obj(obj(l).location).value);
          if (value && !locations.includes(value)) locations.push(value);
        }
        break;
      default:
        break;
    }
  }

  const go: GoTerm[] = [];
  const pdb: PdbStructure[] = [];
  const domains: DomainRef[] = [];
  for (const r of arr(entry.uniProtKBCrossReferences)) {
    const ref = obj(r);
    const id = str(ref.id);
    if (!id) continue;
    const p = props(ref);
    if (ref.database === 'GO') {
      const raw = p.get('GoTerm') ?? '';
      const m = /^([FPC]):(.*)$/.exec(raw);
      if (!m) continue;
      const evidence = p.get('GoEvidenceType')?.split(':')[0] ?? null;
      go.push({ id, aspect: m[1] as GoAspect, term: m[2].trim(), evidence, experimental: Boolean(evidence && EXPERIMENTAL_EVIDENCE.has(evidence)) });
    } else if (ref.database === 'PDB') {
      pdb.push({ id: id.toUpperCase(), method: p.get('Method') ?? null, resolution: p.get('Resolution') ?? null, chains: p.get('Chains') ?? null });
    } else if (ref.database === 'Pfam' || ref.database === 'InterPro') {
      domains.push({ db: ref.database, id, name: p.get('EntryName') ?? null });
    }
  }
  go.sort((a, b) => Number(b.experimental) - Number(a.experimental) || a.term.localeCompare(b.term));
  pdb.sort((a, b) => resolutionValue(a.resolution) - resolutionValue(b.resolution) || a.id.localeCompare(b.id));

  const features: ProteinFeature[] = [];
  for (const f of arr(entry.features)) {
    const feature = obj(f);
    const type = str(feature.type);
    if (!type || !DRAWN.has(type)) continue;
    const loc = obj(feature.location);
    const start = num(obj(loc.start).value);
    const end = num(obj(loc.end).value);
    if (start === null || end === null) continue;
    features.push({ type, start, end: Math.max(start, end), description: str(feature.description) ?? '' });
  }

  const reviewed = /reviewed/i.test(String(entry.entryType ?? '')) && !/unreviewed/i.test(String(entry.entryType ?? ''));

  return {
    accession,
    reviewed,
    name,
    ecNumbers,
    functionText,
    catalytic,
    cofactors,
    locations,
    go,
    features,
    pdb,
    domains,
    length: num(obj(entry.sequence).length),
    annotationScore: num(entry.annotationScore),
  };
}

function resolutionValue(value: string | null): number {
  const n = value ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(n) ? n : 99;
}

export function goTermsByAspect(go: readonly GoTerm[]): Record<GoAspect, GoTerm[]> {
  const out: Record<GoAspect, GoTerm[]> = { F: [], P: [], C: [] };
  for (const term of go) out[term.aspect].push(term);
  return out;
}

export function quickGoUrl(id: string): string {
  return `https://www.ebi.ac.uk/QuickGO/term/${encodeURIComponent(id)}`;
}

export function rcsbEntryUrl(id: string): string {
  return `https://www.rcsb.org/structure/${encodeURIComponent(id.toUpperCase())}`;
}

/** PDBe's static render of the deposited chains (200 px square). */
export function pdbImageUrl(id: string): string {
  return `https://www.ebi.ac.uk/pdbe/static/entry/${encodeURIComponent(id.toLowerCase())}_deposited_chain_front_image-200x200.png`;
}

export function interproUrl(ref: DomainRef): string {
  return ref.db === 'Pfam'
    ? `https://www.ebi.ac.uk/interpro/entry/pfam/${encodeURIComponent(ref.id)}/`
    : `https://www.ebi.ac.uk/interpro/entry/InterPro/${encodeURIComponent(ref.id)}/`;
}

const cache = new Map<string, Promise<ProteinSummary | null>>();

export function fetchProteinSummary(accession: string | null | undefined): Promise<ProteinSummary | null> {
  const acc = normalizeUniprot(accession);
  if (!acc) return Promise.resolve(null);
  let request = cache.get(acc);
  if (!request) {
    request = fetch(`${UNIPROT_ENTRY}/${encodeURIComponent(acc)}.json`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`UniProt HTTP ${res.status}`);
        return parseUniprotEntry(await res.json());
      })
      .catch((error: unknown) => {
        cache.delete(acc);
        throw error;
      });
    cache.set(acc, request);
  }
  return request;
}
