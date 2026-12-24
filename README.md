# MtbScope

A browser for the *Mycobacterium tuberculosis* H37Rv genome: look up any of the 4,018 protein-coding genes, read what is known about it, compare genes side by side, and search the literature.

https://harsh.bet/genes/

## What it does

- Search by Rv number, gene symbol or product text, with a genome ring and a filterable browser over the whole catalog.
- A gene page gathers the annotation from five databases, the locus and operon, membrane topology, positive selection, pN/pS by lineage, the sequence, KEGG maps, the AlphaFold model, STRING partners and the papers.
- Compare up to eight genes in aligned columns, shareable by URL.
- GeneLookup searches Europe PMC, PubMed, UniProt and OpenAlex live, and GenePrioritize ranks the genome on measured signals.
- No backend, no accounts, no tracking. Live data is fetched from public APIs by the browser.

## Run it

```sh
npm ci
npm run build:data   # rebuild public/data/genes.json from the checked-in snapshot
npm run dev
```

Checks before publishing:

```sh
npm test
npm run typecheck
npm run build
```

## Data

| Part | Where it comes from |
| --- | --- |
| Gene catalog (`public/data/genes.json`) | H37Rv reference annotation, built from `scripts/source/H37Rv.prot_table.html` |
| Annotations, operon and TMHMM figures, pN/pS, sequences | TB Genome Portal enrichment snapshot (`npm run data:enrich`) |
| KEGG index (`public/data/kegg.json`) | Built in CI from the KEGG REST API, cached weekly |
| UniProt, AlphaFold, PDBe, STRING, papers | Fetched live in the browser |

Functional classes are assigned here by a keyword rule over the product description (`scripts/build-dataset.mjs`); they approximate the curated TubercuList categories rather than reproducing them.

`src/lib/derive.ts` is deterministic demonstration data. It only draws a labelled sketch when a published portal figure fails to load, and nothing scored or ranked reads from it.

A scheduled workflow checks the upstream protein table every Monday, re-scrapes the portal when it has drifted, and redeploys.

### Selection Lab

A differential-selection workspace comparing two cohorts of clinical isolates gene by gene. The study is unpublished, so the dataset ships encrypted (AES-256-GCM, key derived in the browser from a passphrase) and the page is hidden while `SELECTION_VISIBLE` is false. The ranking treats its signals as missing rather than zero while it is locked.

Rebuild and re-encrypt it from snapshots kept outside the repository:

```sh
npm run data:selection
```

## Deploy

A push to `main` runs the checks and publishes to GitHub Pages.
