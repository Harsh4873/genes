import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  ListOrdered,
  Lock,
  RefreshCw,
  Search,
  Unlock,
  X,
} from 'lucide-react';
import type { CategoryId, Dataset, Gene } from '../lib/types';
import { CATEGORIES } from '../lib/categories';
import { href, navigate, replaceRoute, useRoute } from '../lib/router';
import { searchGenes } from '../lib/search';
import { loadSelection, unlockedSelection, type SelectionDataset } from '../lib/selection';
import { LockedError, passphraseStore } from '../lib/lockbox';
import { loadPortalEnrichment, type PortalGeneEnrichment } from '../lib/portalEnrichment';
import {
  keywordTokens,
  literatureCounts,
  literatureSets,
  MAX_LITERATURE_GENES,
  type GeneLiterature,
  type LiteratureSets,
  type LiteratureSort,
} from '../lib/literature';
import {
  SIGNAL_META,
  csvOf,
  rankGenes,
  type RankedGene,
  type SignalId,
} from '../lib/prioritize';
import { lookupStatePath, parseLookupState, type LookupState } from '../lib/lookupState';
import { SELECTION_VISIBLE } from '../lib/selectionVisibility';
import { CategoryTag, SectionTitle, SourceBadge } from '../components/common';
import { LiteratureSortToggles, PaperList, paperSetTabs, type PaperSetId } from '../components/Papers';

/** How many genes get a literature fetch when you ask for one. */
const SHORTLIST = 40;
const PAGE = 25;

function resolveLookupGenes(ids: readonly string[], byOrf: Map<string, Gene>): Gene[] {
  const out: Gene[] = [];
  for (const id of ids) {
    const gene = byOrf.get(id);
    if (!gene || out.some((row) => row.orf === gene.orf)) continue;
    out.push(gene);
    if (out.length >= MAX_LITERATURE_GENES) break;
  }
  return out;
}

function geneLabel(gene: Gene): string {
  return gene.gene || gene.orf;
}

