// Fase 4.2A2, §2.1 «Centavos»: two decimals only when the amount has them, in the whole app; the minimum payment simulation
// stays in whole pesos. Only the text changes. Pure functions and real components; no database, synthetic data.
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { formatCurrency } from '../src/shared/utils/formatCurrency';
import { formatAmountInputForForm, formatCOP } from '../src/modules/transactions/ui/transactionsScreenFormatters';
import { parseAmountInput } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { describeAiAction } from '../src/modules/transactions/useCases/aiCommandPlanner';
import { synchronizeSubscriptionState, buildSubscription, updateOccurrenceAmount } from '../src/modules/subscriptions/useCases/subscriptionLifecycle';
import { subscriptionMoney } from '../src/modules/subscriptions/useCases/subscriptionPresentation';
import { MinimumPaymentCard } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { NetWorthCard } from '../src/modules/dashboard/ui/components/NetWorthCard';
import type { DashboardPalette } from '../src/modules/dashboard/ui/DashboardScreen';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import type { CreditCardSummary } from '../src/modules/creditCards/types';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

/** Intl separates the symbol with a no-break space. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ');
const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
async function render(element: React.ReactElement) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  const text = plain(textOf(view.root));
  await act(async () => view.unmount());
  return text;
}

test.each([
  [154320.5, '$ 154.320,50'], [-154320.5, '-$ 154.320,50'], [14421650, '$ 14.421.650'], [1.05, '$ 1,05'], [1234567.89, '$ 1.234.567,89'],
  [0, '$ 0'], [0.4, '$ 0,40'],
  // Binary sums leave residues below a cent: they are not cents.
  [301.00000000000006, '$ 301'], [97599.49999999999, '$ 97.599,50'], [10000.001, '$ 10.000'],
])('%p is shown as «%s» by every amount formatter', (amount, expected) => {
  expect(plain(formatCurrency(amount, 'COP'))).toBe(expected);
  expect(plain(formatCOP(amount))).toBe(expected);
});

test('subscriptions already followed the rule', () => {
  expect([1500.5, 29900].map(subscriptionMoney).map(plain)).toEqual(['$ 1.500,50 COP', '$ 29.900 COP']);
});

test('the dashboard shows the cents of the balances', async () => {
  const text = await render(<NetWorthCard availableBalance={154320.5} currency="COP" netWorth={14421650} palette={{} as DashboardPalette} />);
  expect(text).toContain('$ 154.320,50');
  expect(text).toContain('$ 14.421.650');
  expect(text).not.toContain('14.421.650,');
});

test('the minimum payment simulation stays rounded to whole pesos', async () => {
  const card = { account: { currency: 'COP' }, minimumPaymentSimulation: { additionalInterest: 66583.61, amortizable: true, balance: 1000,
    minimumPayment: 1500.5, monthlyInterestRate: 0.028, monthsToPayOff: 12 } } as CreditCardSummary;
  const text = await render(<MinimumPaymentCard card={card} palette={creditCardsPalettes.light} />);
  expect(text).toContain('minimo ($ 1.501)');
  expect(text).toContain('$ 66.584 adicionales');
});

test('the edit form of a movement shows the cents and reads back the same amount', () => {
  expect([1500.5, 1500, 1500.75].map(formatAmountInputForForm)).toEqual(['1.500,50', '1.500', '1.500,75']);
  expect(parseAmountInput(formatAmountInputForForm(1500.5))).toBe(1500.5);
  // Outside the two-decimal contract: rounded as before.
  expect(formatAmountInputForForm(10.005)).toBe('10,01');
});

test('the assistant names a movement with its cents', () => {
  const movement = (amount: number) => describeAiAction(
    { id: 'a', entity: 'transaction', operation: 'delete', targetId: 'tx', fields: {} } as unknown as Parameters<typeof describeAiAction>[0],
    { accounts: [], categories: [], subcategories: [], subscriptions: [], transactions: [{ id: 'tx', type: 'expense', description: 'Pan', amount,
      date: '2026-12-01', civilDate: '2026-12-01' }] } as unknown as Parameters<typeof describeAiAction>[1]);
  expect(movement(1500.5)).toContain('Pan · $1.500,50 ·');
  expect(movement(1500)).toContain('Pan · $1.500 ·');
  // A stored binary residue is not shown.
  expect(movement(301.00000000000006)).toContain('Pan · $301 ·');
});

test.each([[1500.5, '1500,50 COP'], [29900, '29900 COP']])('the reminder and the alert of a charge of %p say «%s»', (amount, expected) => {
  const state = { subscriptions: [], occurrences: [], reminders: [], projections: [], alerts: [], subcategories: [], transactions: [],
    diagnostics: [], accounts: [{ id: 'bank', type: 'bankAccount', status: 'active', currency: 'COP' }],
    categories: [{ id: 'fun', type: 'expense' }] } as unknown as Parameters<typeof synchronizeSubscriptionState>[0];
  buildSubscription(state, { name: 'Netflix', amount, recurrence: { periodicity: 'monthly' }, anchorDate: '2026-12-05',
    accountId: 'bank', categoryId: 'fun' }, 'sub', '2026-12-01T12:00:00.000Z');
  synchronizeSubscriptionState(state, '2026-12-01', '2026-12-01T12:00:00.000Z');
  expect(state.reminders[0]!.message).toBe(expected);
  expect(state.alerts.find(alert => alert.alertType === 'subscription_upcoming')!.message).toContain(`Netflix: ${expected} (`);
});

test('the alert of a charge paid with another amount shows the cents of both', () => {
  const state = { alerts: [], occurrences: [{ id: 'charge', status: 'paid', expectedAmount: 29900, actualAmount: 1500.5 }] } as unknown as
    Parameters<typeof updateOccurrenceAmount>[0];
  updateOccurrenceAmount(state, 'charge', 1500.75, '2026-12-01T12:00:00.000Z');
  expect(state.alerts[0]!.message).toBe('Esperado 1500,75 COP; real 1500,50 COP.');
});
