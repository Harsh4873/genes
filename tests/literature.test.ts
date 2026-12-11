import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Gene } from '../src/lib/types';
import {
  doiUrlFor,
  geneQuery,
  genesQuery,
  keywordTokens,
  literatureElsewhere,
  literatureSearch,
  literatureSets,
  MAX_LITERATURE_GENES,
  pmcUrlFor,
  pubmedUrlFor,
  termQuery,
  toPaper,
  geneLiterature,
  parsePubmedXml,
  pubmedQuery,
} from '../src/lib/literature';

function g(over: Partial<Gene> & { orf: string }): Gene {
  return {
    gene: null,
    name: over.gene ?? over.orf,
    start: 1,
    end: 100,
    strand: '+',
    length: 30,
    bp: 100,
    annotation: 'x',
    category: 'information',
    uniprot: null,
    ...over,
  };
}

describe('literature query builders', () => {
  const dnaA = g({ orf: 'Rv0001', gene: 'dnaA', uniprot: 'P9WNW3' });

  it('scopes identifiers to title/abstract and includes the UniProt accession', () => {
    expect(geneQuery(dnaA)).toBe(
      '(TITLE_ABS:"Rv0001" OR TITLE_ABS:"dnaA" OR TITLE_ABS:"P9WNW3") AND (tuberculosis OR mycobacterium)',
    );
  });

  it('ANDs extra terms onto the gene query', () => {
    expect(geneQuery(dnaA, 'title-abstract', 'rifampin')).toBe(
      '(TITLE_ABS:"Rv0001" OR TITLE_ABS:"dnaA" OR TITLE_ABS:"P9WNW3") AND (tuberculosis OR mycobacterium) AND TITLE_ABS:"rifampin"',
    );
    expect(genesQuery([dnaA], 'title-abstract', 'rifampin')).toBe(geneQuery(dnaA, 'title-abstract', 'rifampin'));
    expect(geneQuery(dnaA, 'full-text', 'rifampin essential')).toContain('"rifampin"');
    expect(geneQuery(dnaA, 'full-text', 'rifampin essential')).toContain('"essential"');
    expect(geneQuery(dnaA, 'full-text', 'rifampin essential')).toContain(' AND ');
  });

  it('ORs two genes and ANDs two keywords', () => {
    const katG = g({ orf: 'Rv1908c', gene: 'katG', uniprot: 'P9WIE5' });
    expect(genesQuery([dnaA, katG], 'title-abstract', 'rifampin essential')).toBe(
      '((TITLE_ABS:"Rv0001" OR TITLE_ABS:"dnaA" OR TITLE_ABS:"P9WNW3") OR (TITLE_ABS:"Rv1908c" OR TITLE_ABS:"katG" OR TITLE_ABS:"P9WIE5")) AND (tuberculosis OR mycobacterium) AND TITLE_ABS:"rifampin" AND TITLE_ABS:"essential"',
    );
  });

  it('keeps commas inside a token and does not treat quotes as syntax', () => {
    expect(keywordTokens('  rifampin   essential  ')).toEqual(['rifampin', 'essential']);
    expect(keywordTokens(' \n\t ')).toEqual([]);
    expect(keywordTokens('rifampin, essential')).toEqual(['rifampin,', 'essential']);
    expect(keywordTokens('"rifampin"')).toEqual(['"rifampin"']);
    expect(keywordTokens('"rifampin essential"')).toEqual(['"rifampin', 'essential"']);
    expect(geneQuery(dnaA, 'title-abstract', 'rifampin, essential')).toContain('TITLE_ABS:"rifampin,"');
  });

  it('builds an organism-scoped term query when there is no gene', () => {
    expect(termQuery('essential')).toBe('TITLE_ABS:"essential" AND (tuberculosis OR mycobacterium)');
  });

  it('exposes PubMed, PMC and DOI deep-links from parsed metadata', () => {
    const paper = toPaper({
      id: '123',
      source: 'MED',
      pmid: '8733228',
      pmcid: 'PMC123',
      doi: '10.1111/example',
      title: 'A paper about dnaA.',
      authorString: 'Salazar L.',
      journalTitle: 'Mol. Microbiol.',
      pubYear: '1996',
      citedByCount: 12,
      isOpenAccess: 'Y',
    });
    expect(paper).toMatchObject({
      pmid: '8733228',
      pmcid: 'PMC123',
      doi: '10.1111/example',
      pubmedUrl: pubmedUrlFor('8733228'),
      pmcUrl: pmcUrlFor('PMC123'),
      doiUrl: doiUrlFor('10.1111/example'),
      url: doiUrlFor('10.1111/example'),
      authors: 'Salazar L.',
    });
    expect(paper?.europepmcUrl).toBe('https://europepmc.org/article/MED/123');
  });

  it('offers PubMed, PMC, UniProt, Mycobrowser and portal search chips', () => {
    const ids = literatureElsewhere(dnaA, 'rifampin').map((link) => link.id);
    expect(ids).toEqual(['pubmed', 'pmc', 'europepmc', 'uniprot', 'mycobrowser', 'tbportal']);
    expect(literatureElsewhere(dnaA, 'rifampin').find((l) => l.id === 'uniprot')?.href).toContain('P9WNW3');
  });
});

