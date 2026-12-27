// Phase 4, stage 4.6A: Home. Real screen, use case and SQLite in Node with synthetic data; it proves the tree, not pixels.
import React from 'react';
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { DashboardScreen } from '../src/modules/dashboard';
import { getHomeOverview } from '../src/modules/dashboard/useCases/getHomeOverview';
import { summarizeHomeCards } from '../src/modules/dashboard/useCases/summarizeHomeCards';
import { colors } from '../src/shared/theme';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { getCardDebtStatements, serializeCreditCardVisualMetadata, type CardDebtStatement } from '../src/modules/creditCards';
import type { CardStatementSummary } from '../src/modules/creditCards/types';
import { creditCardFixture, installFixedClock } from './reproductions/creditCardFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));
jest.setTimeout(30000);
installFixedClock();

type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
type Props = Partial<React.ComponentProps<typeof DashboardScreen>>;
const at = (date: string) => new Date(`${date}T17:00:00.000Z`);
const TODAY = at('2026-10-10');

let f: Fixture;
let view: ReactTestRenderer | undefined;
beforeEach(async () => { f = await creditCardFixture(); f.at(TODAY); });
afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
  f.native.close();
});

const screen = (props: Props) => (
  <DashboardScreen activeTheme="light" onAddAccount={jest.fn()} onOpenAiAssistant={jest.fn()} onOpenCards={jest.fn()} {...props} />
);
const show = async (props: Props) => { await act(async () => { view = create(screen(props)); }); };
/** Intl separates the symbol with a no-break space. */
const shown = () => view!.root.findAllByType(Text).map(node => [node.props.children].flat().join('').replace(/\u00a0/g, ' '));
const buttons = () => view!.root
  .findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
  .map(node => node.props.accessibilityLabel);
const press = async (label: string) => act(async () => view!.root
  .find(node => typeof node.type !== 'string' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')
  .props.onPress());
const expectNoFigures = () => expect(shown().join('|')).not.toMatch(/\$|No tienes/);

test('while the database opens and while it reads, there is a loading message and no figure or empty state', async () => {
  await show({});
  expect(shown()).toContain('Cargando tu resumen…');
  expectNoFigures();
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const executeSql = f.database.executeSql;
  const slow = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => { await waiting; return executeSql(...args); } };
  await act(async () => view!.update(screen({ database: slow as unknown as Fixture['database'] })));
  expect(view!.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  expectNoFigures();
  await act(async () => release());
  expect(shown()).toContain('$ 1.000.000');
  expect(view!.root.findAllByType(ActivityIndicator)).toHaveLength(0);
});

test('a failed read shows no figure, and «Reintentar» reads again', async () => {
  const executeSql = f.database.executeSql;
  let broken = true;
  const database = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => {
    if (broken) throw new Error('disk I/O error');
    return executeSql(...args);
  } } as unknown as Fixture['database'];
  await show({ database });
  expect(shown()).toContain('No se pudo leer tu resumen. Tus datos no cambiaron.');
  expectNoFigures();
  broken = false;
  await press('Reintentar');
  expect(shown()).toContain('$ 1.000.000');
  // A later refresh that fails removes the figures: they may no longer be true.
  broken = true;
  await act(async () => view!.update(screen({ database, refreshKey: 1 })));
  expectNoFigures();
  expect(buttons()).toEqual(['Asistente', 'Reintentar']);
});

test('a refresh keeps the figures while it reads, and an older read that ends later does not replace the newer one', async () => {
  const executeSql = f.database.executeSql;
  let releaseOld = () => {};
  let gate: Promise<void> | undefined;
  // The accounts are read at once and answer when the gate opens. Only them: another read of the summary takes the
  // exclusive turn of the database, and holding it would stop the newer read too.
  const database = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => {
    const met = /FROM accounts/.test(args[0]) ? gate : undefined;
    const result = await executeSql(...args);
    await met;
    return result;
  } } as unknown as Fixture['database'];
  await show({ database });
  try {
    gate = new Promise<void>(resolve => { releaseOld = resolve; });
    await act(async () => view!.update(screen({ database, refreshKey: 1 })));
    expect(shown()).toContain('$ 1.000.000');
    gate = undefined;
    f.native.exec('UPDATE accounts SET balance_amount = 2000000 WHERE balance_amount = 1000000');
    await act(async () => view!.update(screen({ database, refreshKey: 2 })));
    expect(shown()).toContain('$ 2.000.000');
    await act(async () => { releaseOld(); await new Promise<void>(resolve => { setImmediate(() => resolve()); }); });
    expect(shown()).toContain('$ 2.000.000');
  } finally { releaseOld(); }
});

