import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, ExternalLink, RefreshCw, X } from 'lucide-react';
import type { Gene } from '../lib/types';
import {
  NO_FILTERS,
  downloadText,
  filterPapers,
  hasFilters,
  highlight,
  highlightTerms,
  toBibtex,
  toRis,
  topKeywords,
  yearBins,
  type PaperFilters,
} from '../lib/paperTools';
import {
  keywordTokens,
  literatureElsewhere,
  ORIGIN_LABEL,
  type GeneLiterature,
  type LiteratureSort,
  type Paper,
} from '../lib/literature';

function Marked({ text, terms }: { text: string; terms: readonly string[] }) {
  return (
    <>
      {highlight(text, terms).map((seg, i) => (seg.hit ? <mark key={i} className="paper-hit">{seg.text}</mark> : <span key={i}>{seg.text}</span>))}
    </>
  );
}

function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** Which live sources answered this search, with each one's own hit count. */
export function LiveSources({ papers }: { papers: GeneLiterature }) {
  if (!papers.sources?.length) return null;
  return (
    <p className="lit-sources">
      <span className="lit-live" aria-hidden />
      Live search{papers.fetchedAt ? ` at ${timeOf(papers.fetchedAt)}` : ''}:
      {papers.sources.map((src) => (
        <span key={src.id} className={`lit-source${src.ok ? '' : ' down'}`} title={src.ok ? undefined : `${ORIGIN_LABEL[src.id]} didn’t answer this search`}>
          {ORIGIN_LABEL[src.id]}
          {src.ok ? (src.count !== null ? ` ${src.count.toLocaleString()}` : '') : ' unavailable'}
        </span>
      ))}
    </p>
  );
}

export function PaperRow({ paper, terms = [], onKeyword }: { paper: Paper; terms?: readonly string[]; onKeyword?: (k: string) => void }) {
  const [open, setOpen] = useState(false);
  const authors = paper.authors && paper.authors.length > 96 ? `${paper.authors.slice(0, 93).trimEnd()}…` : paper.authors;
  return (
    <li className="gene-paper">
      <a className="gene-paper-title" href={paper.url} target="_blank" rel="noreferrer noopener">
        <Marked text={paper.title} terms={terms} />
      </a>
      {authors ? <div className="gene-paper-authors">{authors}</div> : null}
      <div className="gene-paper-meta">
        {paper.journal ? <span>{paper.journal}</span> : null}
        {paper.year ? <span>{paper.year}</span> : null}
        {paper.citedBy !== null ? <span>{paper.citedBy.toLocaleString()} citations</span> : null}
        {paper.isReview ? <span className="tag-review">Review</span> : null}
        {paper.isPreprint ? <span className="tag-preprint">Preprint</span> : null}
        {paper.isOpenAccess ? <span className="tag-open">Open access</span> : null}
        {paper.origins.includes('pubmed') ? <span className="tag-open">PubMed</span> : null}
        {paper.origins.includes('uniprot') ? <span className="tag-open">UniProt</span> : null}
        {paper.origins.includes('openalex') ? <span className="tag-open">OpenAlex</span> : null}
      </div>
      {paper.abstract ? (
        <>
          <p className={`paper-abstract${open ? ' open' : ''}`}>
            <Marked text={paper.abstract} terms={terms} />
          </p>
          <button type="button" className="linklike paper-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? <><ChevronUp size={13} /> Less</> : <><ChevronDown size={13} /> Full abstract</>}
          </button>
        </>
      ) : null}
      {open && paper.keywords?.length ? (
        <div className="paper-keywords">
          {paper.keywords.map((k) => (
            <button key={k} type="button" className="chip chip-xs" onClick={() => onKeyword?.(k)} disabled={!onKeyword} title="Filter the list by this topic">
              {k}
            </button>
          ))}
        </div>
      ) : null}
      <div className="gene-paper-links">
        {paper.pubmedUrl ? <a href={paper.pubmedUrl} target="_blank" rel="noreferrer noopener">PubMed {paper.pmid}</a> : null}
        {paper.pmcUrl ? <a href={paper.pmcUrl} target="_blank" rel="noreferrer noopener">{paper.pmcid ?? 'PMC'}</a> : null}
        {paper.doiUrl ? <a href={paper.doiUrl} target="_blank" rel="noreferrer noopener">DOI</a> : null}
        {paper.europepmcUrl ? <a href={paper.europepmcUrl} target="_blank" rel="noreferrer noopener">Europe PMC</a> : null}
      </div>
    </li>
  );
}

