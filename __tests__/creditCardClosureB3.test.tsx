// B3 (D-U12): a card closes when its debt, reconciled from the movements, is exactly 0. The stored statement no longer
// decides. Every case runs through both routes: the real Tarjetas screen and a confirmed plan of the assistant. Real
// SQLite in Node, in memory, with synthetic data; only native modules and the overview hook are mocked, and the hook
// returns what the real use case computes. Closing day 20, payment day 5.
import React from 'react';
import { Alert, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { creditCardFixture, installFixedClock } from './reproductions/creditCardFixture';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import * as creditCardHooks from '../src/modules/creditCards/hooks';
import { deleteCreditCard } from '../src/modules/creditCards/useCases/manageCreditCards';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { createSqliteSharedExpenseRepository } from '../src/modules/transactions/repositories/sqliteSharedExpenseRepository';
import { createSharedExpenseApi } from '../src/modules/transactions/useCases/createSharedExpenseApi';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { deleteManualTransactionSafely } from '../src/modules/transactions/useCases/saveManualTransaction';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import type { AiCommandPlan } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/creditCards/hooks', () => ({ useCreditCardsOverview: jest.fn() }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
installFixedClock();
afterEach(() => jest.restoreAllMocks());

type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
/** Noon in Colombia. */
const at = (day: string) => new Date(`${day}T17:00:00.000Z`);
const CLOSED = 'closed';
const DEBT = 'No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.';
const TOTAL = 'No se puede cerrar: el total de sus movimientos es demasiado grande para comprobar la deuda.';

function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

/** «Eliminar» in the edit form of the card and then in the confirmation. Returns the messages shown to the user. */
async function closeOnScreen(f: Fixture, now: Date): Promise<string> {
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, now);
  jest.mocked(creditCardHooks.useCreditCardsOverview).mockReturnValue({ loading: false, overview });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  alert.mockClear();
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<CreditCardsScreen initialCardId="card" activeTheme="dark" database={manageSQLiteDatabase(f.database)} />); });
  try {
    const card = overview.cards.find(({ account }) => account.id === 'card')!;
    await act(async () => view.root.findByType(CreditCardCarousel).props.onCardPress(card));
    await act(async () => view.root.findByType(CreditCardFormModal).props.onDelete());
    const confirm = alert.mock.calls[0]![2]!.find(button => button.text === 'Eliminar')!;
    alert.mockClear();
    await act(async () => { await confirm.onPress!(); });
    return alert.mock.calls.map(call => call[1]).join(' | ') || CLOSED;
  } finally { await act(async () => view.unmount()); }
}

async function closeByAssistant(f: Fixture): Promise<string> {
  const plan = { version: 1, answeredFields: [], summary: 'Cerrar tarjeta',
    actions: [{ id: 'close', entity: 'creditCard', operation: 'delete', targetId: 'card', fields: {} }] } as unknown as AiCommandPlan;
  try {
    const { completed } = await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'draft-close', plan);
    expect(completed).toEqual(['Tarjeta cerrada: Visa']);
    return CLOSED;
  } catch (error) { return (error as Error).message; }
}

const ROUTES = { screen: closeOnScreen, assistant: closeByAssistant };
type Route = keyof typeof ROUTES;

/** Closes through one route: a rejection writes nothing; a closure keeps movements, plans and the other accounts. */
async function expectClosure(f: Fixture, route: Route, day: string, expected: string) {
  f.at(at(day));
  const before = tables(f);
  expect(await ROUTES[route](f, at(day))).toBe(expected);
  const after = tables(f);
  if (expected !== CLOSED) {
    expect(after).toEqual(before);
    return;
  }
  expect((await f.card())?.status).toBe('closed');
  expect(after.transactions).toEqual(before.transactions);
  expect(after.installment_purchases).toEqual(before.installment_purchases);
  // The reconciliation refreshes the debt of every active card: only their identity and status are compared.
  const others = (rows?: unknown[]) => (rows as Array<{ id: string; status: string; type: string }>).filter(row => row.id !== 'card')
    .map(row => (row.type === 'creditCard' ? { id: row.id, status: row.status } : row));
  expect(others(after.accounts)).toEqual(others(before.accounts));
}

