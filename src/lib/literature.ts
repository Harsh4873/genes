// Literature for one or more genes, from public sources the browser can call
// directly.
//
// Europe PMC remains the ranked paper list (it already includes PubMed and PMC
// records, and its REST API is CORS-open). UniProt curated citations are merged
// in without displacing that ranking. OpenAlex adds one works search per
// committed query; a failure there is ignored. Outbound chips cover PubMed,
// PMC, UniProt, Mycobrowser and the TB Genome Portal so a user can keep going
// when the in-page list is the wrong slice.
//
// The hard part is not fetching, it is asking a question that means "papers
// about this gene". A bare identifier search matches every reference list that
// happens to cite a paper naming the gene, so relA returns ten thousand hits
// of which almost none are about relA. Scoping the identifiers to title and
// abstract fixes that (relA: 10,390 -> 214), at the cost of missing genes that
// are only ever named in a methods table or a supplementary file. So the
// scoped query is the default and the unscoped one is the fallback, used only
// when scoping found nothing at all.
//
// Several genes are OR'd. Keyword tokens are AND'd. Both sit under the organism
// clause. Keyword tokens are quoted only inside the Europe PMC query.

import type { Gene } from './types';
import { normalizeUniprot, uniprotHref, uniprotRecordUrl } from './external';
import { portalGenePage } from './portalPlots';

const EUROPE_PMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const UNIPROT_REST = 'https://rest.uniprot.org/uniprotkb';
const OPENALEX = 'https://api.openalex.org/works';

/** A hand-edited URL cannot fan out into dozens of UniProt calls. */
export const MAX_LITERATURE_GENES = 12;
const UNIPROT_CONCURRENCY = 3;

export type QueryScope = 'title-abstract' | 'full-text';
export type LiteratureSort = 'cited' | 'date' | 'relevance';
export type LiteratureOrigin = 'europepmc' | 'uniprot' | 'openalex';

export interface Paper {
  id: string;
  source: string;
  pmid: string | null;
  pmcid: string | null;
  doi: string | null;
  title: string;
  authors: string | null;
  journal: string | null;
  year: string | null;
  citedBy: number | null;
  isPreprint: boolean;
  isOpenAccess: boolean;
  /** Best landing page: DOI, then PubMed, then PMC, then Europe PMC / UniProt. */
  url: string;
  pubmedUrl: string | null;
  pmcUrl: string | null;
  doiUrl: string | null;
  europepmcUrl: string | null;
  origins: LiteratureOrigin[];
  /** Plain-text abstract when the source returns one. */
  abstract?: string | null;
  /** Author keywords and MeSH headings, deduplicated. */
  keywords?: string[];
  isReview?: boolean;
}

export interface GeneLiterature {
  count: number;
  papers: Paper[];
  /** Which query produced these results, so the UI can say so. */
  scope: QueryScope;
  sort: LiteratureSort;
  extraTerms: string;
  backends: LiteratureOrigin[];
  /** Set when Europe PMC failed and the list comes from the other sources only. */
  notice?: string;
}

export interface LiteratureOptions {
  limit?: number;
  signal?: AbortSignal;
  extraTerms?: string;
  sort?: LiteratureSort;
}

export interface LiteratureSets {
  combined: GeneLiterature;
  gene: GeneLiterature;
  terms: GeneLiterature;
}

export interface ElsewhereLink {
  id: string;
  label: string;
  href: string;
}

/** Split on whitespace. Commas are not separators and quotes are not syntax. */
export function keywordTokens(raw: string): string[] {
  return raw.trim().split(/\s+/).filter(Boolean);
}

function quote(value: string): string {
  return `"${value.replace(/"/g, ' ').trim()}"`;
}

function extraClause(extraTerms: string, scope: QueryScope): string {
  const tokens = keywordTokens(extraTerms);
  if (!tokens.length) return '';
  const field = scope === 'title-abstract' ? 'TITLE_ABS:' : '';
  return tokens.map((token) => `${field}${quote(token)}`).join(' AND ');
}

function geneIdentifiers(gene: Gene): string[] {
  const names = [gene.orf];
  if (gene.gene && gene.gene.toLowerCase() !== gene.orf.toLowerCase()) names.push(gene.gene);
  const accession = normalizeUniprot(gene.uniprot);
  if (accession) names.push(accession);
  return names;
}

