import { describe, expect, it } from 'vitest';
import { parseUniprotEntry, goTermsByAspect, cleanUniprotText, pdbImageUrl } from '../src/lib/uniprot';
import { parseAlphaFoldPrediction, plddtColor } from '../src/lib/alphafold';
import { parsePartners, parseEdges, radialLayout } from '../src/lib/stringdb';
import { neighborhood, packLanes, geneArrowPath } from '../src/lib/neighborhood';
import { niceTicks } from '../src/components/ProteinPanel';
import type { Gene } from '../src/lib/types';

const entry = {
  primaryAccession: 'P9WGR1',
  entryType: 'UniProtKB reviewed (Swiss-Prot)',
  annotationScore: 5,
  proteinDescription: {
    recommendedName: { fullName: { value: 'Enoyl-[acyl-carrier-protein] reductase [NADH]' }, ecNumbers: [{ value: '1.3.1.9' }] },
  },
  comments: [
    { commentType: 'FUNCTION', texts: [{ value: 'Catalyzes the reduction of enoyl-ACP (PubMed:7599116, PubMed:9417075).' }] },
    { commentType: 'CATALYTIC ACTIVITY', reaction: { name: 'a 2,3-saturated acyl-[ACP] + NAD(+) = ...', ecNumber: '1.3.1.9' } },
    { commentType: 'SUBCELLULAR LOCATION', subcellularLocations: [{ location: { value: 'Cytoplasm' } }] },
  ],
  uniProtKBCrossReferences: [
    { database: 'GO', id: 'GO:0004318', properties: [{ key: 'GoTerm', value: 'F:enoyl-[ACP] reductase (NADH) activity' }, { key: 'GoEvidenceType', value: 'IDA:UniProtKB' }] },
    { database: 'GO', id: 'GO:0005829', properties: [{ key: 'GoTerm', value: 'C:cytosol' }, { key: 'GoEvidenceType', value: 'IEA:Ensembl' }] },
    { database: 'PDB', id: '4TRJ', properties: [{ key: 'Method', value: 'X-ray' }, { key: 'Resolution', value: '1.40 A' }] },
    { database: 'PDB', id: '1ENY', properties: [{ key: 'Method', value: 'X-ray' }, { key: 'Resolution', value: '2.20 A' }] },
    { database: 'Pfam', id: 'PF13561', properties: [{ key: 'EntryName', value: 'adh_short_C2' }] },
  ],
  features: [
    { type: 'Binding site', location: { start: { value: 20 }, end: { value: 21 } }, description: 'NAD' },
    { type: 'Helix', location: { start: { value: 30 }, end: { value: 40 } } },
    { type: 'Chain', location: { start: { value: 1 }, end: { value: 269 } } },
  ],
  sequence: { length: 269 },
};

describe('UniProt entry parsing', () => {
  it('pulls function, GO, structures, domains and drawable features', () => {
    const s = parseUniprotEntry(entry)!;
    expect(s.reviewed).toBe(true);
    expect(s.name).toMatch(/reductase/);
    expect(s.ecNumbers).toEqual(['1.3.1.9']);
    expect(s.functionText[0]).toBe('Catalyzes the reduction of enoyl-ACP.');
    expect(s.locations).toEqual(['Cytoplasm']);
    expect(s.go[0]).toMatchObject({ id: 'GO:0004318', aspect: 'F', evidence: 'IDA', experimental: true });
    expect(goTermsByAspect(s.go).C).toHaveLength(1);
    expect(s.pdb.map((p) => p.id)).toEqual(['4TRJ', '1ENY']);
    expect(s.domains[0]).toMatchObject({ db: 'Pfam', name: 'adh_short_C2' });
    expect(s.features.map((f) => f.type)).toEqual(['Binding site', 'Helix']);
    expect(s.length).toBe(269);
  });
  it('rejects entries without an accession and cleans evidence tails', () => {
    expect(parseUniprotEntry({})).toBeNull();
    expect(cleanUniprotText('Binds DNA {ECO:0000255|HAMAP-Rule:MF_00377}.')).toBe('Binds DNA.');
    expect(pdbImageUrl('4TRJ')).toContain('/4trj_deposited_chain_front_image-200x200.png');
  });
});

describe('AlphaFold prediction parsing', () => {
  it('keeps the F1 model and only AlphaFold file links', () => {
    const m = parseAlphaFoldPrediction(
      [
        {
          uniprotAccession: 'O53611',
          entryId: 'AF-O53611-F1',
          latestVersion: 6,
          globalMetricValue: 96,
          pdbUrl: 'https://alphafold.ebi.ac.uk/files/AF-O53611-F1-model_v6.pdb',
          paeImageUrl: 'https://evil.example/pae.png',
          fractionPlddtVeryHigh: 0.9,
          fractionPlddtConfident: 0.07,
          fractionPlddtLow: 0.02,
          fractionPlddtVeryLow: 0.01,
        },
      ],
      'O53611',
    )!;
    expect(m.entryId).toBe('AF-O53611-F1');
    expect(m.paeImageUrl).toBeNull();
    expect(m.fractions?.veryHigh).toBe(0.9);
    expect(parseAlphaFoldPrediction([{ pdbUrl: 'http://x/y.pdb' }], 'O53611')).toBeNull();
    expect(plddtColor(95)).toBe('#0053d6');
    expect(plddtColor(30)).toBe('#ff7d45');
  });
});

