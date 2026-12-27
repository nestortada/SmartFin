// B2 (D-U12): Tarjetas shows the statement derived from the movements. Real SQLite and use cases, the real components and
// synthetic data. The figures are the examples of docs/fase-4/DISENO_EXTRACTOS.md §3: closing day 20, payment day 5.
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { creditCardFixture, installFixedClock } from './reproductions/creditCardFixture';
import { summarizeCardStatements } from '../src/modules/creditCards/useCases/cardStatementSummary';
import type { DerivedCardStatement } from '../src/modules/creditCards/useCases/deriveCardStatements';
import { getCardDebtStatements, type CardDebtStatement } from '../src/modules/creditCards/useCases/getCardDebtStatements';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/creditCardVisualMetadata';
import { CreditCardStatementCard } from '../src/modules/creditCards/ui/components/CreditCardStatementCard';
import { CreditCardDatesCard, MinimumPaymentCard, StatementTransactionsSection } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import * as hooks from '../src/modules/creditCards/hooks';
import type { Account } from '../src/modules/accounts';
import type { CreditCardSummary } from '../src/modules/creditCards/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/creditCards/hooks', () => ({ useCreditCardsOverview: jest.fn() }));

installFixedClock();
jest.setTimeout(30000);

type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
/** Noon in Colombia. */
const at = (day: string) => new Date(`${day}T17:00:00.000Z`);
const RATE = `INSERT INTO credit_card_profiles (account_id, monthly_interest_rate, created_at, updated_at)
  VALUES ('card', 0.02, '2026-01-01', '2026-01-01');`;

async function withCard<T>(run: (f: Fixture) => Promise<T>): Promise<T> {
  const f = await creditCardFixture();
  try { return await run(f); } finally { f.native.close(); }
}
const viewOn = async (f: Fixture, day: string): Promise<CreditCardSummary> =>
  (await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, at(day))).cards[0]!;
const days = (f: Fixture, closingDay?: number, paymentDay?: number) => f.native.prepare('UPDATE accounts SET description = ? WHERE id = ?;')
  .run(serializeCreditCardVisualMetadata({ closingDay, paymentDay }), 'card');

const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
async function render(element: React.ReactElement) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  const text = textOf(view.root).replace(/\s/g, ' ');
  await act(async () => view.unmount());
  return text;
}
const palette = creditCardsPalettes.light;
const statementText = (card: CreditCardSummary) => render(<CreditCardStatementCard card={card} palette={palette} />);
const simulationText = (card: CreditCardSummary) => render(<MinimumPaymentCard card={card} palette={palette} />);
const periodText = (card: CreditCardSummary) => render(<StatementTransactionsSection card={card} palette={palette} />);

/** «Vencido» with its oldest date, the other amounts by due date («*»: open cycle), minimum and without a date, in pesos. */
function figures({ statement }: CreditCardSummary) {
  if (!statement || statement === 'unavailable') return statement;
  const amounts = [statement.nextPayment, ...statement.laterPayments].flatMap(item => item ? [item] : []);
  return {
    overdue: statement.overdue ? `${statement.overdue.amountCents / 100} ${statement.overdue.since}` : '',
    due: amounts.map(item => `${item.amountCents / 100} ${item.dueDate}${item.isOpen ? '*' : ''}`),
    minimum: statement.minimumCents / 100,
    unscheduled: statement.unscheduledCents / 100,
  };
}