function identifierClause(gene: Gene, scope: QueryScope): string {
  const field = scope === 'title-abstract' ? 'TITLE_ABS:' : '';
  return geneIdentifiers(gene).map((name) => `${field}${quote(name)}`).join(' OR ');
}

/**
 * Selected genes OR'd, keyword tokens AND'd, plus the organism clause.
 * One gene matches `geneQuery` exactly.
 */
export function genesQuery(genes: readonly Gene[], scope: QueryScope = 'title-abstract', extraTerms = ''): string {
  const organism = '(tuberculosis OR mycobacterium)';
  const clauses = genes.map((gene) => `(${identifierClause(gene, scope)})`);
  let query = organism;
  if (clauses.length === 1) query = `${clauses[0]} AND ${organism}`;
  else if (clauses.length > 1) query = `(${clauses.join(' OR ')}) AND ${organism}`;
  const extra = extraClause(extraTerms, scope);
  if (extra) query += ` AND ${extra}`;
  return query;
}

/**
 * The identifiers this gene is known by, paired with the organism so a locus
 * tag that collides with another species' gene symbol does not drag in its
 * literature. Extra tokens (rifampin, essential, …) are ANDed on.
 */
export function geneQuery(gene: Gene, scope: QueryScope = 'title-abstract', extraTerms = ''): string {
  return genesQuery([gene], scope, extraTerms);
}

export function termQuery(term: string, scope: QueryScope = 'title-abstract'): string {
  const extra = extraClause(term, scope);
  return extra ? `${extra} AND (tuberculosis OR mycobacterium)` : '(tuberculosis OR mycobacterium)';
}

function europePmcSort(sort: LiteratureSort): string | undefined {
  if (sort === 'cited') return 'CITED desc';
  if (sort === 'date') return 'P_PDATE_D desc';
  return undefined;
}

function europePmcUrl(query: string, pageSize: number, sort: LiteratureSort): string {
  const params = new URLSearchParams({
    query,
    format: 'json',
    resultType: 'core',
    pageSize: String(pageSize),
  });
  const sortValue = europePmcSort(sort);
  if (sortValue) params.set('sort', sortValue);
  return `${EUROPE_PMC}?${params.toString()}`;
}

export function pubmedUrlFor(pmid: string): string {
  return `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`;
}

export function pmcUrlFor(pmcid: string): string {
  return `https://www.ncbi.nlm.nih.gov/pmc/articles/${encodeURIComponent(pmcid)}/`;
}

export function doiUrlFor(doi: string): string {
  return `https://doi.org/${doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`;
}

function europePmcArticleUrl(source: string, id: string): string {
  return `https://europepmc.org/article/${encodeURIComponent(source)}/${encodeURIComponent(id)}`;
}

function bestUrl(paper: Pick<Paper, 'doiUrl' | 'pubmedUrl' | 'pmcUrl' | 'europepmcUrl' | 'url'>): string {
  return paper.doiUrl ?? paper.pubmedUrl ?? paper.pmcUrl ?? paper.europepmcUrl ?? paper.url;
}

interface RawResult {
  id?: string;
  source?: string;
  pmid?: string;
  pmcid?: string;
  doi?: string;
  title?: string;
  authorString?: string;
  journalTitle?: string;
  bookOrReportDetails?: { publisher?: string };
  pubYear?: string;
  citedByCount?: number;
  pubType?: string;
  isOpenAccess?: string;
  abstractText?: string;
  keywordList?: { keyword?: string[] };
  meshHeadingList?: { meshHeading?: { descriptorName?: string }[] };
  pubTypeList?: { pubType?: string[] };
}