test('a database that does not open says so instead of loading for ever', async () => {
  await show({ databaseFailed: true });
  expect(shown().join('|')).toContain('No se pudo abrir la base de datos');
  expectNoFigures();
  expect(buttons()).toEqual(['Asistente']);
});

test('without accounts Home invites to add one; a closed account with movements is not an empty Home', async () => {
  await f.save({ amount: 1000, currentDate: TODAY, now: TODAY });
  f.native.exec("UPDATE accounts SET status = 'closed'");
  expect((await getHomeOverview(f.database, TODAY)).isEmpty).toBe(false);
  // A movement later this month counts in the figures, not among the recent ones.
  f.native.exec("UPDATE transactions SET date = '2026-10-25T17:00:00.000Z', civil_date = '2026-10-25'");
  const { isEmpty, summary } = await getHomeOverview(f.database, TODAY);
  expect([isEmpty, summary.recentTransactionCount, summary.monthlyExpenses]).toEqual([false, 0, 1000]);
  f.native.exec('DELETE FROM transactions');
  const onAddAccount = jest.fn();
  await show({ database: f.database, onAddAccount });
  expect(shown()).toContain('No tienes cuentas activas');
  expect(shown().join('')).not.toContain('$');
  await press('Agregar cuenta');
  expect(onAddAccount).toHaveBeenCalledTimes(1);
});

test('the order is what there is, what is owed and the month; paying opens the card of the closest statement', async () => {
  await f.purchase(300000.5, 1, TODAY, 'Mercado');
  await f.reconcile(TODAY);
  const onOpenCards = jest.fn();
  await show({ database: f.database, onOpenCards });
  expect(shown()).toEqual([
    'Inicio', 'Asistente',
    'Disponible en tus cuentas', '$ 1.000.000', 'Patrimonio neto', '$ 699.999,50',
    'Deuda total', '$ 300.000,50', 'Por pagar en Visa', '$ 300.000,50',
    'Fecha límite: 5 nov 2026. El ciclo sigue abierto: el importe puede cambiar.',
    'Cálculo de SmartFin con los movimientos que registraste. Puede diferir del extracto de tu banco.', 'Pagar Visa',
    'Octubre', 'Ingresos', '$ 0', 'Gastos', '-$ 300.000,50', 'Ahorro neto', '-$ 300.000,50',
  ]);
  await press('Pagar Visa');
  expect(onOpenCards).toHaveBeenCalledWith('card');
});

test('with several cards in debt, the date says which one it belongs to', async () => {
  await f.purchase(300000, 1, TODAY, 'Mercado');
  await f.reconcile(TODAY);
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('second','Mastercard','creditCard','active','COP',0,500000,'2026-02-01','2026-02-01')`);
  await show({ database: f.database });
  expect(shown()).toEqual(expect.arrayContaining(['$ 800.000', 'Por pagar en Visa', '$ 300.000', 'Pagar Visa',
    'Fecha límite: 5 nov 2026. El ciclo sigue abierto: el importe puede cambiar.',
    // Its debt has no movements: the figures of Visa do not hide it.
    'No se pudo calcular el extracto de Mastercard']));
});

test.each([['light', 'dark-content'], ['dark', 'light-content']] as const)('%s: the status bar is legible and the content scrolls below it', async (theme, barStyle) => {
  await show({ activeTheme: theme });
  const bar = view!.root.findByType(StatusBar).props;
  expect([bar.barStyle, bar.backgroundColor]).toEqual([barStyle, colors[theme].surface]);
  const scroll = view!.root.findByType(ScrollView);
  expect(StyleSheet.flatten(scroll.parent!.props.style)).toMatchObject({ backgroundColor: colors[theme].surface, paddingTop: 24 });
});

test('a debt without a pending statement has no date and opens all the cards; without debt there is no button', async () => {
  await f.purchase(600000, 6, TODAY, 'Televisor');
  await f.reconcile(TODAY);
  await f.pay(100000, TODAY);
  const onOpenCards = jest.fn();
  await show({ database: f.database, onOpenCards });
  expect(shown().join('|')).not.toContain('Fecha límite');
  await press('Ver tarjetas');
  expect(onOpenCards).toHaveBeenCalledWith(undefined);
  await f.pay(500000, TODAY);
  await act(async () => view!.update(screen({ database: f.database, refreshKey: 1 })));
  expect(buttons()).toEqual(['Asistente']);
});

test('an overdue debt does not take the date of the next statement, which is empty', async () => {
  await f.purchase(300000, 1, TODAY, 'Mercado');
  await f.reconcile(TODAY);
  const later = at('2026-11-25');
  f.at(later);
  await f.reconcile(later);
  const { hasCardDebt } = await getHomeOverview(f.database, later);
  const { nextPayment, overdue } = summarizeHomeCards((await getCardDebtStatements(f.database, later)).cards);
  expect({ hasCardDebt, nextPayment, overdue }).toEqual({ hasCardDebt: true, nextPayment: undefined,
    overdue: { accountId: 'card', cardName: 'Visa', cardCount: 1, amountCents: 300000_00, since: '2026-11-05' } });
});

test('a debt that is not of a card has no button', async () => {
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('loan','Préstamo','loan','active','COP',0,500,'2026-02-01','2026-02-01')`);
  await show({ database: f.database });
  expect(shown()).toContain('$ 500');
  expect(buttons()).toEqual(['Asistente']);
});

