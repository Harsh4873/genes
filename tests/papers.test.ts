import { describe, expect, it } from 'vitest';
import { paperSetTabs, papersAlsoMention } from '../src/components/Papers';

describe('paperSetTabs', () => {
  it('orders combined first with each set count beside its label', () => {
    expect(paperSetTabs('katG', 'rifampin', { combined: 0, gene: 214, terms: 1204 })).toEqual([
      { id: 'combined', label: 'katG + rifampin', count: 0 },
      { id: 'gene', label: 'katG', count: 214 },
      { id: 'terms', label: 'rifampin', count: 1204 },
    ]);
  });

  it('keeps a zero combined count visible instead of dropping the tab', () => {
    const tabs = paperSetTabs('Rv0205', 'essential', { combined: 0, gene: 3, terms: 42 });
    expect(tabs.map((tab) => tab.id)).toEqual(['combined', 'gene', 'terms']);
    expect(tabs[0].count).toBe(0);
  });

  it('does not add quote characters around keywords', () => {
    const labels = paperSetTabs('katG or rpoB', 'rifampin essential', {
      combined: 1,
      gene: 2,
      terms: 3,
    }).map((tab) => tab.label);
    expect(labels).toEqual([
      'katG or rpoB + rifampin essential',
      'katG or rpoB',
      'rifampin essential',
    ]);
    expect(labels.join('\n')).not.toMatch(/["“”]/);
    expect(papersAlsoMention('rifampin essential')).toBe(
      'Filtered to papers that also mention rifampin and essential.',
    );
    expect(papersAlsoMention('rifampin essential')).not.toMatch(/["“”]/);
  });
});
