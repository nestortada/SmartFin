// Fase 4.2A2, §2.1 «Movimientos del periodo»: without a pending statement the section covers the current billing cycle,
// and its title and empty state name the dates. Pure use case plus the real component; synthetic data, no database.
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { buildCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/creditCardVisualMetadata';
import { StatementTransactionsSection } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import type { Account } from '../src/modules/accounts';
import type { CreditCardStatement } from '../src/modules/creditCards/types';
import type { Transaction } from '../src/modules/transactions/types';

const card = (closingDay?: number): Account => ({
  id: 'card', name: 'Visa Clásica', type: 'creditCard', status: 'active', currency: 'COP',
  balance: { amount: 0, currency: 'COP' }, debtBalance: { amount: 900000, currency: 'COP' },
  creditLimit: { amount: 3000000, currency: 'COP' }, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  description: serializeCreditCardVisualMetadata({ closingDay }),
});
const movement = (date: string, changes: Partial<Transaction> = {}): Transaction => ({
  id: date, accountId: 'card', amount: 1000, currency: 'COP', date, civilDate: date, datePrecision: 'date',
  description: `Compra ${date}`, type: 'expense', direction: 'outflow', status: 'posted', paymentMethod: 'credit',
  createdAt: date, updatedAt: date, ...changes,
});
/** Noon in Colombia. */
const overviewOn = (day: string, closingDay: number | undefined, dates: Array<string | Transaction>, statements: CreditCardStatement[] = [],
  time = '17:00') =>
  buildCreditCardsOverview({
    accounts: [card(closingDay)], currentDate: new Date(`${day}T${time}:00.000Z`), installments: [], profiles: [], statements,
    transactions: dates.map(date => typeof date === 'string' ? movement(date) : date),
  }).cards[0]!;

const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
async function sectionText(summary: ReturnType<typeof overviewOn>) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<StatementTransactionsSection card={summary} palette={creditCardsPalettes.light} />); });
  const text = textOf(view.root);
  await act(async () => view.unmount());
  return text;
}

test('Visa closing on day 15: only the payment of the cycle 16 dic – 15 ene, not the previous months', async () => {
  const payment = movement('2026-12-23', { id: 'payment', accountId: 'bank', targetAccountId: 'card', amount: 350000,
    type: 'creditCardPayment', description: 'Pago de tarjeta' });
  const summary = overviewOn('2026-12-23', 15, ['2026-10-10', '2026-11-05', '2026-12-01', '2026-12-15', payment]);
  expect(summary.recentTransactions.map(item => item.id)).toEqual(['payment']);
  expect(await sectionText(summary)).toContain('16 dic – 15 ene');
});

// [today, closing day, first day, last day, day before the first, day after the last, title]
test.each([
  ['the closing day', '2026-12-15', 15, '2026-11-16', '2026-12-15', '2026-11-15', '2026-12-16', '16 nov – 15 dic'],
  ['the day after the closing day', '2026-12-16', 15, '2026-12-16', '2027-01-15', '2026-12-15', '2027-01-16', '16 dic – 15 ene'],
  ['closing 31 in February', '2027-02-28', 31, '2027-02-01', '2027-02-28', '2027-01-31', '2027-03-01', '1 feb – 28 feb'],
  ['closing 31 in a leap February', '2028-02-10', 31, '2028-02-01', '2028-02-29', '2028-01-31', '2028-03-01', '1 feb – 29 feb'],
  ['closing 29 in February', '2027-02-28', 29, '2027-01-30', '2027-02-28', '2027-01-29', '2027-03-01', '30 ene – 28 feb'],
  ['closing 30, the day after February ends', '2027-03-01', 30, '2027-03-01', '2027-03-30', '2027-02-28', '2027-03-31', '1 mar – 30 mar'],
  ['closing 31 in April', '2027-04-30', 31, '2027-04-01', '2027-04-30', '2027-03-31', '2027-05-01', '1 abr – 30 abr'],
  ['closing 31, the day after February ends', '2027-03-01', 31, '2027-03-01', '2027-03-31', '2027-02-28', '2027-04-01', '1 mar – 31 mar'],
  ['no closing day: the current month', '2026-12-23', undefined, '2026-12-01', '2026-12-31', '2026-11-30', '2027-01-01', '1 dic – 31 dic'],
] as const)('%s', async (_, today, closingDay, first, last, before, after, title) => {
  const summary = overviewOn(today, closingDay, [before, first, last, after]);
  expect(summary.recentTransactions.map(item => item.id)).toEqual([last, first]);
  expect(await sectionText(summary)).toContain(title);
});

test('the cycle uses the civil day of Colombia, not the UTC one', () => {
  // 02:00 UTC on the 16th is still the 15th, the closing day, in Bogotá.
  const summary = overviewOn('2026-12-16', 15, ['2026-12-15', '2026-12-16'], [], '02:00');
  expect(summary.recentTransactions.map(item => item.id)).toEqual(['2026-12-15']);
});

test('a cycle without movements says so with its dates', async () => {
  const text = await sectionText(overviewOn('2026-12-23', 15, ['2026-12-01']));
  expect(text).toContain('No hay movimientos entre el 16 dic y el 15 ene.');
});

test('with a pending statement the period is still the one of that statement', async () => {
  const statement: CreditCardStatement = { id: 'statement', accountId: 'card', currency: 'COP', status: 'pending', totalAmount: 1000,
    statementStartDate: '2026-11-29', statementEndDate: '2026-12-28', paymentDueDate: '2027-01-15', createdAt: '2026-12-01', updatedAt: '2026-12-01' };
  const summary = overviewOn('2026-12-23', 28, ['2026-11-28', '2026-12-05', '2026-12-29'], [statement]);
  expect(summary.recentTransactions.map(item => item.id)).toEqual(['2026-12-05']);
  expect(await sectionText(summary)).toContain('29 nov – 28 dic');
});