test('«Pagar» stays when a credit balance elsewhere cancels the debt of the card', async () => {
  await f.purchase(100, 1, TODAY, 'Mercado');
  await f.reconcile(TODAY);
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('loan','Préstamo','loan','active','COP',0,-500,'2026-02-01','2026-02-01')`);
  await show({ database: f.database });
  expect(buttons()).toEqual(['Asistente', 'Pagar Visa']);
});

const statement = (values: Partial<CardStatementSummary> = {}): CardStatementSummary =>
  ({ laterPayments: [], minimumCents: 0, unscheduledCents: 0, ...values });
const owes = (id: string, values: Partial<CardStatementSummary> | 'unavailable' = {}, description?: string) => ({
  account: { id, name: id, description }, statement: values === 'unavailable' ? values : statement(values),
}) as CardDebtStatement;
const due = (dueDate: string, amountCents = 100, isOpen = false) => ({ nextPayment: { dueDate, amountCents, isOpen } });
const late = (since: string, amountCents: number) => ({ overdue: { since, amountCents } });

test('next payment: the closest date from today, only of cards with debt', () => {
  const next = (...cards: CardDebtStatement[]) => summarizeHomeCards(cards).nextPayment?.accountId;
  expect(next(owes('late', due('2026-11-20')), owes('soon', due('2026-11-06')))).toBe('soon');
  expect(next(owes('today', due('2026-11-05')))).toBe('today');
  expect(next(owes('past', late('2026-11-04', 100)), owes('none'), owes('unknown', 'unavailable'))).toBeUndefined();
  expect(next()).toBeUndefined();
});

test('several cards: the shared closest date and what is overdue are added; the first card is named', () => {
  expect(summarizeHomeCards([owes('A', due('2026-12-05', 300)), owes('B', due('2026-12-04', 9)), owes('C', due('2026-12-04', 1, true))]).nextPayment)
    .toEqual({ accountId: 'B', cardName: 'B', cardCount: 2, amountCents: 10, dueDate: '2026-12-04', isOpen: true });
  const overdue = (...cards: CardDebtStatement[]) => summarizeHomeCards(cards).overdue;
  expect(overdue(owes('A', late('2026-11-05', 900)), owes('B', late('2026-10-05', 100))))
    .toEqual({ accountId: 'B', cardName: 'B', cardCount: 2, amountCents: 1000, since: '2026-10-05' });
  // Same date: the larger amount and then the name (the cards come by name).
  expect(overdue(owes('A', late('2026-10-05', 1)), owes('B', late('2026-10-05', 2)))?.cardName).toBe('B');
  expect(overdue(owes('A', late('2026-10-05', 2)), owes('B', late('2026-10-05', 2)))?.cardName).toBe('A');
});

const secondCard = (debt: number, closingDay?: number) => f.native.prepare(`INSERT INTO accounts
  (id,name,type,status,currency,balance_amount,debt_balance_amount,description,created_at,updated_at)
  VALUES ('second','Amex','creditCard','active','COP',0,?,?,'2026-02-01','2026-02-01')`)
  .run(debt, serializeCreditCardVisualMetadata({ closingDay, paymentDay: 5 }));
const buyWithSecond = (amount: number, installments = 1) => f.save({ accountId: 'second', operationType: 'Crédito', amount,
  merchantName: 'Compra sintética', installmentCountInput: String(installments), currentDate: TODAY, now: TODAY });

test('two cards due on the closest date are one line, and the button opens the first; later both are overdue', async () => {
  secondCard(0, 20);
  await f.purchase(300000, 1, TODAY, 'Mercado');
  await buyWithSecond(150000);
  const onOpenCards = jest.fn();
  await show({ database: f.database, onOpenCards });
  expect(shown().join('|')).toContain('Por pagar en 2 tarjetas|$ 450.000|Fecha límite: 5 nov 2026.');
  await press('Pagar Amex');
  expect(onOpenCards).toHaveBeenLastCalledWith('second');
  f.at(at('2026-11-25'));
  await act(async () => view!.update(screen({ database: f.database, onOpenCards, refreshKey: 1 })));
  expect(shown().join('|')).toContain('Vencido en 2 tarjetas|$ 450.000|La más antigua: Visa, desde el 5 nov 2026.');
  await press('Pagar Visa');
  expect(onOpenCards).toHaveBeenLastCalledWith('card');
  const spoken = view!.root.findAll(node => typeof node.type === 'string' && node.props.accessible)
    .map(node => String(node.props.accessibilityLabel).replace(/\u00a0/g, ' '));
  expect(spoken).toContain('Vencido en 2 tarjetas. La más antigua: Visa, desde el 5 nov 2026., 450.000 pesos');
});

test('a debt of later installments only: there is nothing to pay for now', async () => {
  await f.purchase(600000, 6, TODAY, 'Televisor');
  await f.pay(100000, TODAY);
  await show({ database: f.database });
  expect(shown().join('|')).toContain('Deuda total|$ 500.000|Nada por pagar por ahora|');
});

test('installments without a date are not «nothing to pay», and Home says what is missing', async () => {
  secondCard(0);
  await buyWithSecond(600000, 6);
  // Next month: the first installment is overdue and the others have no date.
  f.at(at('2027-01-10'));
  await show({ database: f.database });
  const text = shown().join('|');
  expect(text).toContain('Cuotas sin fecha en Amex|$ 500.000|Configura el día de corte de la tarjeta para saber cuándo se pagan.');
  expect(text).toContain('Vencido en Amex|$ 100.000');
  expect(text).not.toContain('Nada por pagar');
});

/** The database of the fixture, with `before` awaited ahead of every statement that matches. */
const intercept = (sql: RegExp, before: () => Promise<unknown> | undefined) => {
  const executeSql = f.database.executeSql;
  return { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => {
    if (sql.test(args[0])) await before();
    return executeSql(...args);
  } } as unknown as Fixture['database'];
};
const PLANS = /FROM installment_purchases/;
const macrotask = () => new Promise<void>(resolve => { setImmediate(() => resolve()); });

test('balances come first; a refresh never shows what was overdue next to the new debt', async () => {
  await f.purchase(300000, 1, TODAY, 'Mercado');
  const later = at('2026-11-25');
  f.at(later);
  let release = () => {};
  let gate: Promise<void> | undefined;
  const hold = () => { gate = new Promise<void>(resolve => { release = resolve; }); };
  const database = intercept(PLANS, () => gate);
  hold();
  try {
    await show({ database });
    expect(shown()).toEqual(expect.arrayContaining(['$ 1.000.000', '$ 300.000', 'Calculando tus pagos…', 'Noviembre']));
    expect(buttons()).toEqual(['Asistente', 'Ver tarjetas']);
    await act(async () => { release(); await macrotask(); });
    expect(shown().join('|')).toContain('Vencido en Visa|$ 300.000|Desde el 5 nov 2026.');
    await f.pay(100000, later);
    hold();
    await act(async () => view!.update(screen({ database, refreshKey: 1 })));
    expect(shown()).toEqual(expect.arrayContaining(['Deuda total', '$ 200.000', 'Calculando tus pagos…']));
    expect(shown().join('|')).not.toContain('Vencido');
    await act(async () => { release(); await macrotask(); });
    expect(shown().join('|')).toContain('Vencido en Visa|$ 200.000|Desde el 5 nov 2026.');
  } finally { release(); }
  await f.pay(200000, later, 'fullDebt');
  await act(async () => view!.update(screen({ database: f.database, refreshKey: 2 })));
  expect(shown().join('|')).not.toMatch(/Vencido|Calculando|No se pud/);
});

test('a payment saved between the two loads: everything is read again and nothing is «not calculated»', async () => {
  await f.purchase(300000, 1, TODAY, 'Mercado');
  // The accounts of the first load are already read when the payment is saved.
  const executeSql = f.database.executeSql;
  let paid = false;
  const database = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => {
    const result = await executeSql(...args);
    if (!paid && /FROM accounts/.test(args[0])) { paid = true; await f.pay(100000, TODAY); }
    return result;
  } } as unknown as Fixture['database'];
  await show({ database });
  await act(macrotask);
  expect(paid).toBe(true);
  expect(shown().join('|')).toMatch(/\$ 900\.000.*Deuda total\|\$ 200\.000\|Por pagar en Visa\|\$ 200\.000\|/);
  expect(shown().join('|')).not.toMatch(/No se pud|300\.000\|Por pagar/);
});

test('a payment that arrives while the second load reads waits for it: debt and movements are of the same moment', async () => {
  await f.purchase(300000, 1, TODAY, 'Mercado');
  let payment: Promise<unknown> | undefined;
  // Time for the payment to be saved between the debt and the movements, if nothing stopped it.
  const database = intercept(PLANS, async () => {
    payment ??= f.pay(100000, TODAY);
    for (let turn = 0; turn < 20; turn++) await macrotask();
  });
  await show({ database });
  await act(async () => { while (!payment) await macrotask(); await payment; });
  expect(shown().join('|')).toContain('Deuda total|$ 300.000|Por pagar en Visa|$ 300.000|');
  await act(async () => view!.update(screen({ database: f.database, refreshKey: 1 })));
  expect(shown().join('|')).toContain('Deuda total|$ 200.000|Por pagar en Visa|$ 200.000|');
});

test('if only the second load fails, the balances stay and Home does not say that there is nothing to pay', async () => {
  await f.purchase(300000, 1, TODAY, 'Mercado');
  await show({ database: intercept(PLANS, () => Promise.reject(new Error('disk I/O error'))) });
  const text = shown().join('|');
  expect(text).toContain('$ 1.000.000');
  expect(text).toContain('Deuda total|$ 300.000|No se pudieron calcular tus pagos|Puede haber pagos vencidos');
  expect(text).not.toMatch(/Nada por pagar|Calculando/);
  expect(buttons()).toEqual(['Asistente', 'Ver tarjetas']);
});

test('Tarjetas opens with the card that Home sent, and with the first one if that card is not there', async () => {
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('second','Mastercard','creditCard','active','COP',0,0,'2026-02-01','2026-02-01')`);
  let offset = 0;
  const selected = async (initialCardId?: string) => {
    await act(async () => { view = create(<CreditCardsScreen activeTheme="light" database={f.database} initialCardId={initialCardId} />); });
    const id = view!.root.findByType(CreditCardCarousel).props.selectedCardId;
    offset = view!.root.findByType(CreditCardCarousel).findByType(ScrollView).props.contentOffset.x;
    await act(async () => view!.unmount());
    view = undefined;
    return id;
  };
  const first = await selected();
  const other = first === 'card' ? 'second' : 'card';
  expect(offset).toBe(0);
  expect(await selected(other)).toBe(other);
  expect(offset).toBeGreaterThan(0); // the row starts at that card
  expect(await selected('missing')).toBe(first);
  // The first read fails and the next one works: the card that Home sent is still the selected one.
  const executeSql = f.database.executeSql;
  let broken = true;
  const database = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => {
    if (broken) throw new Error('disk I/O error');
    return executeSql(...args);
  } } as unknown as Fixture['database'];
  const cards = (refreshKey: number) => <CreditCardsScreen activeTheme="light" database={database} initialCardId={other} refreshKey={refreshKey} />;
  await act(async () => { view = create(cards(0)); });
  expect(view!.root.findAllByType(CreditCardCarousel)).toHaveLength(0);
  broken = false;
  await act(async () => view!.update(cards(1)));
  expect(view!.root.findByType(CreditCardCarousel).props.selectedCardId).toBe(other);
});
