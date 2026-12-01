// Fase 1b.1B (D4 → B): render of «Compras a cuotas» with the derived progress. Real SQLite in Node (in memory) for the
// overview, react-test-renderer for the section; synthetic data.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { InstallmentsSection } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';

installFixedClock();

async function sectionTexts(payments: Array<[number, number]>, viewedCycle: number): Promise<string[]> {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    for (const [cycle, amount] of payments) {
      await f.reconcile(CYCLE_DATES[cycle]!);
      await f.pay(amount, CYCLE_DATES[cycle]!);
    }
    const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, CYCLE_DATES[viewedCycle]!);
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<InstallmentsSection card={overview.cards[0]!} palette={creditCardsPalettes.dark} />); });
    const texts = view.root.findAll(node => typeof node.type === 'string' && String(node.type) === 'Text')
      .map(node => [node.props.children].flat().join(''));
    await act(async () => view.unmount());
    return texts;
  } finally { f.native.close(); }
}

test('a plan paid in full in cycle 1 shows «Pagada anticipadamente» instead of the installment counter', async () => {
  const texts = await sectionTexts([[0, 600000]], 2);
  expect(texts).toContain('Pagada anticipadamente');
  expect(texts.some(text => /^\d+ \/ \d+ cuotas$/.test(text))).toBe(false);
});

test('a plan in progress shows the billed installments (1b.1C, C-2); paid in its last cycle it shows 6 / 6, not «anticipadamente»', async () => {
  // Viewed in cycle 2: one cycle closed. Before 1b.1C it showed the stored counter, «0 / 6 cuotas».
  const inProgress = await sectionTexts([[0, 100000], [1, 100000]], 1);
  expect(inProgress).toContain('1 de 6 cuotas facturadas');
  expect(inProgress).not.toContain('0 / 6 cuotas');
  const paid = await sectionTexts([0, 1, 2, 3, 4, 5].map(cycle => [cycle, 100000] as [number, number]), 6);
  expect(paid).toContain('6 / 6 cuotas');
  expect(paid).not.toContain('Pagada anticipadamente');
});