const O = at('2026-10-11');
const buy = (f: Fixture, amount: number, day: string, installments = 1) => f.purchase(amount, installments, at(day));
// [example, day, overdue, due, minimum, debt, movements]
const EXAMPLES: [string, string, string, string[], number, number, (f: Fixture) => Promise<unknown>][] = [
  ['1', '2026-10-26', '', ['200000 2026-11-05'], 20000, 200000, async f => { await buy(f, 300000, '2026-10-11'); await f.pay(100000, at('2026-10-15')); }],
  ['2', '2026-10-26', '', [], 0, 0, async f => { await buy(f, 300000, '2026-10-11'); await f.pay(300000, at('2026-10-15'), 'fullDebt'); }],
  ['3', '2026-10-26', '', ['200000 2026-11-05'], 20000, 200000, async f => { await buy(f, 300000, '2026-10-11'); await f.pay(100000, at('2026-10-25')); }],
  ['4', '2026-10-26', '', [], 0, 0, async f => { await buy(f, 300000, '2026-10-11'); await f.pay(300000, at('2026-10-25'), 'fullDebt'); }],
  ['5', '2026-11-10', '', ['50000 2026-12-05*'], 5000, 50000, async f => {
    await buy(f, 300000, '2026-10-11'); await buy(f, 150000, '2026-10-23'); await f.pay(400000, at('2026-10-25')); }],
  ['6', '2026-10-26', '', [], 0, 350000, async f => { await buy(f, 600000, '2026-10-11', 6); await f.pay(250000, at('2026-10-25')); }],
  ['6b', '2026-11-26', '', ['100000 2027-01-05*'], 10000, 350000, async f => { await buy(f, 600000, '2026-10-11', 6); await f.pay(250000, at('2026-10-25')); }],
  ['6c', '2027-03-26', '300000 2027-01-05', ['50000 2027-04-05'], 305000, 350000, async f => {
    await buy(f, 600000, '2026-10-11', 6); await f.pay(250000, at('2026-10-25')); }],
  ['7', '2026-12-25', '', ['100000 2027-02-05*'], 10000, 300000, async f => {
    await buy(f, 600000, '2026-10-11', 6); for (const day of ['2026-10-25', '2026-11-25', '2026-12-25']) await f.pay(100000, at(day)); }],
  ['8', '2026-11-10', '300000 2026-11-05', ['50000 2026-12-05*'], 305000, 350000, async f => { await buy(f, 300000, '2026-10-11'); await buy(f, 50000, '2026-11-10'); }],
  ['9', '2026-11-12', '', ['30000 2026-12-05*'], 3000, 30000, async f => {
    await buy(f, 300000, '2026-10-11'); await buy(f, 50000, '2026-11-10'); await f.pay(320000, at('2026-11-12')); }],
  ['10', '2026-12-25', '100000 2026-12-05', ['100000 2027-01-05', '100000 2027-02-05*'], 110000, 500000, async f => {
    await buy(f, 600000, '2026-10-11', 6); await f.pay(100000, at('2026-10-15')); }],
  ['11', '2026-11-25', '100000 2026-11-05', ['100000 2026-12-05', '100000 2027-01-05*'], 110000, 600000, async f => { await buy(f, 600000, '2026-10-20', 6); }],
  ['12', '2026-11-25', '', ['80000 2027-01-05*'], 8000, 80000, async f => {
    await buy(f, 300000, '2026-10-11'); await f.pay(300000, at('2026-10-25'), 'fullDebt'); await buy(f, 80000, '2026-11-25'); }],
  ['13', '2026-11-11', '', ['50000 2026-12-05*'], 5000, 50000, async f => {
    await buy(f, 300000, '2026-10-11', 6); await buy(f, 300000, '2026-10-11', 6); await f.pay(550000, O); }],
  ['14', '2027-03-15', '300000 2026-12-05', ['50000 2027-04-05*'], 305000, 350000, async f => {
    await buy(f, 600000, '2026-10-11', 6); await f.pay(300000, at('2026-10-15')); await buy(f, 50000, '2027-03-11'); }],
];

test.each(EXAMPLES)('example %s on %s: same figures as the design; reading changes nothing', (_, day, overdue, due, minimum, debt, movements) =>
  withCard(async f => {
    await movements(f);
    const before = await f.snapshot();
    const changes = () => f.native.prepare('SELECT total_changes() AS n').all();
    const written = changes();
    const card = await viewOn(f, day);
    expect(figures(card)).toEqual({ overdue, due, minimum, unscheduled: 0 });
    expect(card.usedCredit).toBe(debt);
    expect(changes()).toEqual(written);
    expect(await f.snapshot()).toEqual(before);
    const text = await statementText(card);
    expect(text.includes('Vencido')).toBe(overdue !== '');
    expect(text.includes('Nada por pagar')).toBe(!overdue && due.length === 0);
    expect(text.includes('puede cambiar')).toBe(due.some(item => item.endsWith('*')));
    expect(text.includes('Puede cambiar hasta el corte')).toBe(due[0]?.endsWith('*') ?? false);
  }));

