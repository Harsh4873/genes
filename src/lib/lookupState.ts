import type { CategoryId } from './types';
import { CATEGORIES } from './categories';
import { keywordTokens } from './literature';
import { DEFAULT_PATHWAYS } from './prioritize';

// URL state for GeneLookup. One catalog gene is `gene=`, two or more are
// `genes=`, and keywords are `term=`. `q` is ignored so an old mixed bookmark
// does not run a search. Scoring weights stay in code, not the URL.

export interface LookupState {
  /** Catalog ORF ids, in the order they were read. Symbols are not resolved here. */
  genes: string[];
  /** Keyword string. Tokens are split on whitespace when the search runs. */
  term: string;
  pathways: CategoryId[];
  page: number;
}

const CATEGORY_IDS = new Set<string>(CATEGORIES.map((c) => c.id));

export const DEFAULT_LOOKUP_STATE: LookupState = {
  genes: [],
  term: '',
  pathways: [...DEFAULT_PATHWAYS],
  page: 0,
};

function readInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parsePathways(value: string | undefined): CategoryId[] {
  if (value === undefined) return [...DEFAULT_PATHWAYS];
  // An explicit empty value means "no pathway preference", which is different
  // from the parameter being absent.
  if (value === '') return [];
  const out: CategoryId[] = [];
  for (const part of value.split(',')) {
    const id = part.trim();
    if (CATEGORY_IDS.has(id) && !out.includes(id as CategoryId)) out.push(id as CategoryId);
  }
  return out;
}

function samePathways(a: CategoryId[], b: CategoryId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function addGeneIds(out: string[], value: string | undefined): void {
  if (!value) return;
  for (const part of value.split(',')) {
    const id = part.trim();
    if (!id || out.includes(id)) continue;
    out.push(id);
  }
}

/** Union `gene` and `genes` in the order the parameters appear, then token order. */
function readGenes(params: Record<string, string>): string[] {
  const out: string[] = [];
  for (const key of Object.keys(params)) {
    if (key === 'gene' || key === 'genes') addGeneIds(out, params[key]);
  }
  return out;
}

export function parseLookupState(params: Record<string, string>): LookupState {
  return {
    genes: readGenes(params),
    term: keywordTokens(params.term ?? '').join(' '),
    pathways: parsePathways(params.path),
    page: Math.max(0, readInt(params.page, 1, 1, 1000) - 1),
  };
}

export function lookupStatePath(state: LookupState): string {
  const params = new URLSearchParams();
  const genes: string[] = [];
  for (const id of state.genes) {
    const trimmed = id.trim();
    if (!trimmed || genes.includes(trimmed)) continue;
    genes.push(trimmed);
  }
  if (genes.length === 1) params.set('gene', genes[0]);
  else if (genes.length > 1) params.set('genes', genes.join(','));
  const term = keywordTokens(state.term).join(' ');
  if (term) params.set('term', term);
  if (!samePathways(state.pathways, DEFAULT_PATHWAYS)) params.set('path', state.pathways.join(','));
  if (state.page > 0) params.set('page', String(state.page + 1));
  const query = params.toString();
  return query ? `lookup?${query}` : 'lookup';
}