/** A row that the app does not write today: an older version, a restored backup. */
function legacyRow(f: Fixture, id: string, amount: number, day: string, payment = false) {
  const civil = /^\d/.test(day) ? day : null;
  f.native.prepare(`INSERT INTO transactions (id, amount, currency, description, merchant_name, date, civil_date, date_precision, account_id,
    target_account_id, type, direction, status, payment_method, created_at, updated_at)
    VALUES (?, ?, 'COP', ?, ?, ?, ?, ?, ?, ?, ?, 'outflow', 'posted', ?, '2026-10-01', '2026-10-01');`)
    .run(id, amount, id, id, day, civil, civil && 'date', payment ? 'bank' : 'card', payment ? 'card' : null,
      payment ? 'creditCardPayment' : 'expense', payment ? 'debit' : 'credit');
}
const storedDebt = (f: Fixture, amount: number) =>
  f.native.prepare("UPDATE accounts SET debt_balance_amount = ? WHERE id = 'card';").run(amount);
const withoutClosingDay = (f: Fixture) => f.native.exec("UPDATE accounts SET description = NULL WHERE id = 'card';");

async function boughtAndPaid(f: Fixture, amount: number, installments: number, paid: number, payDay: string) {
  await f.purchase(amount, installments, at('2026-10-11'));
  await f.reconcile(at('2026-10-11'));
  await f.pay(paid, at(payDay), paid === amount ? 'fullDebt' : 'partial');
}

const CASES: Array<[string, string, string, (f: Fixture) => unknown]> = [
  ['example 4: paid in full after the closing day', '2026-10-26', CLOSED, f => boughtAndPaid(f, 300000, 1, 300000, '2026-10-25')],
  ['pending debt', '2026-10-26', DEBT, f => boughtAndPaid(f, 300000, 1, 100000, '2026-10-25')],
  ['installments without a date and debt', '2026-10-26', DEBT, f => { withoutClosingDay(f); return boughtAndPaid(f, 600000, 6, 100000, '2026-10-25'); }],
  ['no closing day, paid the next month', '2026-11-06', CLOSED, f => { withoutClosingDay(f); return boughtAndPaid(f, 600000, 6, 600000, '2026-11-05'); }],
  ['no closing day, stored installment of 33.333,333, paid', '2026-10-26', CLOSED, async f => {
    withoutClosingDay(f);
    await boughtAndPaid(f, 100000, 3, 100000, '2026-10-25');
    f.native.exec('UPDATE installment_purchases SET monthly_amount = 33333.333;');
  }],
  ['credit balance: the paid purchase was deleted', '2026-10-26', CLOSED, async f => {
    await boughtAndPaid(f, 300000, 1, 300000, '2026-10-25');
    const transaction = (await f.transactionRepository.getTransactions()).find(item => item.type === 'expense')!;
    await deleteManualTransactionSafely({ ...f, accounts: await f.accountRepository.getAccounts(), transaction });
  }],
  ['future purchase not paid', '2026-10-15', DEBT, f => legacyRow(f, 'Futura', 80000, '2026-12-01')],
  ['purchase covered by a payment with a future date', '2026-10-15', CLOSED, f => {
    legacyRow(f, 'Compra', 80000, '2026-10-05'); legacyRow(f, 'Pago', 80000, '2026-12-01', true); }],
  ['stored debt 0 but the movements owe 300.000', '2026-10-26', DEBT, async f => { await f.purchase(300000, 1, at('2026-10-11')); storedDebt(f, 0); }],
  ['stored debt 500.000 without movements', '2026-10-26', CLOSED, f => storedDebt(f, 500000)],
  ['unreadable date with debt 0', '2026-10-15', CLOSED, f => {
    legacyRow(f, 'Compra', 100, 'sin-fecha'); legacyRow(f, 'Pago', 100, '2026-10-06', true); }],
  ['one amount with three decimals', '2026-10-15', 'No se puede cerrar: el importe de «Pago», del 6/10/2026, no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.',
    f => legacyRow(f, 'Pago', 0.005, '2026-10-06', true)],
  ['negative amount and unreadable date', '2026-10-15', 'No se puede cerrar: el importe de «Tienda» no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.',
    f => legacyRow(f, 'Tienda', -100, 'sin-fecha')],
  ['two wrong amounts that cancel each other', '2026-10-15',
    'No se puede cerrar: el importe de «Pago», del 6/10/2026, no es válido. Hay 1 movimiento más así. Ábrelos en Movimientos y vuelve a escribir sus importes.',
    f => { legacyRow(f, 'Tienda', 0.005, '2026-10-05'); legacyRow(f, 'Pago', 0.005, '2026-10-06', true); }],
  ['three wrong amounts', '2026-10-15',
    'No se puede cerrar: el importe de «Pago», del 7/10/2026, no es válido. Hay 2 movimientos más así. Ábrelos en Movimientos y vuelve a escribir sus importes.',
    f => { legacyRow(f, 'A', 0.005, '2026-10-05'); legacyRow(f, 'B', 0.001, '2026-10-06'); legacyRow(f, 'Pago', 0.006, '2026-10-07', true); }],
  ['a wrong amount without merchant: its description', '2026-10-15',
    'No se puede cerrar: el importe de «Compra antigua», del 5/10/2026, no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.', f => {
      legacyRow(f, 'Tienda', -100, '2026-10-05');
      f.native.exec("UPDATE transactions SET merchant_name = NULL, description = 'Compra antigua';");
    }],
  ['a wrong amount without any name', '2026-10-15',
    'No se puede cerrar: el importe de un movimiento, del 5/10/2026, no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.', f => {
      legacyRow(f, 'Tienda', -100, '2026-10-05');
      f.native.exec("UPDATE transactions SET merchant_name = NULL, description = '';");
    }],
  ['wrong amounts that are cancelled or of another card', '2026-10-15', CLOSED, f => {
    f.native.exec(`INSERT INTO accounts (id, name, type, status, currency, balance_amount, debt_balance_amount, created_at, updated_at)
      VALUES ('other', 'Otra', 'creditCard', 'active', 'COP', 0, 0, '2026-01-01', '2026-01-01');`);
    legacyRow(f, 'Cancelada', 0.005, '2026-10-05'); legacyRow(f, 'Ajena', 0.005, '2026-10-05');
    f.native.exec("UPDATE transactions SET status = 'cancelled' WHERE id = 'Cancelada'; UPDATE transactions SET account_id = 'other' WHERE id = 'Ajena';");
  }],
  // Every amount is exact, but their sum is not: the stored debt is 0 and one cent is really owed.
  ['125 trillion bought and one cent less paid', '2026-10-15', TOTAL, f => {
    legacyRow(f, 'A', 60000000000000.01, '2026-10-05'); legacyRow(f, 'B', 65000000000000.37, '2026-10-05');
    legacyRow(f, 'C', 60000000000000, '2026-10-06', true); legacyRow(f, 'D', 65000000000000.37, '2026-10-06', true);
  }],
  ['totals too large and a wrong amount: the movement is named, not the total', '2026-10-15',
    'No se puede cerrar: el importe de «Tienda», del 7/10/2026, no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.', f => {
      legacyRow(f, 'A', 60000000000000.01, '2026-10-05'); legacyRow(f, 'B', 65000000000000.37, '2026-10-05');
      legacyRow(f, 'Tienda', 0.005, '2026-10-07');
    }],
  ['a card without movements', '2026-10-15', CLOSED, () => undefined],
];