test.each(EXAMPLES)('example %s on %s: Inicio calculates the same statement as Tarjetas, without writing', (_, day, _overdue, _due, _minimum, debt, movements) =>
  withCard(async f => {
    await movements(f);
    const changes = () => f.native.prepare('SELECT total_changes() AS n').all();
    const written = changes();
    const { cards } = await getCardDebtStatements(f.database, at(day));
    expect(changes()).toEqual(written);
    // A card without debt is not read.
    expect(cards.map(card => card.statement)).toEqual(debt > 0 ? [(await viewOn(f, day)).statement] : []);
  }));

test.each([[0, 1, '2026-10-12'], [1, 0, '2026-10-12'], [0, 1, null], [1, 0, null]])('the time decides which purchase of a day takes a credit balance, also in Inicio (%i, %i, civil date %s)', (single, plan, civil) => withCard(async f => {
  await buy(f, 100000, '2026-10-11');
  await f.pay(100000, O);
  f.native.exec("DELETE FROM transactions WHERE type = 'expense'");
  await buy(f, 100000, '2026-10-12');
  await buy(f, 600000, '2026-10-12', 6);
  const setTime = f.native.prepare("UPDATE transactions SET local_time = ?, civil_date = ?, date_precision = 'dateTime' WHERE amount = ? AND type = ?");
  setTime.run(`0${8 + single}:00`, civil, 100000, 'expense');
  setTime.run(`0${8 + plan}:00`, civil, 600000, 'expense');
  const [{ statement }] = (await getCardDebtStatements(f.database, at('2026-10-26'))).cards as [CardDebtStatement];
  expect(statement).toEqual((await viewOn(f, '2026-10-26')).statement);
  // First the single purchase: it is paid. First the plan: its last installment is. Without a civil date the time is ignored.
  if (civil) expect(statement).toMatchObject({ nextPayment: { amountCents: single < plan ? 100000_00 : 200000_00 } });
}));

test('6c on screen: the installment really charged, the arrears note instead of the simulation, and the rate is kept', () => withCard(async f => {
  f.native.exec(RATE);
  await buy(f, 600000, '2026-10-11', 6);
  await f.pay(250000, at('2026-10-25'));
  const card = await viewOn(f, '2027-03-26');
  const text = await statementText(card);
  expect(text).toContain('Vencido$ 300.000Desde el 5 ene 2027.');
  expect(text).toContain('Por pagar$ 50.000Fecha límite: 5 abr 2027.');
  expect(text).toContain('Mínimo estimado$ 305.000');
  expect(text).toContain('Cálculo de SmartFin');
  expect(await periodText(card)).toMatch(/21 feb – 20 mar1.*Cuota 6 de 6 · compra del 11 oct\$ 50\.000$/);
  expect(await simulationText(card)).toMatch(/pagos vencidos\. SmartFin no calcula la mora/);
  expect(await simulationText(card)).not.toMatch(/\d/);
  // The edit form reads the rate from here: losing it would delete the stored one.
  expect(card.minimumPaymentSimulation?.monthlyInterestRate).toBe(0.02);
}));

test('simulation: over the amount to pay; without one there are no figures', () => withCard(async f => {
  f.native.exec(RATE);
  await buy(f, 300000, '2026-10-11');
  await f.pay(100000, at('2026-10-25'));
  const card = await viewOn(f, '2026-10-26');
  expect(card.minimumPaymentSimulation).toMatchObject({ balance: 200000, minimumPayment: 20000 });
  expect(await simulationText(card)).toContain('minimo ($ 20.000)');
  await f.pay(200000, at('2026-10-26'), 'fullDebt');
  const paid = await simulationText(await viewOn(f, '2026-10-26'));
  expect(paid).toContain('No hay un extracto por pagar');
  expect(paid).not.toMatch(/\d/);
}));