describe('geneLiterature merge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps Europe PMC ranking and citation ids when UniProt adds overlapping refs', async () => {
    const epmc = {
      hitCount: 1,
      resultList: {
        result: [
          {
            id: '1',
            source: 'MED',
            pmid: '8733228',
            title: 'Organization of the origins of replication',
            citedByCount: 400,
            doi: '10.1111/j.1365-2958.1996.tb02617.x',
          },
        ],
      },
    };
    const uniprot = {
      references: [
        {
          citation: {
            title: 'Organization of the origins of replication',
            citationCrossReferences: [
              { database: 'PubMed', id: '8733228' },
              { database: 'DOI', id: '10.1111/j.1365-2958.1996.tb02617.x' },
            ],
            authors: ['Salazar L.'],
            journal: 'Mol. Microbiol.',
            publicationDate: '1996',
          },
        },
        {
          citation: {
            title: 'A UniProt-only nucleotide sequence submission',
            citationCrossReferences: [{ database: 'PubMed', id: '99999999' }],
            publicationDate: '1995',
          },
        },
      ],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('europepmc')) {
        return { ok: true, json: async () => epmc } as Response;
      }
      if (url.includes('uniprot.org')) {
        return { ok: true, json: async () => uniprot } as Response;
      }
      throw new Error(url);
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await geneLiterature(g({ orf: 'Rv0001', gene: 'dnaA', uniprot: 'P9WNW3' }), { limit: 5, sort: 'cited' });
    expect(result.papers[0]?.pmid).toBe('8733228');
    expect(result.papers[0]?.citedBy).toBe(400);
    expect(result.papers[0]?.origins).toEqual(['europepmc', 'uniprot']);
    expect(result.papers.some((p) => p.pmid === '99999999')).toBe(true);
    expect(result.backends).toEqual(['europepmc', 'uniprot']);
  });
});