export function GeneLookup({ dataset }: { dataset: Dataset }) {
  const route = useRoute();
  const state = useMemo(() => parseLookupState(route.params), [route.raw]);
  const resolved = useMemo(
    () => resolveLookupGenes(state.genes, dataset.byOrf),
    [state.genes, dataset.byOrf],
  );

  const [selection, setSelection] = useState<SelectionDataset | null>(SELECTION_VISIBLE ? unlockedSelection : null);
  const [enrichment, setEnrichment] = useState<Map<string, PortalGeneEnrichment> | null>(null);
  const [literature, setLiterature] = useState<Map<string, number>>(() => new Map());
  const [draftTerm, setDraftTerm] = useState(state.term);
  const [attempt, setAttempt] = useState(0);

  const set = (patch: Partial<LookupState>, history: 'push' | 'replace' = 'push') => {
    const path = lookupStatePath({ ...state, ...patch });
    if (history === 'replace') replaceRoute(path);
    else navigate(path);
  };

  useEffect(() => setDraftTerm(state.term), [state.term]);

  useEffect(() => {
    let alive = true;
    void loadPortalEnrichment()
      .then((map) => alive && setEnrichment(map))
      .catch(() => {
        // Ranking still works without enrichment; gene pages surface the fetch error.
      });
    return () => {
      alive = false;
    };
  }, []);

  // A passphrase already used in this tab fills the locked signals in silently.
  useEffect(() => {
    if (!SELECTION_VISIBLE || selection) return;
    const remembered = passphraseStore.read();
    if (!remembered) return;
    loadSelection(remembered)
      .then(setSelection)
      .catch(() => passphraseStore.clear());
  }, [selection]);

  const ranked = useMemo(
    () =>
      rankGenes({
        genes: dataset.genes,
        selection: SELECTION_VISIBLE ? selection?.byOrf ?? null : null,
        enrichment,
        literature,
        pathways: state.pathways,
      }),
    [dataset.genes, selection, enrichment, literature, state.pathways],
  );

  const atCap = resolved.length >= MAX_LITERATURE_GENES;
  const hasQuery = resolved.length > 0 || keywordTokens(state.term).length > 0;
  const sole = resolved.length === 1 ? resolved[0] : null;

  const writeGenes = (genes: Gene[]) => {
    set({ genes: genes.map((gene) => gene.orf), page: 0 });
  };

  const addGene = (gene: Gene) => {
    if (atCap || resolved.some((row) => row.orf === gene.orf)) return;
    writeGenes([...resolved, gene]);
  };

  const removeGene = (orf: string) => {
    writeGenes(resolved.filter((gene) => gene.orf !== orf));
  };

  const commitKeywords = (raw: string) => {
    const term = keywordTokens(raw).join(' ');
    setDraftTerm(term);
    set({ genes: resolved.map((gene) => gene.orf), term, page: 0 });
    setAttempt((n) => n + 1);
  };

  return (
    <div className="container">
      <div className="lab-head">
        <div>
          <h1 style={{ fontSize: 25, display: 'flex', alignItems: 'center', gap: 9 }}>
            <BookOpen size={22} style={{ color: 'var(--accent)' }} aria-hidden /> GeneLookup
          </h1>
          <p className="dim" style={{ marginTop: 6, maxWidth: 720 }}>
            Pick a gene, add a topic if you want one, and read the papers. Searches run against Europe PMC, PubMed, UniProt and
            OpenAlex when you press the button.
          </p>
        </div>
      </div>

      <form
        className="card card-pad lookup-search"
        onSubmit={(event) => {
          event.preventDefault();
          commitKeywords(draftTerm);
        }}
      >
        <LookupFields
          genes={dataset.genes}
          selected={resolved}
          atCap={atCap}
          draftTerm={draftTerm}
          onDraftTerm={setDraftTerm}
          onAdd={addGene}
        />

        {resolved.length ? (
          <div className="chip-row" aria-label="Selected genes">
            {resolved.map((gene) => (
              <button
                key={gene.orf}
                type="button"
                className="chip"
                onClick={() => removeGene(gene.orf)}
                aria-label={`Remove ${gene.orf}${gene.gene ? ` ${gene.gene}` : ''}`}
              >
                <span className="mono">{gene.orf}</span>
                {gene.gene ? <span style={{ color: 'var(--accent-strong)' }}>{gene.gene}</span> : null}
                <X size={12} aria-hidden />
              </button>
            ))}
          </div>
        ) : null}

        <div className="lookup-actions">
          <button className="btn btn-primary" type="submit">
            <Search size={15} aria-hidden /> Search literature
          </button>
        </div>
      </form>

      {hasQuery ? (
        <section className="card card-pad gene-panel-card">
          {sole ? (
            <SingleGeneSummary
              gene={sole}
              enrichment={enrichment?.get(sole.orf) ?? null}
              selection={SELECTION_VISIBLE ? selection : null}
              onUnlocked={setSelection}
            />
          ) : null}
          {resolved.length > 1 ? (
            <div className="chip-row" aria-label="Gene pages">
              {resolved.map((gene) => (
                <a key={gene.orf} className="chip" href={href(`gene/${gene.orf}`)}>
                  <span className="mono">{gene.orf}</span>
                  {gene.gene ? <span style={{ color: 'var(--accent-strong)' }}>{gene.gene}</span> : null}
                </a>
              ))}
            </div>
          ) : null}
          <CommittedLiterature genes={resolved} term={state.term} attempt={attempt} />
        </section>
      ) : null}

      <Prioritize
        ranked={ranked}
        state={state}
        onPathways={(pathways) => set({ pathways, page: 0 })}
        onPage={(page) => set({ page })}
        onPick={addGene}
        onLiterature={setLiterature}
        literature={literature}
      />
    </div>
  );
}