/** Europe PMC abstracts carry light HTML (<h4>, <i>, <sup>); keep the words only. */
export function plainAbstract(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value
    .replace(/<\/?(h\d|p|br)[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

function rawKeywords(raw: RawResult): string[] {
  const out: string[] = [];
  const add = (value: string | undefined) => {
    const v = value?.replace(/\s+/g, ' ').trim();
    if (v && v.length <= 60 && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  };
  for (const k of raw.keywordList?.keyword ?? []) add(k);
  for (const m of raw.meshHeadingList?.meshHeading ?? []) add(m.descriptorName);
  return out.slice(0, 12);
}

export function toPaper(raw: RawResult, origin: LiteratureOrigin = 'europepmc'): Paper | null {
  const title = (raw.title ?? '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  if (!title) return null;
  const id = raw.id ?? raw.pmid ?? raw.pmcid ?? raw.doi ?? title;
  const source = raw.source ?? (origin === 'uniprot' ? 'UNIPROT' : 'MED');
  const pmid = raw.pmid?.trim() || null;
  const pmcid = raw.pmcid?.trim() || null;
  const doi = raw.doi?.trim() || null;
  const europepmcUrl = origin === 'europepmc' ? europePmcArticleUrl(source, id) : null;
  const paper: Paper = {
    id,
    source,
    pmid,
    pmcid,
    doi,
    title,
    authors: raw.authorString?.replace(/\s+/g, ' ').trim() || null,
    journal: raw.journalTitle?.trim() || raw.bookOrReportDetails?.publisher?.trim() || null,
    year: raw.pubYear ?? null,
    citedBy: typeof raw.citedByCount === 'number' ? raw.citedByCount : null,
    isPreprint: /preprint/i.test(raw.pubType ?? '') || source === 'PPR',
    isOpenAccess: raw.isOpenAccess === 'Y',
    abstract: plainAbstract(raw.abstractText),
    keywords: rawKeywords(raw),
    isReview: /review/i.test([raw.pubType ?? '', ...(raw.pubTypeList?.pubType ?? [])].join(' ')),
    url: '',
    pubmedUrl: pmid ? pubmedUrlFor(pmid) : null,
    pmcUrl: pmcid ? pmcUrlFor(pmcid) : null,
    doiUrl: doi ? doiUrlFor(doi) : null,
    europepmcUrl,
    origins: [origin],
  };
  paper.url = bestUrl(paper);
  return paper;
}

function paperKey(paper: Paper): string {
  if (paper.pmid) return `pmid:${paper.pmid}`;
  if (paper.doi) return `doi:${paper.doi.toLowerCase()}`;
  if (paper.pmcid) return `pmc:${paper.pmcid.toLowerCase()}`;
  return `title:${paper.title.toLowerCase()}`;
}

function mergePapers(ranked: Paper[], extra: Paper[]): Paper[] {
  const seen = new Set(ranked.map(paperKey));
  const out = [...ranked];
  for (const paper of extra) {
    const key = paperKey(paper);
    const existing = out.find((row) => paperKey(row) === key);
    if (existing) {
      for (const origin of paper.origins) {
        if (!existing.origins.includes(origin)) existing.origins.push(origin);
      }
      existing.pubmedUrl ??= paper.pubmedUrl;
      existing.pmcUrl ??= paper.pmcUrl;
      existing.doiUrl ??= paper.doiUrl;
      existing.pmid ??= paper.pmid;
      existing.pmcid ??= paper.pmcid;
      existing.doi ??= paper.doi;
      existing.authors ??= paper.authors;
      existing.abstract ??= paper.abstract;
      if (!existing.keywords?.length && paper.keywords?.length) existing.keywords = paper.keywords;
      existing.url = bestUrl(existing);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(paper);
  }
  return out;
}

function copyPaper(paper: Paper): Paper {
  return { ...paper, origins: [...paper.origins], keywords: paper.keywords ? [...paper.keywords] : paper.keywords };
}

function titleMatchesExtra(title: string, extraTerms: string): boolean {
  const tokens = keywordTokens(extraTerms);
  if (!tokens.length) return true;
  const hay = title.toLowerCase();
  return tokens.every((token) => hay.includes(token.toLowerCase()));
}

function backendsFor(papers: Paper[]): LiteratureOrigin[] {
  const backends: LiteratureOrigin[] = ['europepmc'];
  if (papers.some((paper) => paper.origins.includes('uniprot'))) backends.push('uniprot');
  if (papers.some((paper) => paper.origins.includes('openalex'))) backends.push('openalex');
  return backends;
}

function finish(
  ranked: { count: number; papers: Paper[]; scope: QueryScope },
  extras: Paper[],
  sort: LiteratureSort,
  extraTerms: string,
): GeneLiterature {
  const papers = mergePapers(ranked.papers, extras);
  return {
    count: ranked.count,
    papers,
    scope: ranked.scope,
    sort,
    extraTerms,
    backends: backendsFor(papers),
  };
}

interface UniProtCitation {
  citationType?: string;
  title?: string;
  publicationDate?: string;
  journal?: string;
  authors?: string[];
  citationCrossReferences?: { database?: string; id?: string }[];
}

async function uniprotPapers(accession: string, extraTerms: string, signal?: AbortSignal): Promise<Paper[]> {
  const res = await fetch(`${UNIPROT_REST}/${encodeURIComponent(accession)}?format=json`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`UniProt returned HTTP ${res.status}.`);
  const body = (await res.json()) as { references?: { citation?: UniProtCitation }[] };
  const papers: Paper[] = [];
  for (const row of body.references ?? []) {
    const citation = row.citation;
    if (!citation?.title) continue;
    const xrefs = citation.citationCrossReferences ?? [];
    const pmid = xrefs.find((x) => x.database === 'PubMed')?.id ?? null;
    const doi = xrefs.find((x) => x.database === 'DOI')?.id ?? null;
    if (!pmid && !doi) continue;
    if (!titleMatchesExtra(citation.title, extraTerms)) continue;
    const year = citation.publicationDate?.match(/\d{4}/)?.[0] ?? null;
    const paper = toPaper(
      {
        id: pmid ?? doi ?? citation.title,
        source: 'UNIPROT',
        pmid: pmid ?? undefined,
        doi: doi ?? undefined,
        title: citation.title,
        authorString: citation.authors?.join(', '),
        journalTitle: citation.journal,
        pubYear: year ?? undefined,
        pubType: citation.citationType,
      },
      'uniprot',
    );
    if (paper) papers.push(paper);
  }
  return papers;
}

async function mapPool<T, R>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const run = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  };
  const workers = Math.min(Math.max(concurrency, 0), items.length);
  await Promise.all(Array.from({ length: workers }, () => run()));
  return results;
}

async function uniprotForGenes(genes: readonly Gene[], signal?: AbortSignal): Promise<Paper[]> {
  const accessions: string[] = [];
  for (const gene of genes) {
    const accession = normalizeUniprot(gene.uniprot);
    if (accession && !accessions.includes(accession)) accessions.push(accession);
  }
  const groups = await mapPool(accessions, UNIPROT_CONCURRENCY, async (accession) => {
    try {
      return await uniprotPapers(accession, '', signal);
    } catch {
      return [];
    }
  });
  return groups.flat();
}

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  cited_by_count?: number | null;
  authorships?: { author?: { display_name?: string | null } | null }[] | null;
  primary_location?: { source?: { display_name?: string | null } | null } | null;
  open_access?: { is_oa?: boolean | null } | null;
  ids?: { pmid?: string | null; pmcid?: string | null; doi?: string | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
}

/** Rebuild an OpenAlex abstract. A missing index is an empty string, and the title is then the whole text. */
export function abstractFromInvertedIndex(index: unknown): string {
  if (!index || typeof index !== 'object') return '';
  const slots: string[] = [];
  for (const [word, positions] of Object.entries(index as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos !== 'number' || !Number.isInteger(pos) || pos < 0) continue;
      slots[pos] = word;
    }
  }
  const words: string[] = [];
  for (let i = 0; i < slots.length; i += 1) {
    if (slots[i]) words.push(slots[i]);
  }
  return words.join(' ');
}

function bareDoi(value: string | null | undefined): string | null {
  if (!value) return null;
  const bare = value.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  return bare || null;
}

function barePmid(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/(\d+)\s*$/);
  return match?.[1] ?? null;
}

function barePmcid(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/PMC\d+/i);
  return match ? match[0].toUpperCase() : null;
}

function openAlexSearchText(genes: readonly Gene[], tokens: readonly string[]): string {
  const parts: string[] = [];
  for (const gene of genes) {
    parts.push(gene.orf);
    if (gene.gene && gene.gene.toLowerCase() !== gene.orf.toLowerCase()) parts.push(gene.gene);
  }
  parts.push(...tokens, 'tuberculosis');
  return parts.join(' ');
}

function matchesQuery(haystack: string, genes: readonly Gene[], tokens: readonly string[]): boolean {
  const hay = haystack.toLowerCase();
  if (genes.length) {
    const named = genes.some((gene) => geneIdentifiers(gene).some((name) => hay.includes(name.toLowerCase())));
    if (!named) return false;
  }
  return tokens.every((token) => hay.includes(token.toLowerCase()));
}

function openAlexPaper(work: OpenAlexWork, genes: readonly Gene[], tokens: readonly string[]): Paper | null {
  const title = (work.title ?? '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  if (!title) return null;
  const abstract = abstractFromInvertedIndex(work.abstract_inverted_index);
  const hay = abstract ? `${title} ${abstract}` : title;
  if (!matchesQuery(hay, genes, tokens)) return null;
  const pmid = barePmid(work.ids?.pmid);
  const pmcid = barePmcid(work.ids?.pmcid);
  const doi = bareDoi(work.doi) ?? bareDoi(work.ids?.doi);
  const authors = (work.authorships ?? [])
    .map((row) => row.author?.display_name?.replace(/\s+/g, ' ').trim())
    .filter((name): name is string => Boolean(name));
  const paper = toPaper(
    {
      id: pmid ?? doi ?? pmcid ?? work.id ?? title,
      source: 'OPENALEX',
      pmid: pmid ?? undefined,
      pmcid: pmcid ?? undefined,
      doi: doi ?? undefined,
      title,
      authorString: authors.length ? authors.join(', ') : undefined,
      journalTitle: work.primary_location?.source?.display_name ?? undefined,
      pubYear: typeof work.publication_year === 'number' ? String(work.publication_year) : undefined,
      citedByCount: typeof work.cited_by_count === 'number' ? work.cited_by_count : undefined,
      isOpenAccess: work.open_access?.is_oa ? 'Y' : undefined,
      abstractText: abstract || undefined,
    },
    'openalex',
  );
  if (paper && !paper.url && work.id) paper.url = work.id;
  return paper;
}

async function openAlexPapers(genes: readonly Gene[], tokens: readonly string[], signal?: AbortSignal): Promise<Paper[]> {
  try {
    const params = new URLSearchParams({
      search: openAlexSearchText(genes, tokens),
      'per-page': '25',
      select: 'id,doi,title,publication_year,cited_by_count,authorships,primary_location,open_access,ids,abstract_inverted_index',
    });
    const res = await fetch(`${OPENALEX}?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { results?: unknown };
    const works = Array.isArray(body.results) ? body.results : [];
    const papers: Paper[] = [];
    for (const work of works) {
      if (!work || typeof work !== 'object') continue;
      const paper = openAlexPaper(work as OpenAlexWork, genes, tokens);
      if (paper) papers.push(paper);
    }
    return papers;
  } catch {
    // Non-OK, 429, and CORS failures are ignored. Europe PMC stays the list.
    return [];
  }
}

async function searchEuropePmc(
  query: string,
  pageSize: number,
  sort: LiteratureSort,
  signal?: AbortSignal,
): Promise<{ count: number; papers: Paper[] }> {
  const url = europePmcUrl(query, pageSize, sort);
  let res = await fetch(url, { signal });
  if (res.status >= 500) {
    // Europe PMC sheds load with brief 5xx bursts; one polite retry covers most of them.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    res = await fetch(url, { signal });
  }
  if (!res.ok) throw new Error(`Europe PMC returned HTTP ${res.status}.`);
  const body = (await res.json()) as { hitCount?: number; resultList?: { result?: RawResult[] } };
  const papers = (body.resultList?.result ?? []).map((raw) => toPaper(raw, 'europepmc')).filter((p): p is Paper => p !== null);
  return { count: typeof body.hitCount === 'number' ? body.hitCount : papers.length, papers };
}

async function searchScoped(
  queryFor: (scope: QueryScope) => string,
  limit: number,
  sort: LiteratureSort,
  signal?: AbortSignal,
): Promise<{ count: number; papers: Paper[]; scope: QueryScope }> {
  const scoped = await searchEuropePmc(queryFor('title-abstract'), limit, sort, signal);
  if (scoped.count > 0) return { ...scoped, scope: 'title-abstract' };
  const wide = await searchEuropePmc(queryFor('full-text'), limit, sort, signal);
  return { ...wide, scope: 'full-text' };
}

function emptyLiterature(sort: LiteratureSort): GeneLiterature {
  return {
    count: 0,
    papers: [],
    scope: 'title-abstract',
    sort,
    extraTerms: '',
    backends: ['europepmc'],
  };
}

/**
 * One committed search. Europe PMC is ranked and counted. UniProt is fetched
 * once per accession. OpenAlex is one request, appended after that ranking.
 */
export async function literatureSearch(
  genes: readonly Gene[],
  extraTerms = '',
  options: LiteratureOptions = {},
): Promise<GeneLiterature> {
  const capped = genes.slice(0, MAX_LITERATURE_GENES);
  const tokens = keywordTokens(extraTerms);
  const term = tokens.join(' ');
  const sort = options.sort ?? (tokens.length ? 'relevance' : 'cited');
  if (!capped.length && !tokens.length) return emptyLiterature(sort);
  const limit = options.limit ?? 25;
  const signal = options.signal;
  const hasGenes = capped.length > 0;
  const [epmcResult, uniprotAll, alex] = await Promise.all([
    searchScoped(
      (scope) => (hasGenes ? genesQuery(capped, scope, term) : termQuery(term, scope)),
      limit,
      sort,
      signal,
    ).then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
    hasGenes ? uniprotForGenes(capped, signal) : Promise.resolve([] as Paper[]),
    openAlexPapers(capped, tokens, signal),
  ]);
  const uniprot = term ? uniprotAll.filter((paper) => titleMatchesExtra(paper.title, term)) : uniprotAll;
  if (epmcResult.ok) return finish(epmcResult.value, [...uniprot, ...alex], sort, term);
  if (signal?.aborted || !(uniprot.length + alex.length)) throw epmcResult.error;
  const fallback = finish({ count: 0, papers: [], scope: 'title-abstract' }, [...uniprot, ...alex], sort, term);
  return {
    ...fallback,
    count: fallback.papers.length,
    notice: 'Europe PMC is not answering right now, so this list comes from UniProt and OpenAlex only.',
  };
}

/**
 * Genes plus keywords need three Europe PMC queries. UniProt is fetched once
 * and reused: combined keeps the title filter, gene-only does not. OpenAlex
 * runs once, on the combined query.
 */
export async function literatureSets(
  genes: readonly Gene[],
  extraTerms = '',
  options: LiteratureOptions = {},
): Promise<{ single: GeneLiterature | null; sets: LiteratureSets | null }> {
  const capped = genes.slice(0, MAX_LITERATURE_GENES);
  const tokens = keywordTokens(extraTerms);
  const term = tokens.join(' ');
  const hasGenes = capped.length > 0;
  const hasTerms = tokens.length > 0;
  if (!hasGenes && !hasTerms) return { single: null, sets: null };
  const sort = options.sort ?? (hasTerms ? 'relevance' : 'cited');
  const limit = options.limit ?? 25;
  const signal = options.signal;
  if (!(hasGenes && hasTerms)) {
    return { single: await literatureSearch(capped, term, { ...options, limit, sort, signal }), sets: null };
  }
  const [combinedEpmc, genesEpmc, termsEpmc, uniprotAll, alex] = await Promise.all([
    searchScoped((scope) => genesQuery(capped, scope, term), limit, sort, signal),
    searchScoped((scope) => genesQuery(capped, scope), limit, sort, signal),
    searchScoped((scope) => termQuery(term, scope), limit, sort, signal),
    uniprotForGenes(capped, signal),
    openAlexPapers(capped, tokens, signal),
  ]);
  const geneUniprot = uniprotAll.map(copyPaper);
  const combinedUniprot = geneUniprot.filter((paper) => titleMatchesExtra(paper.title, term)).map(copyPaper);
  return {
    single: null,
    sets: {
      combined: finish(combinedEpmc, [...combinedUniprot, ...alex], sort, term),
      gene: finish(genesEpmc, geneUniprot, sort, ''),
      terms: finish(termsEpmc, [], sort, term),
    },
  };
}

/** Hit count only. Used for the ranking, where the papers themselves are not needed. */
export async function literatureCount(gene: Gene, signal?: AbortSignal): Promise<number> {
  const { count } = await searchEuropePmc(geneQuery(gene, 'title-abstract'), 1, 'cited', signal);
  return count;
}

/**
 * Papers for one gene. Widens from title/abstract to full text only when the
 * precise query found nothing, so a rarely-named locus still surfaces its
 * papers instead of reporting an empty literature.
 */
export async function geneLiterature(gene: Gene, options: LiteratureOptions = {}): Promise<GeneLiterature> {
  return literatureSearch([gene], options.extraTerms ?? '', options);
}

/** Organism-scoped papers for a term that is not a catalog gene (`essential`). */
export async function termLiterature(term: string, options: LiteratureOptions = {}): Promise<GeneLiterature> {
  return literatureSearch([], term, options);
}

function isGeneList(value: Gene | readonly Gene[]): value is readonly Gene[] {
  return Array.isArray(value);
}

function asGenes(gene: Gene | readonly Gene[] | null): Gene[] {
  if (!gene) return [];
  if (isGeneList(gene)) return [...gene];
  return [gene];
}

export function literatureElsewhere(gene: Gene | readonly Gene[] | null, extraTerms = ''): ElsewhereLink[] {
  const genes = asGenes(gene);
  const term = keywordTokens(extraTerms).join(' ');
  const names = genes.flatMap((item) => [item.orf, item.gene, item.uniprot].filter((value): value is string => Boolean(value)));
  const pubmedBits = [...names, term, 'Mycobacterium tuberculosis'].filter(Boolean);
  const queryText = pubmedBits.join(' ');
  const pubmed = `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(queryText)}`;
  const pmc = `https://www.ncbi.nlm.nih.gov/pmc/?term=${encodeURIComponent(queryText)}`;
  const epmcQuery = genes.length ? genesQuery(genes, 'title-abstract', term) : termQuery(term);
  const links: ElsewhereLink[] = [
    { id: 'pubmed', label: 'PubMed', href: pubmed },
    { id: 'pmc', label: 'PMC', href: pmc },
    {
      id: 'europepmc',
      label: 'Europe PMC',
      href: `https://europepmc.org/search?query=${encodeURIComponent(epmcQuery)}`,
    },
  ];
  if (genes.length === 1) {
    const only = genes[0];
    const accession = normalizeUniprot(only.uniprot);
    links.push({
      id: 'uniprot',
      label: 'UniProt',
      href: accession ? `${uniprotRecordUrl(accession)}#publications` : uniprotHref(only),
    });
    links.push({
      id: 'mycobrowser',
      label: 'Mycobrowser',
      href: `https://mycobrowser.epfl.ch/genes/${encodeURIComponent(only.orf)}`,
    });
    links.push({ id: 'tbportal', label: 'TB Genome Portal', href: portalGenePage(only.orf) });
  }
  return links.filter((link) => link.href);
}

/**
 * Counts for many genes, a few requests at a time. Europe PMC is a shared
 * public service, so this is deliberately polite rather than fast; genes whose
 * request fails are simply absent from the map rather than recorded as zero,
 * which keeps "not fetched" distinguishable from "nothing published".
 * OpenAlex is not called from here.
 */
export async function literatureCounts(
  genes: Gene[],
  options: { concurrency?: number; signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<Map<string, number>> {
  const { concurrency = 4, signal, onProgress } = options;
  const out = new Map<string, number>();
  let index = 0;
  let done = 0;

  async function worker(): Promise<void> {
    for (;;) {
      if (signal?.aborted) return;
      const i = index++;
      if (i >= genes.length) return;
      const gene = genes[i];
      try {
        out.set(gene.orf, await literatureCount(gene, signal));
      } catch {
        // Leave it unset: absent means unknown, not zero.
      }
      done += 1;
      onProgress?.(done, genes.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, genes.length) }, worker));
  return out;
}