test('without a reconciliation first, the movements still decide: stored debt 0 and a purchase not paid', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(300000, 1, at('2026-10-11'));
    storedDebt(f, 0);
    const before = tables(f);
    await expect(deleteCreditCard(f.creditCardRepository, 'card')).rejects.toThrow(DEBT);
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

describe.each(Object.keys(ROUTES) as Route[])('closing from the %s', route => {
  test.each(CASES)('%s (%s): %s', async (_name, day, expected, movements) => {
    const f = await creditCardFixture();
    try {
      f.at(at('2026-10-15'));
      await movements(f);
      await expectClosure(f, route, day, expected);
    } finally { f.native.close(); }
  });

  // 300000.001 shows as 300.000, the same text that the person types; 300000.019 shows as 300.000,02.
  test.each([['purchase', 300000.001, false], ['purchase', 300000.019, false], ['purchase', -300000, false],
    ['payment', 300000.001, true], ['payment', 300000.019, true], ['payment', -300000, true]] as const)(
    'a wrong %s of %s is corrected in the Movimientos screen and then the card closes', async (_kind, wrong, payment) => {
    const f = await creditCardFixture();
    try {
      await boughtAndPaid(f, 300000, 1, 300000, '2026-10-15');
      f.native.prepare("UPDATE transactions SET amount = ?, merchant_name = 'Tienda' WHERE type = ?;").run(wrong, payment ? 'creditCardPayment' : 'expense');
      await expectClosure(f, route, '2026-10-15',
        `No se puede cerrar: el importe de «Tienda», del ${payment ? 15 : 11}/10/2026, no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.`);
      expect(await correctOnScreen(f, 'Tienda', '300000')).toEqual([]);
      await expectClosure(f, route, '2026-10-15', CLOSED);
    } finally { f.native.close(); }
  });

  test('a purchase of a shared expense closes; its wrong amount can only go back to the shared total', async () => {
    const f = await creditCardFixture();
    try {
      f.at(at('2026-10-11'));
      const api = createSharedExpenseApi(createSqliteSharedExpenseRepository(f.database));
      const { entityId: contactId } = await api.saveContact('person', 'Amiga');
      await api.createPurchase('purchase', {
        purchase: { accountId: 'card', amount: 300000, merchantName: 'Cena', operationType: 'Crédito', occurrence: { kind: 'date', date: '2026-10-11' } },
        distribution: { mode: 'amounts', personalAmount: 150000, participants: [{ contactId, amount: 150000 }] },
      });
      await f.reconcile(at('2026-10-11'));
      await expectClosure(f, route, '2026-10-15', DEBT);
      await f.pay(300000, at('2026-10-15'), 'fullDebt');
      const shared = () => { const { shared_expenses, transaction_splits } = tables(f); return { shared_expenses, transaction_splits }; };
      f.native.exec("UPDATE transactions SET amount = 300000.001 WHERE type = 'expense';");
      await expectClosure(f, route, '2026-10-15',
        'No se puede cerrar: el importe de «Cena», del 11/10/2026, no es válido. Ábrelo en Movimientos y vuelve a escribir el importe.');
      // The use case rejects it («Modifica el importe y sus participaciones desde gastos compartidos.»); the screen says less.
      const rejected = tables(f);
      expect(await correctOnScreen(f, 'Cena', '200000')).toEqual(['Error guardando la transacción.']);
      expect(tables(f)).toEqual(rejected);
      expect(await correctOnScreen(f, 'Cena', '300000')).toEqual([]);
      const before = shared();
      await expectClosure(f, route, '2026-10-15', CLOSED);
      expect(shared()).toEqual(before);
    } finally { f.native.close(); }
  });
});

test('an amount that nobody types is kept: editing only the name, also after typing the amount of another movement', async () => {
  const f = await creditCardFixture();
  try {
    f.at(at('2026-10-15'));
    legacyRow(f, 'Tienda', 300000.001, '2026-10-05');
    legacyRow(f, 'Otra', 100, '2026-10-06');
    const stored = (id: string) => f.native.prepare('SELECT amount, merchant_name AS name FROM transactions WHERE id = ?;').all(id)[0];
    const alerts = await inMovimientos(f, async form => {
      await form.open('Tienda');
      await form.rename('Tienda nueva');
      await form.save();
      expect(stored('Tienda')).toEqual({ amount: 300000.001, name: 'Tienda nueva' });
      await form.open('Otra');
      await form.type('200');
      await form.save();
      expect(stored('Otra')).toEqual({ amount: 200, name: 'Otra' });
      await form.open('Tienda nueva');
      await form.rename('Tienda final');
      await form.save();
    });
    expect(alerts).toEqual([]);
    expect(stored('Tienda')).toEqual({ amount: 300000.001, name: 'Tienda final' });
  } finally { f.native.close(); }
});

/** Opens the movement in the Movimientos screen, types the amount in its field and saves. Returns the messages shown. */
const correctOnScreen = (f: Fixture, name: string, amount: string) => inMovimientos(f, async form => {
  await form.open(name);
  await form.type(amount);
  await form.save();
});

interface MovementForm {
  open(name: string): Promise<void>;
  type(amount: string): Promise<void>;
  rename(name: string): Promise<void>;
  save(): Promise<void>;
}

async function inMovimientos(f: Fixture, steps: (form: MovementForm) => Promise<void>): Promise<string[]> {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  alert.mockClear();
  let view!: ReactTestRenderer;
  const database = manageSQLiteDatabase(f.database);
  // As in the app: after a save, the parent asks the list to read again.
  const screen = (refreshKey: number) => (
    <TransactionsScreen activeTheme="dark" database={database} refreshKey={refreshKey} onForceRefresh={() => view.update(screen(refreshKey + 1))} />
  );
  await act(async () => { view = create(screen(0)); });
  const modal = () => view.root.findByType(AddTransactionModal);
  const write = (text: string) => act(async () => modal().findAll(node =>
    node.type === TextInput && node.props.accessibilityLabel === 'Importe en pesos')[0]!.props.onChangeText(text));
  try {
    await steps({
      open: async name => {
        const card = view.root.findAllByType(TransactionCard).find(item => item.props.tx.merchantName === name)!;
        await act(async () => card.props.onPress(card.props.tx));
        await act(async () => view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
      },
      type: async amount => { await write(''); await write(amount); },
      rename: name => act(async () => modal().props.setNewMerchant(name)),
      save: () => act(async () => modal().props.onSave()),
    });
    return alert.mock.calls.map(call => String(call[1]));
  } finally { await act(async () => view.unmount()); }
}
