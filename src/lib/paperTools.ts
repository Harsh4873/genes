// Client-side helpers for a fetched paper list: filters, year histogram, highlighting and citation export.
import type { Gene } from './types';
import { keywordTokens, type Paper } from './literature';

export interface PaperFilters {
  openAccess: boolean;
  reviews: boolean;
  noPreprints: boolean;
  withAbstract: boolean;
  text: string;
  yearFrom: number | null;
  yearTo: number | null;
}

export const NO_FILTERS: PaperFilters = {
  openAccess: false,
  reviews: false,
  noPreprints: false,
  withAbstract: false,
  text: '',
  yearFrom: null,
  yearTo: null,
};

export function hasFilters(f: PaperFilters): boolean {
  return f.openAccess || f.reviews || f.noPreprints || f.withAbstract || !!f.text.trim() || f.yearFrom !== null || f.yearTo !== null;
}

const yearOf = (p: Paper): number | null => {
  const n = p.year ? Number.parseInt(p.year, 10) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

export function filterPapers(papers: readonly Paper[], f: PaperFilters): Paper[] {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  return papers.filter((p) => {
    if (f.openAccess && !p.isOpenAccess) return false;
    if (f.reviews && !p.isReview) return false;
    if (f.noPreprints && p.isPreprint) return false;
    if (f.withAbstract && !p.abstract) return false;
    const y = yearOf(p);
    if (f.yearFrom !== null && (y === null || y < f.yearFrom)) return false;
    if (f.yearTo !== null && (y === null || y > f.yearTo)) return false;
    if (words.length) {
      const hay = [p.title, p.abstract ?? '', p.authors ?? '', p.journal ?? '', ...(p.keywords ?? [])].join(' ').toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export interface YearBin {
  from: number;
  to: number;
  count: number;
}

/** Bins publication years: single years for short spans, 5-year bins for long ones. */
export function yearBins(papers: readonly Paper[]): YearBin[] {
  const years = papers.map(yearOf).filter((y): y is number => y !== null);
  if (!years.length) return [];
  const min = Math.min(...years);
  const max = Math.max(...years);
  const width = max - min + 1 > 24 ? 5 : 1;
  const start = width === 5 ? Math.floor(min / 5) * 5 : min;
  const bins: YearBin[] = [];
  for (let from = start; from <= max; from += width) bins.push({ from, to: Math.min(from + width - 1, max), count: 0 });
  for (const y of years) bins[Math.floor((y - start) / width)].count += 1;
  return bins;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Terms worth marking in titles and abstracts: gene symbol, ORF, and any extra query words. */
export function highlightTerms(genes: readonly Gene[], extraTerms = ''): string[] {
  const out = new Set<string>();
  for (const g of genes) {
    out.add(g.orf);
    if (g.gene && g.gene.length >= 3) out.add(g.gene);
  }
  for (const t of keywordTokens(extraTerms)) if (t.length >= 3) out.add(t.replace(/^"|"$/g, ''));
  return [...out].filter(Boolean);
}

export type Segment = { text: string; hit: boolean };

/** Splits text into plain and matched segments (case-insensitive, word-bounded). */
export function highlight(text: string, terms: readonly string[]): Segment[] {
  if (!terms.length || !text) return [{ text, hit: false }];
  const re = new RegExp(`(?<![A-Za-z0-9])(${[...terms].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![A-Za-z0-9])`, 'gi');
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), hit: false });
    out.push({ text: m[0], hit: true });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out;
}

function authorList(p: Paper): string[] {
  return (p.authors ?? '')
    .replace(/\.$/, '')
    .split(/,\s*/)
    .map((a) => a.trim())
    .filter((a) => a && !/^et al$/i.test(a));
}

function citeKey(p: Paper, used: Set<string>): string {
  const first = (authorList(p)[0] ?? 'paper').split(/\s+/)[0].replace(/[^A-Za-z]/g, '') || 'paper';
  const base = `${first.toLowerCase()}${p.year ?? ''}`;
  let key = base;
  for (let i = 0; used.has(key); i += 1) key = `${base}${String.fromCharCode(97 + i)}`;
  used.add(key);
  return key;
}

const bibEscape = (s: string) => s.replace(/[{}\\]/g, '').replace(/([&%$#_])/g, '\\$1');

export function toBibtex(papers: readonly Paper[]): string {
  const used = new Set<string>();
  return papers
    .map((p) => {
      const fields: [string, string | null | undefined][] = [
        ['title', p.title],
        ['author', authorList(p).join(' and ') || null],
        ['journal', p.journal],
        ['year', p.year],
        ['doi', p.doi],
        ['pmid', p.pmid],
        ['pmcid', p.pmcid],
        ['url', p.url],
      ];
      const body = fields
        .filter(([, v]) => v)
        .map(([k, v]) => `  ${k} = {${k === 'url' || k === 'doi' ? String(v).replace(/[{}]/g, '') : bibEscape(String(v))}}`)
        .join(',\n');
      return `@article{${citeKey(p, used)},\n${body}\n}`;
    })
    .join('\n\n');
}

export function toRis(papers: readonly Paper[]): string {
  return papers
    .map((p) => {
      const lines = [`TY  - ${p.isPreprint ? 'UNPB' : 'JOUR'}`, `TI  - ${p.title}`];
      for (const a of authorList(p)) lines.push(`AU  - ${a}`);
      if (p.journal) lines.push(`JO  - ${p.journal}`);
      if (p.year) lines.push(`PY  - ${p.year}`);
      if (p.doi) lines.push(`DO  - ${p.doi}`);
      if (p.pmid) lines.push(`AN  - PMID:${p.pmid}`);
      if (p.abstract) lines.push(`AB  - ${p.abstract}`);
      for (const k of p.keywords ?? []) lines.push(`KW  - ${k}`);
      lines.push(`UR  - ${p.url}`, 'ER  - ');
      return lines.join('\r\n');
    })
    .join('\r\n');
}

/** Topic chips: the most common keywords across the list. */
export function topKeywords(papers: readonly Paper[], max = 10): { term: string; count: number }[] {
  const counts = new Map<string, { term: string; count: number }>();
  for (const p of papers) {
    for (const k of p.keywords ?? []) {
      const key = k.toLowerCase();
      if (/^(humans|animals|mycobacterium tuberculosis|bacterial proteins|tuberculosis|mice)$/i.test(k)) continue;
      const row = counts.get(key) ?? { term: k, count: 0 };
      row.count += 1;
      counts.set(key, row);
    }
  }
  return [...counts.values()].filter((r) => r.count > 1).sort((a, b) => b.count - a.count || a.term.localeCompare(b.term)).slice(0, max);
}

export function downloadText(filename: string, text: string, type: string): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