describe('literatureSearch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const dnaA = g({ orf: 'Rv0001', gene: 'dnaA', uniprot: 'P9WNW3' });
  const katG = g({ orf: 'Rv1908c', gene: 'katG', uniprot: 'P9WIE5' });

  function epmcBody() {
    return {
      hitCount: 7,
      resultList: {
        result: [
          {
            id: '1',
            source: 'MED',
            pmid: '111',
            title: 'Europe PMC paper about dnaA',
            citedByCount: 9,
            doi: '10.1000/epmc',
          },
        ],
      },
    };
  }

  it('queries Europe PMC for both genes and both keywords, UniProt per accession, and OpenAlex once', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('europepmc')) return { ok: true, json: async () => epmcBody() } as Response;
      if (url.includes('uniprot.org')) return { ok: true, json: async () => ({ references: [] }) } as Response;
      if (url.includes('openalex.org')) {
        return {
          ok: true,
          json: async () => ({
            results: [
              {
                id: 'https://openalex.org/W1',
                doi: 'https://doi.org/10.2000/new',
                title: 'dnaA and katG in tuberculosis',
                publication_year: 2024,
                cited_by_count: 1,
                authorships: [{ author: { display_name: 'A. Author' } }],
                primary_location: { source: { display_name: 'Journal' } },
                open_access: { is_oa: true },
                ids: { doi: 'https://doi.org/10.2000/new' },
                abstract_inverted_index: { rifampin: [0], essential: [1] },
              },
              {
                id: 'https://openalex.org/W2',
                title: 'Unrelated tuberculosis paper',
                publication_year: 2020,
                cited_by_count: 3,
                abstract_inverted_index: { tuberculosis: [0] },
              },
              {
                id: 'https://openalex.org/W3',
                title: 'dnaA tuberculosis',
                publication_year: 2021,
                cited_by_count: 2,
                abstract_inverted_index: { rifampin: [0] },
              },
            ],
          }),
        } as Response;
      }
      throw new Error(url);
    }));

    const result = await literatureSearch([dnaA, katG], 'rifampin essential', { limit: 25, sort: 'relevance' });
    const epmc = urls.find((url) => url.includes('europepmc'));
    expect(epmc).toBeTruthy();
    const query = new URL(epmc!).searchParams.get('query') ?? '';
    expect(query).toContain('Rv0001');
    expect(query).toContain('Rv1908c');
    expect(query).toContain('dnaA');
    expect(query).toContain('katG');
    expect(query).toContain('TITLE_ABS:"rifampin"');
    expect(query).toContain('TITLE_ABS:"essential"');
    const uniprot = urls.filter((url) => url.includes('uniprot.org'));
    expect(uniprot.some((url) => url.includes('P9WNW3'))).toBe(true);
    expect(uniprot.some((url) => url.includes('P9WIE5'))).toBe(true);
    const alex = urls.filter((url) => url.includes('openalex.org'));
    expect(alex).toHaveLength(1);
    const alexUrl = new URL(alex[0]);
    const search = alexUrl.searchParams.get('search') ?? '';
    expect(search).toContain('dnaA');
    expect(search).toContain('katG');
    expect(search).toContain('rifampin');
    expect(search).toContain('essential');
    expect(search).toContain('tuberculosis');
    expect(alexUrl.searchParams.get('per-page')).toBe('25');
    expect(alexUrl.searchParams.get('select')).toContain('abstract_inverted_index');
    expect(alexUrl.searchParams.get('mailto')).toBeNull();
    expect(alexUrl.toString().toLowerCase()).not.toContain('mailto');
    expect(result.count).toBe(7);
    expect(result.papers.some((paper) => paper.doi === '10.2000/new')).toBe(true);
    expect(result.papers.some((paper) => paper.title.startsWith('Unrelated'))).toBe(false);
    expect(result.papers.some((paper) => paper.title === 'dnaA tuberculosis')).toBe(false);
    expect(result.papers[0]?.pmid).toBe('111');
  });

  it('returns Europe PMC papers when OpenAlex responds 429', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('europepmc')) return { ok: true, json: async () => epmcBody() } as Response;
      if (url.includes('uniprot.org')) return { ok: true, json: async () => ({ references: [] }) } as Response;
      if (url.includes('openalex.org')) {
        return {
          ok: false,
          status: 429,
          json: async () => {
            throw new Error('should not read a 429 body');
          },
        } as unknown as Response;
      }
      throw new Error(url);
    }));

    const result = await literatureSearch([dnaA], '', { sort: 'cited' });
    expect(result.papers.map((paper) => paper.pmid)).toEqual(['111']);
    expect(result.count).toBe(7);
    expect(result.backends).toEqual(['europepmc']);
  });

  it('falls back to UniProt and OpenAlex papers when Europe PMC keeps failing', async () => {
    let epmcCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('europepmc')) {
        epmcCalls += 1;
        return { ok: false, status: 503, json: async () => ({}) } as unknown as Response;
      }
      if (url.includes('uniprot.org')) {
        return {
          ok: true,
          json: async () => ({
            references: [
              { citation: { title: 'A UniProt cited paper', citationCrossReferences: [{ database: 'PubMed', id: '222' }], publicationDate: '2001' } },
            ],
          }),
        } as Response;
      }
      if (url.includes('openalex.org')) return { ok: true, status: 200, json: async () => ({ results: [] }) } as unknown as Response;
      throw new Error(url);
    }));

    const result = await literatureSearch([dnaA], '', { sort: 'cited' });
    expect(epmcCalls).toBe(2);
    expect(result.papers.map((paper) => paper.pmid)).toEqual(['222']);
    expect(result.count).toBe(1);
    expect(result.notice).toMatch(/Europe PMC/);
  });

  it('still reports the Europe PMC error when no other source has papers', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('europepmc')) return { ok: false, status: 503, json: async () => ({}) } as unknown as Response;
      if (url.includes('uniprot.org')) return { ok: true, json: async () => ({ references: [] }) } as Response;
      if (url.includes('openalex.org')) return { ok: true, status: 200, json: async () => ({ results: [] }) } as unknown as Response;
      throw new Error(url);
    }));

    await expect(literatureSearch([dnaA], '', { sort: 'cited' })).rejects.toThrow('HTTP 503');
  });

  it('caps UniProt fan-out at 12 genes', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('europepmc')) return { ok: true, json: async () => epmcBody() } as Response;
      if (url.includes('uniprot.org')) return { ok: true, json: async () => ({ references: [] }) } as Response;
      if (url.includes('openalex.org')) return { ok: true, json: async () => ({ results: [] }) } as Response;
      throw new Error(url);
    }));

    const genes = Array.from({ length: MAX_LITERATURE_GENES + 1 }, (_, index) => g({
      orf: `Rv${String(index + 1).padStart(4, '0')}`,
      gene: `g${index}`,
      uniprot: `P9${String.fromCharCode(65 + index)}AA${index % 10}`,
    }));
    await literatureSearch(genes, '', { sort: 'cited' });
    const uniprot = urls.filter((url) => url.includes('uniprot.org'));
    expect(uniprot).toHaveLength(MAX_LITERATURE_GENES);
    const query = new URL(urls.find((url) => url.includes('europepmc'))!).searchParams.get('query') ?? '';
    expect(query).not.toContain('Rv0013');
    expect(urls.filter((url) => url.includes('openalex.org'))).toHaveLength(1);
  });

  it('reuses one UniProt pass and one OpenAlex request across the three sets', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('europepmc')) return { ok: true, json: async () => epmcBody() } as Response;
      if (url.includes('P9WIE5')) return { ok: false, status: 500, json: async () => ({}) } as Response;
      if (url.includes('uniprot.org')) {
        return {
          ok: true,
          json: async () => ({
            references: [
              {
                citation: {
                  title: 'dnaA only',
                  citationCrossReferences: [{ database: 'PubMed', id: '222' }],
                },
              },
              {
                citation: {
                  title: 'katG rifampin essential',
                  citationCrossReferences: [{ database: 'PubMed', id: '333' }],
                },
              },
            ],
          }),
        } as Response;
      }
      if (url.includes('openalex.org')) return { ok: true, json: async () => ({ results: [] }) } as Response;
      throw new Error(url);
    }));

    const result = await literatureSets([dnaA, katG], 'rifampin essential', { limit: 5, sort: 'relevance' });
    expect(result.single).toBeNull();
    expect(urls.filter((url) => url.includes('openalex.org'))).toHaveLength(1);
    expect(urls.filter((url) => url.includes('uniprot.org'))).toHaveLength(2);
    expect(urls.filter((url) => url.includes('europepmc.org') || url.includes('europepmc'))).toHaveLength(3);
    expect(result.sets?.combined.papers.some((paper) => paper.pmid === '111')).toBe(true);
    expect(result.sets?.combined.papers.some((paper) => paper.pmid === '333')).toBe(true);
    expect(result.sets?.combined.papers.some((paper) => paper.pmid === '222')).toBe(false);
    expect(result.sets?.gene.papers.some((paper) => paper.pmid === '222')).toBe(true);
    expect(result.sets?.gene.papers.some((paper) => paper.pmid === '333')).toBe(true);
    expect(result.sets?.combined.count).toBe(7);
  });
});

