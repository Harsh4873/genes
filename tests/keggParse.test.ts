import { describe, expect, it } from 'vitest';
import {
  buildKeggIndex,
  cleanPathwayTitle,
  isOverviewMap,
  parseKgml,
  parseTsvPairs,
  pathwayNumber,
  safeKeggImage,
} from '../src/lib/keggParse';

const KGML = `<?xml version="1.0"?>
<!DOCTYPE pathway SYSTEM "https://www.kegg.jp/kegg/xml/KGML_v0.7.2_.dtd">
<pathway name="path:mtu00020" org="mtu" number="00020"
         title="Citrate cycle (TCA cycle)"
         image="https://www.kegg.jp/kegg/pathway/mtu/mtu00020.png"
         link="https://www.kegg.jp/kegg-bin/show_pathway?mtu00020">
    <entry id="17" name="mtu:Rv0066c mtu:Rv3339c" type="gene" reaction="rn:R00267"
        link="https://www.kegg.jp/dbget-bin/www_bget?mtu:Rv0066c+mtu:Rv3339c">
        <graphics name="icd2, icd1..." fgcolor="#000000" bgcolor="#BFFFBF"
             type="rectangle" x="785" y="413" width="46" height="17"/>
    </entry>
    <entry id="18" name="cpd:C00311" type="compound"
        link="https://www.kegg.jp/dbget-bin/www_bget?C00311">
        <graphics name="C00311" type="circle" x="700" y="400" width="8" height="8"/>
    </entry>
    <entry id="19" name="mtu:Rv1248c" type="gene">
        <graphics name="kgd" type="rectangle" x="600" y="500" width="46" height="17"/>
        <graphics name="kgd" type="rectangle" x="900" y="500" width="46" height="17"/>
    </entry>
    <entry id="20" name="ko:K00001" type="ortholog">
        <graphics name="K00001" type="rectangle" x="10" y="10" width="46" height="17"/>
    </entry>
    <entry id="21" name="mtu:Rv9999" type="gene">
        <graphics name="x" type="line" coords="1,2,3,4"/>
    </entry>
</pathway>`;

describe('KEGG parsing', () => {
  it('splits tab-separated REST output', () => {
    expect(parseTsvPairs('mtu:Rv0001\tpath:mtu03030\n\nbad line\nmtu:Rv0002\tpath:mtu03030\n')).toEqual([
      ['mtu:Rv0001', 'path:mtu03030'],
      ['mtu:Rv0002', 'path:mtu03030'],
    ]);
  });

  it('reads pathway numbers and titles', () => {
    expect(pathwayNumber('path:mtu00020')).toBe('00020');
    expect(pathwayNumber('mtu01100')).toBe('01100');
    expect(pathwayNumber('nonsense')).toBeNull();
    expect(isOverviewMap('01100')).toBe(true);
    expect(isOverviewMap('01200')).toBe(true);
    expect(isOverviewMap('00020')).toBe(false);
    expect(cleanPathwayTitle('Citrate cycle (TCA cycle) - Mycobacterium tuberculosis H37Rv')).toBe('Citrate cycle (TCA cycle)');
  });

  it('keeps only https images on KEGG hosts', () => {
    expect(safeKeggImage('http://www.kegg.jp/kegg/pathway/mtu/mtu00020.png')).toBe('https://www.kegg.jp/kegg/pathway/mtu/mtu00020.png');
    expect(safeKeggImage('https://evil.example/x.png')).toBeNull();
    expect(safeKeggImage('javascript:alert(1)')).toBeNull();
    expect(safeKeggImage(null)).toBeNull();
  });

  it('extracts gene boxes from KGML', () => {
    const parsed = parseKgml(KGML);
    expect(parsed.title).toBe('Citrate cycle (TCA cycle)');
    expect(parsed.image).toBe('https://www.kegg.jp/kegg/pathway/mtu/mtu00020.png');
    expect(parsed.boxes).toEqual([
      [785, 413, 46, 17, ['Rv0066c', 'Rv3339c']],
      [600, 500, 46, 17, ['Rv1248c']],
      [900, 500, 46, 17, ['Rv1248c']],
    ]);
  });

  it('builds a compact index restricted to catalog ORFs', () => {
    const index = buildKeggIndex({
      org: 'mtu',
      builtAt: '2026-12-11T00:00:00.000Z',
      pathwayList: 'path:mtu00020\tCitrate cycle (TCA cycle) - Mycobacterium tuberculosis H37Rv\npath:mtu01100\tMetabolic pathways - Mycobacterium tuberculosis H37Rv\n',
      pathwayLinks: 'mtu:Rv0066c\tpath:mtu01100\nmtu:Rv0066c\tpath:mtu00020\nmtu:Rv3339c\tpath:mtu00020\nmtu:Rv1248c\tpath:mtu00020\n',
      koLinks: 'mtu:Rv0066c\tko:K00031\nmtu:Rv3339c\tko:K00031\n',
      ecLinks: 'mtu:Rv0066c\tec:1.1.1.42\n',
      koList: 'ko:K00031\tIDH1, IDH2, icd; isocitrate dehydrogenase [EC:1.1.1.42]\nko:K99999\tunused\n',
      kgml: new Map([['00020', KGML]]),
      orfs: new Set(['Rv0066c', 'Rv1248c']),
    });
    expect(index.genes.Rv0066c).toEqual({ p: ['00020', '01100'], k: ['K00031'], e: ['1.1.1.42'] });
    expect(index.genes.Rv3339c).toBeUndefined();
    expect(index.ko).toEqual({ K00031: 'IDH1, IDH2, icd; isocitrate dehydrogenase [EC:1.1.1.42]' });
    expect(index.pathways['00020'].t).toBe('Citrate cycle (TCA cycle)');
    expect(index.pathways['00020'].img).toBe('https://www.kegg.jp/kegg/pathway/mtu/mtu00020.png');
    expect(index.pathways['00020'].b).toEqual([
      [785, 413, 46, 17, ['Rv0066c']],
      [600, 500, 46, 17, ['Rv1248c']],
      [900, 500, 46, 17, ['Rv1248c']],
    ]);
    expect(index.pathways['01100'].b).toEqual([]);
  });
});