describe('STRING parsing', () => {
  const raw = [
    { stringId_A: '83332.Rv1484', stringId_B: '83332.Rv2245', preferredName_A: 'inhA', preferredName_B: 'kasA', score: 0.999, dscore: 0.9, tscore: 0.96, escore: 0 },
    { stringId_A: '83332.Rv1484', stringId_B: '83332.Rv1483', preferredName_A: 'inhA', preferredName_B: 'fabG1', score: 0.996, nscore: 0.8 },
    { stringId_A: '83332.Rv1484', stringId_B: '83332.Rv2245', preferredName_A: 'inhA', preferredName_B: 'kasA', score: 0.5 },
  ];
  it('dedupes partners, sorts by score and names evidence', () => {
    const p = parsePartners(raw, 'Rv1484');
    expect(p.map((x) => x.orf)).toEqual(['Rv2245', 'Rv1483']);
    expect(p[0].evidence).toEqual(['Databases', 'Text mining']);
  });
  it('keeps only edges between members, once each', () => {
    const edges = parseEdges([...raw, { stringId_A: '83332.Rv2245', stringId_B: '83332.Rv1484', score: 0.9 }, { stringId_A: '83332.Rv9999', stringId_B: '83332.Rv1484', score: 0.9 }], new Set(['Rv1484', 'Rv2245', 'Rv1483']));
    expect(edges).toHaveLength(2);
    const pts = radialLayout(4, 0, 0, 10);
    expect(pts[0].y).toBeCloseTo(-10);
  });
});

const g = (orf: string, start: number, end: number, strand: '+' | '-'): Gene =>
  ({ orf, gene: null, name: orf, start, end, strand, length: 1, bp: end - start + 1, annotation: '', category: 'unclassified', uniprot: null }) as Gene;

describe('genome neighbourhood', () => {
  const genes = [g('Rv1', 100, 900, '+'), g('Rv2', 800, 2000, '+'), g('Rv3', 2100, 3000, '-'), g('Rv4', 9000, 9900, '+')];
  it('windows around the gene and packs overlapping genes into lanes', () => {
    const w = neighborhood(genes, genes[2], 1500);
    expect(w.genes.map((x) => x.orf)).toEqual(['Rv2', 'Rv3']);
    const lanes = packLanes(genes);
    expect(lanes.get('Rv1')).toBe(0);
    expect(lanes.get('Rv2')).toBe(1);
    expect(lanes.get('Rv4')).toBe(0);
    expect(geneArrowPath(0, 100, 10, 14, '+')).toMatch(/^M0,3 H90 L100,10/);
  });
  it('picks readable ruler ticks', () => {
    expect(niceTicks(269)).toEqual([1, 50, 100, 150, 200, 250, 269]);
  });
});

import { filterPapers, highlight, highlightTerms, NO_FILTERS, toBibtex, toRis, topKeywords, yearBins } from '../src/lib/paperTools';
import { plainAbstract, toPaper } from '../src/lib/literature';

describe('paper tools', () => {
  const a = toPaper({
    id: '1', source: 'MED', pmid: '1', doi: '10.1/x', title: 'InhA and isoniazid resistance', authorString: 'Smith J, Doe A.',
    journalTitle: 'J Bact', pubYear: '1998', isOpenAccess: 'Y', pubTypeList: { pubType: ['Review'] },
    abstractText: '<h4>Background</h4>Mutations in <i>inhA</i> &amp; katG.', keywordList: { keyword: ['isoniazid', 'InhA'] },
    meshHeadingList: { meshHeading: [{ descriptorName: 'Drug Resistance' }] },
  })!;
  const b = toPaper({ id: '2', source: 'PPR', title: 'A preprint on inhA', pubYear: '2024', keywordList: { keyword: ['isoniazid'] } })!;
  it('parses abstracts, keywords and review type from Europe PMC', () => {
    expect(a.abstract).toBe('Background Mutations in inhA & katG.');
    expect(a.isReview).toBe(true);
    expect(a.keywords).toEqual(['isoniazid', 'InhA', 'Drug Resistance']);
    expect(plainAbstract('')).toBeNull();
  });
  it('filters, bins years and finds shared topics', () => {
    expect(filterPapers([a, b], { ...NO_FILTERS, noPreprints: true })).toEqual([a]);
    expect(filterPapers([a, b], { ...NO_FILTERS, text: 'katg' })).toEqual([a]);
    expect(filterPapers([a, b], { ...NO_FILTERS, yearFrom: 2020, yearTo: 2025 })).toEqual([b]);
    const bins = yearBins([a, b]);
    expect(bins[0]).toMatchObject({ from: 1995, count: 1 });
    expect(bins.at(-1)).toMatchObject({ to: 2024, count: 1 });
    expect(topKeywords([a, b])).toEqual([{ term: 'isoniazid', count: 2 }]);
  });
  it('highlights gene names as whole words only', () => {
    const terms = highlightTerms([g('Rv1484', 1, 2, '+')].map((x) => ({ ...x, gene: 'inhA' })), 'isoniazid');
    const segs = highlight('inhA, inhAB and Rv1484 vs isoniazid', terms);
    expect(segs.filter((s) => s.hit).map((s) => s.text)).toEqual(['inhA', 'Rv1484', 'isoniazid']);
  });
  it('exports BibTeX and RIS', () => {
    const bib = toBibtex([a, a]);
    expect(bib).toContain('@article{smith1998,');
    expect(bib).toContain('@article{smith1998a,');
    expect(bib).toContain('author = {Smith J and Doe A}');
    const ris = toRis([b]);
    expect(ris.split('\r\n')[0]).toBe('TY  - UNPB');
    expect(ris).toContain('ER  - ');
  });
});