const PUBMED_XML = `<?xml version="1.0" ?>
<PubmedArticleSet>
<PubmedArticle>
  <MedlineCitation Status="MEDLINE" Owner="NLM">
    <PMID Version="1">8284673</PMID>
    <Article PubModel="Print">
      <Journal>
        <JournalIssue CitedMedium="Print"><PubDate><Year>1994</Year><Month>Jan</Month></PubDate></JournalIssue>
        <Title>Science (New York, N.Y.)</Title>
        <ISOAbbreviation>Science</ISOAbbreviation>
      </Journal>
      <ArticleTitle>inhA, a gene encoding a target for isoniazid &amp; ethionamide in <i>Mycobacterium tuberculosis</i>.</ArticleTitle>
      <Abstract>
        <AbstractText Label="BACKGROUND">Isoniazid is widely used.</AbstractText>
        <AbstractText Label="RESULTS">InhA is a target.</AbstractText>
      </Abstract>
      <AuthorList CompleteYN="Y">
        <Author ValidYN="Y"><LastName>Banerjee</LastName><ForeName>A</ForeName><Initials>A</Initials></Author>
        <Author ValidYN="Y"><CollectiveName>TB Consortium</CollectiveName></Author>
      </AuthorList>
      <PublicationTypeList><PublicationType UI="D016428">Journal Article</PublicationType><PublicationType UI="D016454">Review</PublicationType></PublicationTypeList>
    </Article>
    <MeshHeadingList><MeshHeading><DescriptorName UI="D007538" MajorTopicYN="N">Isoniazid</DescriptorName></MeshHeading></MeshHeadingList>
  </MedlineCitation>
  <PubmedData>
    <ArticleIdList>
      <ArticleId IdType="pubmed">8284673</ArticleId>
      <ArticleId IdType="doi">10.1126/science.8284673</ArticleId>
      <ArticleId IdType="pmc">PMC123</ArticleId>
    </ArticleIdList>
    <ReferenceList><Reference><ArticleIdList><ArticleId IdType="doi">10.9999/other</ArticleId></ArticleIdList></Reference></ReferenceList>
  </PubmedData>
</PubmedArticle>
<PubmedArticle>
  <MedlineCitation><PMID Version="1">111</PMID><Article><Journal><JournalIssue><PubDate><MedlineDate>2019 Nov-Dec</MedlineDate></PubDate></JournalIssue><Title>J</Title></Journal>
  <ArticleTitle>Europe PMC paper about dnaA</ArticleTitle></Article></MedlineCitation>
  <PubmedData><ArticleIdList><ArticleId IdType="pubmed">111</ArticleId></ArticleIdList></PubmedData>
</PubmedArticle>
</PubmedArticleSet>`;