function YearHistogram({
  papers,
  filters,
  onPick,
}: {
  papers: readonly Paper[];
  filters: PaperFilters;
  onPick: (from: number | null, to: number | null) => void;
}) {
  const bins = yearBins(papers);
  if (bins.length < 2) return null;
  const max = Math.max(...bins.map((b) => b.count));
  return (
    <div className="year-hist" role="group" aria-label="Filter by publication year">
      {bins.map((b) => {
        const on = filters.yearFrom === b.from && filters.yearTo === b.to;
        const label = b.from === b.to ? String(b.from) : `${b.from}–${b.to}`;
        return (
          <button
            key={b.from}
            type="button"
            className={`year-bar${on ? ' on' : ''}`}
            aria-pressed={on}
            title={`${label}: ${b.count} paper${b.count === 1 ? '' : 's'}`}
            onClick={() => (on ? onPick(null, null) : onPick(b.from, b.to))}
            disabled={!b.count}
          >
            <span style={{ height: `${Math.max(b.count ? 8 : 0, (b.count / max) * 100)}%` }} />
          </button>
        );
      })}
      <div className="year-axis faint">
        <span>{bins[0].from}</span>
        <span>{bins[bins.length - 1].to}</span>
      </div>
    </div>
  );
}

function PaperTools({
  papers,
  filters,
  setFilters,
  shown,
  slug,
}: {
  papers: readonly Paper[];
  filters: PaperFilters;
  setFilters: (f: PaperFilters) => void;
  shown: readonly Paper[];
  slug: string;
}) {
  const topics = useMemo(() => topKeywords(papers, 8), [papers]);
  const toggle = (key: 'openAccess' | 'reviews' | 'noPreprints' | 'withAbstract') => setFilters({ ...filters, [key]: !filters[key] });
  const flags: { key: 'openAccess' | 'reviews' | 'noPreprints' | 'withAbstract'; label: string; n: number }[] = [
    { key: 'openAccess', label: 'Open access', n: papers.filter((p) => p.isOpenAccess).length },
    { key: 'reviews', label: 'Reviews', n: papers.filter((p) => p.isReview).length },
    { key: 'noPreprints', label: 'No preprints', n: papers.filter((p) => !p.isPreprint).length },
    { key: 'withAbstract', label: 'Has abstract', n: papers.filter((p) => p.abstract).length },
  ];
  return (
    <div className="paper-tools">
      <div className="paper-tools-row">
        <input
          type="search"
          className="paper-filter-input"
          placeholder="Filter these papers (title, abstract, author, topic)"
          value={filters.text}
          onChange={(e) => setFilters({ ...filters, text: e.target.value })}
          aria-label="Filter these papers"
        />
        <div className="paper-export">
          <button type="button" className="btn btn-sm" disabled={!shown.length} onClick={() => downloadText(`${slug}.bib`, toBibtex(shown), 'application/x-bibtex')}>
            <Download size={13} /> BibTeX
          </button>
          <button type="button" className="btn btn-sm" disabled={!shown.length} onClick={() => downloadText(`${slug}.ris`, toRis(shown), 'application/x-research-info-systems')}>
            <Download size={13} /> RIS
          </button>
        </div>
      </div>
      <div className="paper-tools-row">
        <div className="chip-row" style={{ marginTop: 0 }}>
          {flags.map((f) => (
            <button key={f.key} type="button" className={`chip chip-xs${filters[f.key] ? ' on' : ''}`} aria-pressed={filters[f.key]} onClick={() => toggle(f.key)} disabled={!f.n && !filters[f.key]}>
              {f.label} <span className="faint">{f.n}</span>
            </button>
          ))}
          {hasFilters(filters) ? (
            <button type="button" className="chip chip-xs" onClick={() => setFilters(NO_FILTERS)}>
              <X size={12} /> Clear
            </button>
          ) : null}
        </div>
        <YearHistogram papers={papers} filters={filters} onPick={(yearFrom, yearTo) => setFilters({ ...filters, yearFrom, yearTo })} />
      </div>
      {topics.length ? (
        <div className="chip-row paper-topics" style={{ marginTop: 0 }}>
          <span className="faint" style={{ fontSize: 12 }}>Topics</span>
          {topics.map((t) => (
            <button
              key={t.term}
              type="button"
              className={`chip chip-xs${filters.text.toLowerCase() === t.term.toLowerCase() ? ' on' : ''}`}
              onClick={() => setFilters({ ...filters, text: filters.text.toLowerCase() === t.term.toLowerCase() ? '' : t.term })}
            >
              {t.term} <span className="faint">{t.count}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function LiteratureSortToggles({
  value,
  onChange,
}: {
  value: LiteratureSort;
  onChange: (sort: LiteratureSort) => void;
}) {
  const options: { id: LiteratureSort; label: string }[] = [
    { id: 'cited', label: 'Citations' },
    { id: 'date', label: 'Date' },
    { id: 'relevance', label: 'Relevance' },
  ];
  return (
    <div className="chip-row" role="group" aria-label="Paper sort">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`chip${value === option.id ? ' on' : ''}`}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ElsewhereChips({ gene, extraTerms }: { gene: Gene | readonly Gene[] | null; extraTerms?: string }) {
  return (
    <div className="gene-paper-links" style={{ marginTop: 8 }}>
      {literatureElsewhere(gene, extraTerms).map((link) => (
        <a key={link.id} href={link.href} target="_blank" rel="noreferrer noopener">
          {link.label} <ExternalLink size={11} aria-hidden />
        </a>
      ))}
    </div>
  );
}

export type PaperSetId = 'combined' | 'gene' | 'terms';

export interface PaperSetTab {
  id: PaperSetId;
  label: string;
  count: number;
}

/**
 * Tabs for a gene-plus-terms literature view: papers naming both first, with
 * the gene-only and term-only counts beside them so a zero combined result
 * still shows what each half matches on its own.
 */
export function paperSetTabs(
  geneLabel: string,
  termsLabel: string,
  counts: Record<PaperSetId, number>,
): PaperSetTab[] {
  return [
    { id: 'combined', label: `${geneLabel} + ${termsLabel}`, count: counts.combined },
    { id: 'gene', label: geneLabel, count: counts.gene },
    { id: 'terms', label: termsLabel, count: counts.terms },
  ];
}

/** Filter note. Keyword tokens are joined with "and" and are not wrapped in quotes. */
export function papersAlsoMention(term: string): string {
  const joined = keywordTokens(term).join(' and ');
  if (!joined) return '';
  return `Filtered to papers that also mention ${joined}.`;
}

function isGeneArray(value: Gene | readonly Gene[]): value is readonly Gene[] {
  return Array.isArray(value);
}

export function PaperList({
  papers,
  busy,
  error,
  extraTerms,
  gene,
  empty,
  fullTextNote,
  hideFilterNote,
  pageSize,
  onRetry,
}: {
  papers: GeneLiterature | null;
  busy: boolean;
  error: string | null;
  extraTerms?: string;
  gene: Gene | readonly Gene[] | null;
  empty?: string;
  /** Overrides the default full-text fallback note (for term-only lists). */
  fullTextNote?: string;
  /** Keeps extraTerms for the outbound chips without the "filtered to" note. */
  hideFilterNote?: boolean;
  /** Show this many at first, with a "Show more" button. */
  pageSize?: number;
  /** Offers a Retry button next to a load error. */
  onRetry?: () => void;
}) {
  const listed: readonly Gene[] = !gene ? [] : isGeneArray(gene) ? gene : [gene];
  const mention = extraTerms && !hideFilterNote ? papersAlsoMention(extraTerms) : '';
  const [filters, setFilters] = useState<PaperFilters>(NO_FILTERS);
  const [visible, setVisible] = useState(pageSize ?? Infinity);
  useEffect(() => {
    setFilters(NO_FILTERS);
    setVisible(pageSize ?? Infinity);
  }, [papers, pageSize]);
  const terms = useMemo(() => highlightTerms(listed, extraTerms), [listed, extraTerms]);
  const all = papers?.papers ?? [];
  const filtered = useMemo(() => filterPapers(all, filters), [all, filters]);
  const shown = filtered.slice(0, visible);
  const slug = `papers-${listed.map((g) => g.name).join('-').slice(0, 40) || 'search'}`;
  return (
    <>
      {busy ? (
        <p className="dim" style={{ fontSize: 13.5 }}>
          <RefreshCw size={13} className="spin" aria-hidden /> Searching Europe PMC, PubMed
          {listed.some((item) => item.uniprot) ? ', UniProt' : ''} and OpenAlex live…
        </p>
      ) : error ? (
        <p className="lock-error">
          {error}
          {onRetry ? (
            <>
              {' '}
              <button type="button" className="btn btn-sm" onClick={onRetry}>
                <RefreshCw size={12} aria-hidden /> Retry
              </button>
            </>
          ) : null}
        </p>
      ) : papers && papers.papers.length ? (
        <>
          <LiveSources papers={papers} />
          {papers.notice ? (
            <p className="faint" style={{ fontSize: 12.5, marginTop: 0 }}>
              {papers.notice}
            </p>
          ) : null}
          {papers.scope === 'full-text' && !papers.notice ? (
            <p className="faint" style={{ fontSize: 12.5, marginTop: 0 }}>
              {fullTextNote ?? 'Nothing names this gene in a title or abstract, so these are full-text matches.'}
            </p>
          ) : null}
          {mention ? (
            <p className="faint" style={{ fontSize: 12.5, marginTop: 0 }}>
              {mention}
            </p>
          ) : null}
          {all.length > 3 ? <PaperTools papers={all} filters={filters} setFilters={setFilters} shown={filtered} slug={slug} /> : null}
          {hasFilters(filters) ? (
            <p className="faint" style={{ fontSize: 12.5, margin: '0 0 6px' }}>
              {filtered.length} of {all.length} papers match these filters.
            </p>
          ) : null}
          <ul className="gene-papers">
            {shown.map((paper) => (
              <PaperRow
                key={`${paper.source}-${paper.id}`}
                paper={paper}
                terms={terms}
                onKeyword={(k) => setFilters({ ...filters, text: k })}
              />
            ))}
          </ul>
          {filtered.length > shown.length ? (
            <button type="button" className="btn btn-sm paper-show-more" onClick={() => setVisible((v) => v + (pageSize ?? 10))}>
              Show {Math.min(pageSize ?? 10, filtered.length - shown.length)} more of {filtered.length - shown.length}
            </button>
          ) : null}
        </>
      ) : (
        <p className="dim" style={{ fontSize: 13.5 }}>{empty ?? 'Nothing published names this gene yet.'}</p>
      )}
      <ElsewhereChips gene={gene} extraTerms={extraTerms} />
    </>
  );
}