test('the period is the cycle of the shown payment; without one, the open cycle', () => withCard(async f => {
  await buy(f, 300000, '2026-10-11');
  await buy(f, 40000, '2026-10-23');
  await f.pay(100000, at('2026-10-15'));
  const closed = await viewOn(f, '2026-10-26');
  expect(closed.period).toEqual({ start: '2026-09-21', end: '2026-10-20' });
  expect(closed.recentTransactions.map(item => [item.type, item.chargedAmount ?? item.amount])).toEqual([['creditCardPayment', 100000], ['expense', 300000]]);
  await f.pay(240000, at('2026-10-26'), 'fullDebt');
  const open = await viewOn(f, '2026-10-26');
  expect(open.period).toEqual({ start: '2026-10-21', end: '2026-11-20' });
  expect(open.recentTransactions.map(item => item.chargedAmount ?? item.amount)).toEqual([240000, 40000]);
}));

test('two cycles with the same due date are one amount, one period and two installments', () => withCard(async f => {
  days(f, 28, 29);
  await buy(f, 200000, '2027-02-10', 2);
  const card = await viewOn(f, '2027-03-10');
  expect(figures(card)).toEqual({ overdue: '', due: ['200000 2027-03-29*'], minimum: 20000, unscheduled: 0 });
  expect(card.period).toEqual({ start: '2027-01-29', end: '2027-03-28' });
  expect(card.recentTransactions.map(item => [item.installment, item.chargedAmount])).toEqual([
    [{ number: 1, count: 2 }, 100000], [{ number: 2, count: 2 }, 100000]]);
}));

test('a shared due date can still change even if the open cycle has no purchases yet', () => withCard(async f => {
  days(f, 28, 29);
  await buy(f, 100000, '2027-02-10');
  expect(figures(await viewOn(f, '2027-03-10'))).toMatchObject({ due: ['100000 2027-03-29*'] });
}));

test('closing day 31: the number of the installment follows the cycles through February', () => withCard(async f => {
  days(f, 31, 15);
  await buy(f, 300000, '2027-01-31', 3);
  const card = await viewOn(f, '2027-03-10');
  expect(figures(card)).toMatchObject({ overdue: '100000 2027-02-15', due: ['100000 2027-03-15', '100000 2027-04-15*'] });
  expect(card.period).toEqual({ start: '2027-02-01', end: '2027-02-28' });
  expect(card.recentTransactions.map(item => item.installment)).toEqual([{ number: 2, count: 3 }]);
}));

test('without a closing day: the installments without a date are shown and the day is suggested, never «Nada por pagar»', () => withCard(async f => {
  days(f, undefined, 5);
  await buy(f, 600000, '2026-10-11', 6);
  expect(figures(await viewOn(f, '2026-10-12'))).toEqual({ overdue: '', due: ['100000 2026-11-05*'], minimum: 10000, unscheduled: 500000 });
  await f.pay(100000, at('2026-10-12'));
  const card = await viewOn(f, '2026-10-12');
  expect(figures(card)).toEqual({ overdue: '', due: [], minimum: 0, unscheduled: 500000 });
  const text = await statementText(card);
  expect(text).toContain('Cuotas sin fecha$ 500.000Configura el día de corte');
  expect(text).not.toContain('Nada por pagar');
}));

test('fallback: when the movements do not explain the debt it says so, only on that card, and keeps the previous figures', () => withCard(async f => {
  await buy(f, 300000, '2026-10-11');
  // Written after the purchase: saving one reconciles the debt of every card.
  f.native.exec(`${RATE} INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('other','Otra','creditCard','active','COP',0,500000,'2026-01-01','2026-01-01'); ${RATE.replace("'card'", "'other'")}`);
  const { cards } = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, at('2026-11-10'));
  const [card, other] = ['card', 'other'].map(id => cards.find(item => item.account.id === id)!);
  expect(figures(card!)).toMatchObject({ overdue: '300000 2026-11-05' });
  expect(other).toMatchObject({ statement: 'unavailable', nextPaymentAmount: 500000 });
  const text = await statementText(other!);
  expect(text).toContain('No se pudo calcular el extracto');
  expect(text).toContain('Puede haber pagos vencidos');
  expect(text).not.toMatch(/Nada por pagar|Vencido|\$/);
  // Nor does the simulation, which cannot know either, even with a saved rate.
  expect(other!.minimumPaymentSimulation?.monthlyInterestRate).toBe(0.02);
  expect(await simulationText(other!)).toMatch(/^!Simulacion de Pago\D*vencidos\.$/);
}));