describe('PubMed live search', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const dnaA = g({ orf: 'Rv0001', gene: 'dnaA', uniprot: 'P9WNW3' });

  it('builds a title/abstract PubMed query with the organism and keywords', () => {
    expect(pubmedQuery([dnaA], 'title-abstract', 'rifampin')).toBe(
      '("Rv0001"[tiab] OR "dnaA"[tiab] OR "P9WNW3"[tiab]) AND (tuberculosis OR mycobacterium) AND "rifampin"[tiab]',
    );
    expect(pubmedQuery([dnaA], 'full-text')).toBe('("Rv0001" OR "dnaA" OR "P9WNW3") AND (tuberculosis OR mycobacterium)');
  });

  it('parses efetch XML without picking up reference-list ids', () => {
    const [first, second] = parsePubmedXml(PUBMED_XML);
    expect(first.pmid).toBe('8284673');
    expect(first.title).toBe('inhA, a gene encoding a target for isoniazid & ethionamide in Mycobacterium tuberculosis');
    expect(first.abstract).toBe('BACKGROUND: Isoniazid is widely used. RESULTS: InhA is a target.');
    expect(first.authors).toBe('Banerjee A, TB Consortium');
    expect(first.journal).toBe('Science');
    expect(first.year).toBe('1994');
    expect(first.doi).toBe('10.1126/science.8284673');
    expect(first.pmcid).toBe('PMC123');
    expect(first.isReview).toBe(true);
    expect(first.keywords).toContain('Isoniazid');
    expect(first.origins).toEqual(['pubmed']);
    expect(second.year).toBe('2019');
    expect(second.doi).toBeNull();
  });

  function pubmedFetch(url: string): Response | null {
    if (url.includes('esearch.fcgi')) {
      return { ok: true, json: async () => ({ esearchresult: { count: '42', idlist: ['111', '8284673'] } }) } as Response;
    }
    if (url.includes('efetch.fcgi')) return { ok: true, text: async () => PUBMED_XML } as Response;
    return null;
  }

  it('merges live PubMed papers into the Europe PMC list and reports both sources', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const pm = pubmedFetch(url);
      if (pm) return pm;
      if (url.includes('europepmc')) {
        return {
          ok: true,
          json: async () => ({ hitCount: 7, resultList: { result: [{ id: '1', source: 'MED', pmid: '111', title: 'Europe PMC paper about dnaA', citedByCount: 9 }] } }),
        } as Response;
      }
      if (url.includes('uniprot.org')) return { ok: true, json: async () => ({ references: [] }) } as Response;
      if (url.includes('openalex.org')) return { ok: true, json: async () => ({ results: [] }) } as Response;
      throw new Error(url);
    }));

    const result = await literatureSearch([dnaA], '', { sort: 'cited' });
    const esearch = new URL(urls.find((url) => url.includes('esearch.fcgi'))!);
    expect(esearch.searchParams.get('term')).toContain('"dnaA"[tiab]');
    expect(esearch.toString()).not.toContain('email');
    expect(result.papers[0]?.pmid).toBe('111');
    expect(result.papers[0]?.origins).toEqual(['europepmc', 'pubmed']);
    expect(result.papers.some((paper) => paper.pmid === '8284673')).toBe(true);
    expect(result.count).toBe(7);
    expect(result.backends).toContain('pubmed');
    expect(result.sources?.find((src) => src.id === 'pubmed')).toEqual({ id: 'pubmed', ok: true, count: 42 });
    expect(result.notice).toBeUndefined();
  });

  it('ranks by PubMed when Europe PMC is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const pm = pubmedFetch(url);
      if (pm) return pm;
      if (url.includes('europepmc')) return { ok: false, status: 503, json: async () => ({}) } as unknown as Response;
      if (url.includes('uniprot.org')) return { ok: true, json: async () => ({ references: [] }) } as Response;
      if (url.includes('openalex.org')) return { ok: true, json: async () => ({ results: [] }) } as Response;
      throw new Error(url);
    }));

    const result = await literatureSearch([dnaA], '', { sort: 'cited' });
    expect(result.papers.map((paper) => paper.pmid)).toEqual(['111', '8284673']);
    expect(result.count).toBe(42);
    expect(result.backends[0]).toBe('pubmed');
    expect(result.backends).not.toContain('europepmc');
    expect(result.notice).toMatch(/live PubMed search/);
    expect(result.sources?.find((src) => src.id === 'europepmc')?.ok).toBe(false);
  });
});
