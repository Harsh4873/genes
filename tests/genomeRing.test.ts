import { describe, expect, it } from 'vitest';
import { geneAt } from '../src/components/GenomeRing';
import type { Gene } from '../src/lib/types';

const gene = (orf: string, start: number, end: number): Gene => ({
  orf, gene: null, name: orf, start, end, strand: '+', length: 0, bp: end - start + 1,
  annotation: '', category: 'unclassified', uniprot: null,
});

describe('genome ring hit testing', () => {
  const genes = [gene('A', 1, 1000), gene('B', 1500, 2500), gene('C', 5000, 6000)];

  it('returns the gene that covers the position', () => {
    expect(geneAt(genes, 1800, 0)?.orf).toBe('B');
    expect(geneAt(genes, 1, 0)?.orf).toBe('A');
    expect(geneAt(genes, 6000, 0)?.orf).toBe('C');
  });

  it('snaps to a nearby gene inside the slack and ignores far gaps', () => {
    expect(geneAt(genes, 1300, 250)?.orf).toBe('B');
    expect(geneAt(genes, 3500, 250)).toBeNull();
  });
});