function LookupFields({
  genes,
  selected,
  atCap,
  draftTerm,
  onDraftTerm,
  onAdd,
}: {
  genes: Gene[];
  selected: Gene[];
  atCap: boolean;
  draftTerm: string;
  onDraftTerm: (value: string) => void;
  onAdd: (gene: Gene) => void;
}) {
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const listboxId = `${id}-genes`;
  const selectedIds = useMemo(() => new Set(selected.map((gene) => gene.orf)), [selected]);
  const hits = useMemo(() => {
    if (atCap || !draft.trim()) return [];
    return searchGenes(genes, draft, 8).filter((hit) => !selectedIds.has(hit.gene.orf));
  }, [atCap, draft, genes, selectedIds]);

  useEffect(() => setActive(0), [draft]);

  useEffect(() => {
    const onDoc = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const choose = (gene: Gene) => {
    setDraft('');
    setOpen(false);
    onAdd(gene);
  };

  const onGeneKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (hits.length ? (open ? (index + 1) % hits.length : 0) : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (hits.length ? (open ? (index - 1 + hits.length) % hits.length : hits.length - 1) : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && hits[active]) choose(hits[active].gene);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  const showHits = open && draft.trim() && !atCap;
  const activeOptionId = showHits && hits[active] ? `${id}-option-${hits[active].gene.orf}` : undefined;

  return (
    <div className="lookup-fields">
      <div ref={boxRef}>
        <label className="lookup-label" htmlFor={`${id}-gene-input`}>Genes</label>
        <div className="search-input-wrap">
          <Search size={16} aria-hidden />
          <input
            id={`${id}-gene-input`}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setOpen(Boolean(event.target.value.trim()));
            }}
            onFocus={() => draft.trim() && setOpen(true)}
            onKeyDown={onGeneKey}
            placeholder="Rv number, symbol, or product"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={Boolean(showHits)}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-label="Genes"
            spellCheck={false}
            autoComplete="off"
          />
          {draft ? (
            <button type="button" className="inline-clear" onClick={() => { setDraft(''); setOpen(false); }} aria-label="Clear gene text">
              <X size={15} />
            </button>
          ) : null}
        </div>
        {atCap ? (
          <p className="dim lookup-cap">A search can include up to {MAX_LITERATURE_GENES} genes.</p>
        ) : null}
        {showHits ? (
          hits.length ? (
            <div id={listboxId} className="gene-hits" role="listbox" aria-label="Gene suggestions">
              {hits.map((hit, index) => (
                <button
                  key={hit.gene.orf}
                  id={`${id}-option-${hit.gene.orf}`}
                  type="button"
                  className={`gene-hit${index === active ? ' active' : ''}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(hit.gene)}
                >
                  <span className="gene-hit-name">
                    <span className="mono">{hit.gene.orf}</span>
                    {hit.gene.gene ? <b>{hit.gene.gene}</b> : null}
                  </span>
                  <span className="gene-hit-annot">{hit.gene.annotation}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="dim" style={{ margin: '10px 2px 0', fontSize: 13.5 }}>
              No catalog gene matches that text.
            </p>
          )
        ) : null}
      </div>

      <div>
        <label className="lookup-label" htmlFor={`${id}-keyword-input`}>Keywords</label>
        <div className="search-input-wrap">
          <input
            id={`${id}-keyword-input`}
            value={draftTerm}
            onChange={(event) => onDraftTerm(event.target.value)}
            placeholder="rifampin essential"
            aria-label="Keywords"
            spellCheck={false}
            autoComplete="off"
          />
          {draftTerm ? (
            <button type="button" className="inline-clear" onClick={() => onDraftTerm('')} aria-label="Clear keywords">
              <X size={15} />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SignalUnlock({ onUnlocked }: { onUnlocked: (data: SelectionDataset) => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="signal-unlock"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const trimmed = value.trim();
        if (!trimmed || busy) return;
        setBusy(true);
        setError(null);
        loadSelection(trimmed)
          .then((data) => {
            passphraseStore.write(trimmed);
            onUnlocked(data);
          })
          .catch((err) => {
            if (err instanceof LockedError) passphraseStore.clear();
            setError(err instanceof Error ? err.message : String(err));
          })
          .finally(() => setBusy(false));
      }}
    >
      <div className="signal-unlock-head">
        <Lock size={14} aria-hidden />
        <span>
          <b>Unlock the selection dataset</b>
          <span>
            Only the selection columns need it.
          </span>
        </span>
      </div>
      <div className="signal-unlock-row">
        <label className="sr-only" htmlFor="lookup-passphrase">Passphrase</label>
        <input
          id="lookup-passphrase"
          className="lock-input"
          type="password"
          autoComplete="current-password"
          spellCheck={false}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Passphrase"
          disabled={busy}
        />
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !value.trim()}>
          {busy ? <><RefreshCw size={14} className="spin" /> Deriving…</> : <><Unlock size={14} /> Unlock</>}
        </button>
      </div>
      {error ? <p className="lock-error">{error}</p> : null}
    </form>
  );
}

function fmt(value: number | null | undefined, digits: number): string {
  return value === null || value === undefined || Number.isNaN(value) ? '—' : value.toFixed(digits);
}

function SingleGeneSummary({
  gene,
  enrichment,
  selection,
  onUnlocked,
}: {
  gene: Gene;
  enrichment: PortalGeneEnrichment | null;
  selection: SelectionDataset | null;
  onUnlocked: (data: SelectionDataset) => void;
}) {
  const row = selection?.byOrf.get(gene.orf) ?? null;
  const showLineage = Boolean(enrichment?.pnps) || enrichment?.omegaPeak !== undefined;
  return (
    <div>
      <div className="gene-panel-head">
        <div>
          <h2>
            <span className="mono">{gene.orf}</span>
            {gene.gene ? <span className="accent">{gene.gene}</span> : null}
          </h2>
          <p className="dim">{gene.annotation || 'No product description.'}</p>
          <div className="chip-row">
            <CategoryTag id={gene.category} />
            <span className="chip-static">{gene.length.toLocaleString()} aa</span>
            <span className="chip-static mono">
              {gene.strand}
              {Math.round(gene.start / 1000)}k
            </span>
            <a className="chip" href={href(`gene/${gene.orf}`)}>Full gene page</a>
            {SELECTION_VISIBLE ? (
              <a className="chip" href={href(`selection?gene=${gene.orf}`)}>Selection Lab</a>
            ) : null}
          </div>
        </div>
      </div>

      {SELECTION_VISIBLE ? (
        <>
          <SectionTitle aside={<SourceBadge kind="study" compact />}>Selection in diabetes</SectionTitle>
          {row ? (
            <dl className="kv kv-selection">
              <dt>DPD</dt>
              <dd className="tabnum">{fmt(row.dpd, 4)}</dd>
              <dt>ω diabetes</dt>
              <dd className="tabnum">{fmt(row.omegaDb, 3)}</dd>
              <dt>ω non-diabetes</dt>
              <dd className="tabnum">{fmt(row.omegaNdb, 3)}</dd>
              <dt>Δlog₂(pN/pS)</dt>
              <dd className="tabnum">{fmt(row.publishedDeltaLog2, 3)}</dd>
              <dt>Distinct alleles</dt>
              <dd className="tabnum">{row.alleles ?? '—'}</dd>
              <dt>Branch model 2ΔlnL</dt>
              <dd className="tabnum">{fmt(row.pamlSigned2LL, 3)}</dd>
            </dl>
          ) : selection ? (
            <p className="dim" style={{ fontSize: 13.5 }}>This gene is not in the selection dataset.</p>
          ) : (
            <SignalUnlock onUnlocked={onUnlocked} />
          )}
        </>
      ) : null}

      {showLineage && enrichment ? (
        <>
          <SectionTitle>Lineage selection</SectionTitle>
          <dl className="kv kv-lineage">
            <dt>pN/pS overall</dt>
            <dd className="tabnum">{fmt(enrichment.pnps?.overall, 3)}</dd>
            <dt>ω peak</dt>
            <dd className="tabnum">{fmt(enrichment.omegaPeak, 2)}</dd>
            <dt>Portal call</dt>
            <dd>{enrichment.underSelection ? 'Under selection' : 'Not flagged'}</dd>
          </dl>
        </>
      ) : null}
    </div>
  );
}

function CommittedLiterature({ genes, term, attempt }: { genes: Gene[]; term: string; attempt: number }) {
  const queryKey = `${genes.map((gene) => gene.orf).join(',')}|${term}`;
  const preferred: LiteratureSort = keywordTokens(term).length ? 'relevance' : 'cited';
  const [sortOverride, setSortOverride] = useState<{ key: string; sort: LiteratureSort } | null>(null);
  const sort = sortOverride?.key === queryKey ? sortOverride.sort : preferred;
  const [viewOverride, setViewOverride] = useState<{ key: string; view: PaperSetId } | null>(null);
  const view = viewOverride?.key === queryKey ? viewOverride.view : 'combined';
  const [single, setSingle] = useState<GeneLiterature | null>(null);
  const [sets, setSets] = useState<LiteratureSets | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setSingle(null);
    setSets(null);
    setError(null);
    setBusy(true);
    literatureSets(genes, term, { limit: 25, sort, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setSingle(result.single);
        setSets(result.sets);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [genes, term, sort, attempt]);

  const active = sets ? sets[view] : single;
  const label = genes.map(geneLabel).join(' or ');
  const phrase = keywordTokens(term).join(' and ');
  const keywordView = sets ? view === 'terms' : genes.length === 0;
  const geneView = sets ? view === 'gene' : genes.length > 0;
  let empty: string | undefined;
  let fullTextNote: string | undefined;
  if (sets && view === 'combined') {
    empty = `No papers pair ${label} with ${phrase}.`;
    if (genes.length > 1) fullTextNote = 'Nothing names these genes in a title or abstract, so these are full-text matches.';
  } else if (keywordView) {
    empty = `No papers pairing ${phrase} with tuberculosis or mycobacterium.`;
    fullTextNote = `Nothing names ${phrase} in a title or abstract, so these are full-text matches.`;
  } else if (genes.length > 1) {
    empty = 'Nothing published names these genes yet.';
    fullTextNote = 'Nothing names these genes in a title or abstract, so these are full-text matches.';
  }

  return (
    <div>
      <SectionTitle
        aside={active && active.count > 0 ? <span className="pane-count">{active.count.toLocaleString()}</span> : null}
      >
        Literature
      </SectionTitle>
      <LiteratureSortToggles value={sort} onChange={(next) => setSortOverride({ key: queryKey, sort: next })} />
      {sets ? (
        <div className="chip-row" role="group" aria-label="Paper sets">
          {paperSetTabs(label, term, {
            combined: sets.combined.count,
            gene: sets.gene.count,
            terms: sets.terms.count,
          }).map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`chip${view === tab.id ? ' on' : ''}`}
              aria-pressed={view === tab.id}
              onClick={() => setViewOverride({ key: queryKey, view: tab.id })}
            >
              {tab.label} <span className="tabnum">{tab.count.toLocaleString()}</span>
            </button>
          ))}
        </div>
      ) : null}
      <PaperList
        papers={active}
        busy={busy}
        error={error}
        extraTerms={geneView ? undefined : term}
        gene={keywordView ? null : genes}
        hideFilterNote={keywordView && Boolean(sets)}
        empty={empty}
        fullTextNote={fullTextNote}
      />
    </div>
  );
}

function Prioritize({
  ranked,
  state,
  literature,
  onPathways,
  onPage,
  onPick,
  onLiterature,
}: {
  ranked: RankedGene[];
  state: LookupState;
  literature: Map<string, number>;
  onPathways: (pathways: CategoryId[]) => void;
  onPage: (page: number) => void;
  onPick: (gene: Gene) => void;
  onLiterature: (counts: Map<string, number>) => void;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const pages = Math.max(1, Math.ceil(ranked.length / PAGE));
  const page = Math.min(state.page, pages - 1);
  const shown = ranked.slice(page * PAGE, page * PAGE + PAGE);
  const pending = ranked.slice(0, SHORTLIST).filter((row) => !literature.has(row.gene.orf)).map((row) => row.gene);

  const fetchLiterature = () => {
    if (progress || !pending.length) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ done: 0, total: pending.length });
    void literatureCounts(pending, {
      signal: controller.signal,
      onProgress: (done, total) => setProgress({ done, total }),
    })
      .then((counts) => {
        if (controller.signal.aborted) return;
        const merged = new Map(literature);
        for (const [orf, count] of counts) merged.set(orf, count);
        onLiterature(merged);
      })
      .finally(() => {
        if (!controller.signal.aborted) setProgress(null);
      });
  };

  const download = () => {
    const blob = new Blob([csvOf(ranked, { includeStudy: SELECTION_VISIBLE })], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'geneprioritize.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="card card-pad prioritize">
      <SectionTitle
        aside={
          <button type="button" className="btn btn-sm" onClick={download}>
            <Download size={14} aria-hidden /> CSV
          </button>
        }
      >
        <ListOrdered size={15} aria-hidden /> GenePrioritize
      </SectionTitle>
      <p className="dim" style={{ marginTop: 0, fontSize: 13.5, maxWidth: '74ch' }}>
        Genes ranked by how much is known about them and how much they vary. Each bar below is one signal, scaled 0 to 1 and
        averaged; a signal nobody has measured for a gene is left out rather than counted as zero.
      </p>
      <dl className="signal-key">
        {(SELECTION_VISIBLE ? SIGNAL_META : SIGNAL_META.filter((meta) => !meta.locked)).map((meta) => (
          <div key={meta.id}>
            <dt>{meta.short}</dt>
            <dd title={meta.help}>{meta.label}</dd>
          </div>
        ))}
      </dl>

      <div className="chip-row">
        <span className="dim" style={{ fontSize: 12.5 }}>Pathways of interest:</span>
        {CATEGORIES.filter((item) => item.id !== 'unclassified').map((meta) => {
          const on = state.pathways.includes(meta.id);
          return (
            <button
              key={meta.id}
              type="button"
              className={`chip${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => onPathways(on ? state.pathways.filter((id) => id !== meta.id) : [...state.pathways, meta.id])}
            >
              {meta.short}
            </button>
          );
        })}
      </div>

      <div className="chip-row">
        <button type="button" className="btn btn-sm" onClick={fetchLiterature} disabled={progress !== null || !pending.length}>
          {progress ? (
            <><RefreshCw size={14} className="spin" aria-hidden /> {progress.done}/{progress.total}</>
          ) : (
            <><BookOpen size={14} aria-hidden /> Fetch literature for the top {SHORTLIST}</>
          )}
        </button>
        <span className="dim" style={{ fontSize: 12.5 }}>
          {pending.length
            ? `Paper counts are fetched for the top ${SHORTLIST} genes, not all ${'4,018'}.`
            : `Paper counts are in for the top ${SHORTLIST}.`}
        </span>
      </div>

      <div className="table-wrap">
        <table className="table gene-rank-table">
          <thead>
            <tr>
              <th style={{ width: 46 }}>#</th>
              <th>Gene</th>
              <th>Product</th>
              <th style={{ width: 150 }}>Score</th>
              <th style={{ width: 150 }}>Signals</th>
              {SELECTION_VISIBLE ? (
                <>
                  {/* ω is not uppercased with the rest of the header: uppercase ω is Ω, a different quantity. */}
                  <th style={{ textAlign: 'right', textTransform: 'none' }}>ω DB</th>
                  <th style={{ textAlign: 'right' }}>DPD</th>
                  <th style={{ textAlign: 'right' }}>Alleles</th>
                </>
              ) : null}
              <th style={{ textAlign: 'right' }}>Papers</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <RankRow key={row.gene.orf} row={row} rank={page * PAGE + index + 1} onPick={onPick} />
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 ? (
        <div className="pagerow">
          <button type="button" className="btn btn-sm" onClick={() => onPage(page - 1)} disabled={page === 0}>
            Previous
          </button>
          <span className="dim tabnum" style={{ fontSize: 13.5 }}>
            Page {page + 1} of {pages}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => onPage(page + 1)} disabled={page >= pages - 1}>
            Next
          </button>
        </div>
      ) : null}
    </section>
  );
}

const SHORT: Record<SignalId, string> = Object.fromEntries(
  SIGNAL_META.map((meta) => [meta.id, meta.short]),
) as Record<SignalId, string>;

const SIGNAL_LABEL: Record<SignalId, string> = Object.fromEntries(
  SIGNAL_META.map((m) => [m.id, m.label]),
) as Record<SignalId, string>;

const LOCKED = new Set(SIGNAL_META.filter((meta) => meta.locked).map((meta) => meta.id));

function RankRow({ row, rank, onPick }: { row: RankedGene; rank: number; onPick: (gene: Gene) => void }) {
  const signals = SELECTION_VISIBLE ? row.signals : row.signals.filter((signal) => !LOCKED.has(signal.id));
  return (
    <tr onClick={() => onPick(row.gene)} className="rank-row">
      <td className="tabnum dim">{rank}</td>
      <td>
        <a className="row-link mono" href={href(`gene/${row.gene.orf}`)} onClick={(e) => e.stopPropagation()}>{row.gene.orf}</a>
        {row.gene.gene ? (
          <a className="row-link accent" href={href(`gene/${row.gene.orf}`)} style={{ marginLeft: 6 }} onClick={(e) => e.stopPropagation()}>
            <b>{row.gene.gene}</b>
          </a>
        ) : null}
      </td>
      <td className="dim rank-product" title={row.gene.annotation}>{row.gene.annotation}</td>
      <td>
        <span className="score-bar" style={{ '--v': `${row.score}%` } as React.CSSProperties} aria-hidden />
        <span className="tabnum dim" style={{ fontSize: 11.5 }}>{row.score.toFixed(1)}</span>
      </td>
      <td>
        <span className="signal-pips">
          {signals.map((signal) => {
            const name = SIGNAL_LABEL[signal.id];
            const detail = signal.value === null
              ? `${name}: not measured for this gene`
              : `${name}: ${signal.value.toFixed(2)}`;
            return (
              <span
                key={signal.id}
                className={`signal-pip${signal.value === null ? ' signal-pip-missing' : ''}`}
                title={detail}
                role="img"
                aria-label={detail}
              >
                <i style={{ height: `${signal.value === null ? 0 : Math.max(6, signal.value * 100)}%` }} />
                <em>{SHORT[signal.id]}</em>
              </span>
            );
          })}
        </span>
      </td>
      {SELECTION_VISIBLE ? (
        <>
          <td className="tabnum" style={{ textAlign: 'right' }}>{fmt(row.selection?.omegaDb ?? null, 2)}</td>
          <td className="tabnum" style={{ textAlign: 'right' }}>{fmt(row.selection?.dpd ?? null, 3)}</td>
          <td className="tabnum" style={{ textAlign: 'right' }}>{row.selection?.alleles ?? '—'}</td>
        </>
      ) : null}
      <td className="tabnum" style={{ textAlign: 'right' }}>{row.literature === null ? '—' : row.literature.toLocaleString()}</td>
    </tr>
  );
}
