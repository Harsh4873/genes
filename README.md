# MtbScope

MtbScope is a fast, comparison-first browser for the *Mycobacterium tuberculosis* H37Rv genome, published at
`harsh.bet/genes/`. It is an independent reimagining of the [TB Genome Portal](https://orca2.tamu.edu/U19/) with instant
search, multi-facet browsing, and a side-by-side panel for four or more genes at once.

## Features

- **Whole-genome search** — every one of the 4,018 protein-coding genes, searchable by Rv id, gene symbol, or product
  description with ranked autocomplete. Press <kbd>/</kbd> anywhere to focus it.
- **Gene browser** — multi-facet filtering (functional class, strand) and sortable columns across the whole genome,
  paginated for speed.
- **Gene pages** — multi-source product annotations (TBDB, RefSeq, PATRIC, TubercuList, NCBI), locus, the operon figure, the
  TMHMM topology plot, the GenomegaMap omega (dN/dS) plot with its positive-selection summary, Culviner lineage pN/pS, the
  amino-acid sequence, and live links to Mycobrowser, the TB Genome Portal, KEGG, UniProt, STRING, AlphaFold and NCBI.
- **Comparison panel** — pin up to eight genes into aligned columns and read their annotations, location, length, pN/pS,
  positive selection, TMHMM and omega plots and sequences together. Shareable and bookmarkable by URL.
- **GeneLookup** (`/genes/#/lookup`) — pick genes and keywords in two fields, read the literature, and rank the genome
  on public signals; see below.
- **Selection Lab** — differential-selection workspace kept in the repo. It is hidden on the published site while
  `SELECTION_VISIBLE` is false; see below.
- **Light / dark themes**, responsive layout, no backend and no tracking.

## GeneLookup

Look up any of the 4,018 genes by symbol, locus tag or product, read what has been published about it, and rank the whole
genome by how much a gene is worth your time.

The form has two fields. **Genes** is a typeahead over the catalog; chosen genes become removable chips (ORF and symbol),
up to 12. **Keywords** is free text. A search runs from the committed URL: when the page loads with a query, when Search
literature is clicked, when Enter is pressed in the keyword field, and when the sort changes. Typing does not fetch.

One gene is written as `gene=Rv0290`, so existing links keep working. Two or more are `genes=Rv0001,Rv1908c`. Keywords are
`term=`. An old mixed `q=` bookmark is ignored and does not run a search.

**Literature** is four public clients, all searched live from the browser on every search:

- **Europe PMC** (PubMed and PMC) is the ranked list and the displayed count. The query ORs the selected genes, ANDs the
  keyword tokens, and ANDs `(tuberculosis OR mycobacterium)`. Each gene is the OR of its ORF, symbol, and UniProt
  accession, scoped to title and abstract. Keyword tokens are quoted only in that API query. Unscoped, `relA` returns
  10,390 hits that are mostly reference lists; scoped, it returns 214 papers actually about the gene. When the scoped
  query finds nothing, the search widens to full text rather than reporting an empty literature — `Rv0205` goes from 0
  papers to 3.
- **PubMed** is searched in parallel through NCBI E-utilities (`esearch`, then `efetch` for abstracts), with the same
  query in PubMed syntax (`[tiab]` scoping, widened to all fields when that finds nothing). Its papers are merged into
  the Europe PMC list; when Europe PMC fails, PubMed becomes the ranked list and its hit count is shown. Calls are spaced
  to stay under NCBI's anonymous limit of three a second, and only `tool=mtbscope` is sent, no API key or email.
- **UniProt** curated citations are fetched once per accession (three at a time) and merged without taking over the
  ranking. With keywords, the combined list keeps a citation only when every token is in the title. Gene-only results
  skip that filter. One failed accession does not hide the Europe PMC list.
- **OpenAlex** adds one works search per committed query. `search` is the gene symbols or ORFs, the keyword tokens, and
  `tuberculosis`. The abstract is rebuilt from the inverted index, and a work is kept only when the title plus abstract
  contains a selected gene (skipped when no gene is selected) and every keyword token. New papers are appended after the
  Europe PMC ranking and deduped by PMID, then DOI, then PMCID, then title. The displayed count stays the Europe PMC hit
  count. A non-OK response, including 429, or a network failure is ignored. No API key and no contact email are sent.

Keywords split on whitespace. Commas are not separators and quotes are not grouping. `rifampin essential` is two tokens;
`rifampin, essential` keeps the comma on the first token; `"rifampin"` stays one token, quote characters included.

Genes alone sort by citations. Keywords, alone or with genes, sort by relevance unless the sort is changed. With both,
three sets stay available — combined, genes only, and keywords only — even when the combined count is zero. Tab labels
use each gene's symbol, or its ORF when it has none, joined with “or”, plus the keyword string. They do not add quote
characters around the keywords. The filter note says the papers also mention the tokens joined with “and”.

A gene page uses the same search for its one gene. Literature counts for GenePrioritize stay a single Europe PMC
title/abstract request and do not call OpenAlex.

**GenePrioritize** scores every gene on eight signals. Four — selection strength (ω), statistical significance, mutation
count, and cohort difference — come from the diabetes study. The other four — lineage selection, literature volume,
pathway interest, and annotation confidence — come from public data. Scoring uses fixed default weights; the table
exports as CSV.

Two rules keep the ranking honest:

- **A missing measurement is not a zero.** A gene's score is the weighted mean over the signals that have data *for that
  gene*. Counting an unmeasured signal as zero would rank a well-studied gene below one nobody has measured, which is
  backwards. Each row shows which signals fed it and which were absent.
- **Only measured quantities are used.** Nothing from `src/lib/derive.ts` feeds the ranking — that module is deterministic
  demonstration data, and ranking real research priorities on synthetic numbers would be worse than not ranking at all.

Annotation confidence is measured as agreement across the five independent annotation sources scraped from the TB Genome
Portal (TBDB, RefSeq, PATRIC, TubercuList, NCBI), discounted when the sources agree only about not knowing — five databases
all saying "conserved hypothetical protein" is agreement, but not confidence.

The published page sets `SELECTION_VISIBLE` to false, so the study pips (ω, sig, mut, coh) and the ω DB, DPD, and Alleles
columns are omitted, and the CSV download leaves those columns out. The ranking math still treats a missing study signal
as missing, not zero. Calling `csvOf` without that option still emits the study columns.

Because the public signals are enough to score a gene, **GenePrioritize still ranks the genome while the study is hidden.**

## Selection Lab

The lab is hidden on the published site while `SELECTION_VISIBLE` is false (`src/lib/selectionVisibility.ts`). Visiting
`/genes/selection/` or `#/selection` opens the overview. The ciphertext, the route, and the tests stay in the repository.

The Lab compares selection pressure gene by gene between two cohorts of *M. tuberculosis* clinical isolates, across all 4,018
annotated genes, by three independent methods. The study is unpublished, so the Lab is locked (see "Access control") and this
README describes the machinery rather than the findings.

- **GenomegaMap posteriors** for ω (dN/dS) per cohort with 95% credible intervals, and **DPD** = P(ω_DB > ω_NDB) from paired
  posterior draws.
- **pN/pS** from the nonsynonymous and synonymous counts per cohort, compared as Δlog₂(pN/pS), with a Pearson 2x2 χ² on the
  same counts.
- **codeml branch model**, fitting one ω per cohort clade (M2) against a single shared ω (M0) and testing the difference by
  likelihood ratio.

What it does with them:

- **Live thresholds.** DPD, the ω floor and the allele floor are sliders, and the **filter chain** shows how many genes each
  criterion removes on the way to the final set rather than only the result. One click restores the criteria the study
  applies.
- **Genome-wide plots** — DPD against Δlog₂(pN/pS), signed 2ΔLL against DPD, and ω against ω — each downloadable as SVG.
- **Gene panel** — posterior means and intervals, the 2x2 mutation table, possible-site counts, χ², the branch-model fit or
  the reason the gene could not be fitted, and a criterion-by-criterion verdict.
- **Provenance** — the alignment sizes, model settings and commands behind each number, plus the snapshot checksum.
- **CSV export** of the current view.

Every ratio, P-value and significance call is **recomputed in the browser** from the measured counts and posterior summaries
(`src/lib/selectionStats.ts`) rather than read out of the source sheet, so the thresholds move and the numbers move with them.
The recomputation is checked against the values the sheet publishes, and the agreement is reported on the page.

### Access control

The manuscript is in preparation, so the Lab is locked and the dataset is published **encrypted**. GitHub Pages is static
files with no server to check a password against, so a prompt in front of a readable file would be theatre; instead the file
itself is ciphertext:

- `public/data/selection.enc` — AES-256-GCM, key derived from a passphrase with PBKDF2-SHA256 over 600,000 iterations, the
  payload gzipped before encryption. The salt and IV are fresh per build.
- The passphrase is entered in the browser, derives the key there, and is never sent anywhere. It is remembered in
  `sessionStorage` for the tab and dropped by the **Lock** button.
- A wrong passphrase fails at the GCM authentication tag, so wrong and tampered are both rejected rather than half-decrypted.
- Neither the source snapshots nor the plaintext dataset are in this repository; the Pages workflow additionally refuses to
  publish an artifact containing `data/selection.json`.

Because the ciphertext is public, its security is the passphrase's: use a long one, and treat rotation as protecting future
publication rather than what has already been fetched.

To rebuild and republish it:

```sh
# snapshots live in ./private (gitignored), passphrase in ./.selection-passphrase or $SELECTION_PASSPHRASE
npm run data:selection    # build:selection (outside public/) then encrypt:selection
```

The dataset assertions in `tests/selection.test.ts` decrypt the published file when the passphrase is available and skip when
it is not; the statistics themselves are covered either way, and `tests/lockbox.test.ts` covers the seal/open round trip.

## Data

- The gene **catalog** — locus (Rv id), gene symbol, coordinates, strand, protein length, product description, and UniProt accession — is the
  H37Rv reference annotation, shipped as a static asset (`public/data/genes.json`). UniProt accessions come from proteome `UP000001584`, with a
  portal gene-page fallback for the rare ORF the proteome omits. Rebuild the mapping with `npm run data:uniprot` then `npm run build:data`.
- The catalog is built from the checked-in upstream snapshot at `scripts/source/H37Rv.prot_table.html`. Generated JSON records
  the schema version, canonical upstream URL, snapshot path, and SHA-256 checksum; it intentionally has no build timestamp, so
  rebuilding an unchanged snapshot is byte-for-byte reproducible.
- Per-gene **annotations, operon and TMHMM/omega figures, pN/pS and sequences** come from the TB Genome Portal enrichment
  snapshot, re-scraped with `npm run data:enrich`.
- The synthetic panels — expression heatmaps, hypoxia responses, demo essentiality tables, TnSeq fitness and protein
  biophysics — were removed from the UI and are shown on no page. What is left of the deterministic generator
  (`src/lib/derive.ts`) only backs the labelled local TMHMM/omega sketches drawn when a published portal image fails to
  load, and the positive-selection summary for a gene the enrichment snapshot has no value for. It is **representative
  demonstration data**, not experimental measurement, and nothing scored or ranked reads from it.
- The **selection dataset** (`public/data/selection.enc`) is the exception: real, unpublished analysis output, so it ships
  encrypted (see "Access control"). It is built from two snapshots kept outside the repository — `selection-db-ndb.tsv`
  (per-gene model results) and `selection-cohort.tsv` (cohort composition, aggregated; the per-isolate sheet is not used) —
  and records its own schema version, method descriptions and SHA-256 checksums of both snapshots. Like the catalog it
  carries no build timestamp, so an unchanged snapshot rebuilds to the same JSON (the ciphertext differs each time, because
  the salt and IV are fresh).

### Updating the catalog snapshot

`npm run data:check` fetches the canonical
`https://orca2.tamu.edu/U19/pages/H37Rv3.prot_table.html` source and compares its bytes with the checked-in snapshot. It never
writes files and exits nonzero when the source has drifted.

A scheduled GitHub Action runs that check every Monday. **When the protein table has drifted, or when portal enrichment is
more than seven days old**, it automatically runs `npm run data:refresh` (if needed) and `npm run data:enrich`, commits the
updated snapshot / `genes.json` / enrichment file to `main`, and redeploys Pages from that same workflow (bot pushes do not
retrigger the normal Pages workflow). You can also trigger the same job from the Actions tab, including a **force enrich**
option that re-scrapes gene pages even if the protein table is unchanged.

Locally, after reviewing an upstream change yourself:

```sh
npm run data:refresh   # replace snapshot + rebuild genes.json (keeps UniProt accessions from the mapping file)
npm run data:uniprot   # refresh ORF → UniProt accessions from UniProt + portal fallbacks
npm run data:enrich    # re-scrape annotations, pN/pS, sequences, UniProt hrefs
```

`npm run build:data` remains the offline command for rebuilding the JSON from the current checked-in snapshot.

## Development

```sh
npm ci
npm run build:data       # regenerate public/data/genes.json from scripts/source/
npm run data:selection   # rebuild + re-encrypt public/data/selection.enc (needs ./private + passphrase)
npm run data:check       # read-only comparison of the snapshot with upstream
npm test
npm run typecheck
npm run build
npm run dev
```

The Vite base, manifest scope and canonical URL all use `/genes/`.

## Deployment

The `main` branch is deployed as the standalone `Harsh4873/genes` GitHub Pages project site. The workflow verifies the test
suite, TypeScript, the 4,018-gene catalog, and the `/genes/` asset and manifest paths before publishing.

## Credit

Original portal and annotation curation by the TB Genome Portal team (Texas A&M, Harvard, Weill Cornell, UMass, Broad
Institute) and Mycobrowser (EPFL). This is an independent educational reimplementation and is not affiliated with those groups.