test('a cancelled purchase does not count, and the movements are not needed by whoever does not read them', () => withCard(async f => {
  await buy(f, 300000, '2026-10-11');
  await buy(f, 50000, '2026-10-12');
  f.native.exec("UPDATE transactions SET status = 'cancelled' WHERE amount = 50000;");
  await f.reconcile(at('2026-10-12'));
  await f.pay(100000, at('2026-10-15'));
  f.native.exec("UPDATE transactions SET status = 'cancelled' WHERE type = 'creditCardPayment';");
  await f.reconcile(at('2026-10-15'));
  const card = await viewOn(f, '2026-10-26');
  expect(figures(card)).toMatchObject({ due: ['300000 2026-11-05'] });
  expect(card.recentTransactions.map(item => item.amount)).toEqual([300000]);
  // Inicio, until B4.
  const { cards } = await getCreditCardsOverview(f.creditCardRepository, undefined, at('2026-10-26'));
  expect(cards[0]!.statement).toBeUndefined();
  expect(cards[0]!.currentStatement).toBeDefined();
  expect(await statementText(cards[0]!)).toBe('');
}));

test('without the payment day, the dates card shows the date of the statement card', () => withCard(async f => {
  days(f, 20, undefined);
  await buy(f, 300000, '2026-10-11');
  const card = await viewOn(f, '2026-10-22');
  expect(await statementText(card)).toContain('Fecha límite: 25 oct 2026.');
  expect(await render(<CreditCardDatesCard card={card} palette={palette} />)).toContain('Fecha de Pago25 Oct');
  days(f, undefined, 5);
  expect(await render(<CreditCardDatesCard card={await viewOn(f, '2026-11-02')} palette={palette} />)).toContain('Proximo Corte--');
}));

test('the screen shows the statement card', () => withCard(async f => {
  await buy(f, 300000, '2026-10-11');
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, at('2026-11-10'));
  jest.mocked(hooks.useCreditCardsOverview).mockReturnValue({ loading: false, overview });
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<CreditCardsScreen activeTheme="dark" database={f.database} />); });
  expect(textOf(view.root.findByType(CreditCardStatementCard))).toContain('Vencido');
  await act(async () => view.unmount());
}));

describe('summarizeCardStatements (pure)', () => {
  const card = { description: serializeCreditCardVisualMetadata({ closingDay: 20, paymentDay: 5 }) } as Account;
  const cycle = (cycleEnd: string, dueDate: string, remainingCents: number, state: DerivedCardStatement['state']): DerivedCardStatement =>
    ({ cycleEnd, dueDate, charges: [], chargedCents: remainingCents, remainingCents, state });

  test('adds what is overdue, joins equal due dates, leaves out future cycles and rounds only the 10 %', () => {
    expect(summarizeCardStatements({ debtCents: 0, unscheduledCents: 7, statements: [
      cycle('2026-08-20', '2026-09-05', 0, 'paid'),
      cycle('2026-09-20', '2026-10-05', 10050, 'overdue'),
      cycle('2026-10-20', '2026-11-05', 20001, 'overdue'),
      cycle('2026-11-20', '2026-12-05', 1500, 'due'),
      cycle('2026-11-30', '2026-12-05', 3000, 'due'),
      cycle('2027-01-20', '2027-02-05', 99900, 'future'),
    ] }, card, '2026-11-25')).toEqual({
      overdue: { amountCents: 30051, since: '2026-10-05' },
      nextPayment: { amountCents: 4500, dueDate: '2026-12-05', isOpen: false },
      laterPayments: [],
      // 10 % of 45 pesos is 4,5: 5 whole pesos.
      minimumCents: 30551,
      unscheduledCents: 7,
    });
  });

  test('a payment due today is not overdue', () => {
    expect(summarizeCardStatements({ debtCents: 0, unscheduledCents: 0, statements: [cycle('2026-10-20', '2026-11-05', 1000, 'due')] }, card, '2026-11-05'))
      .toMatchObject({ overdue: undefined, nextPayment: { amountCents: 1000, isOpen: false } });
  });
});
