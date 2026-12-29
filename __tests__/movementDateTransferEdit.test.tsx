// Stage 4.6B, PR 4 (docs/fase-4/PLAN.md): date, details, transfer and the edit of a refund. Real screen on real SQLite in
// Node, synthetic data. TalkBack, the keyboard and the largest font are only checked on a device.
import React from 'react';
import { Alert, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
let alert: jest.SpyInstance;
beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

/** Only the clock: the screen still waits with the real timers. */
const setClock = (now: string) => jest.useFakeTimers({ now: new Date(now), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate',
  'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
const EXTRA = `INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at) VALUES
    ('gold','Oro','creditCard','active','COP',0,0,'2026-01-01','2026-01-01'), ('cash','Billetera','cash','active','COP',50000,NULL,'2026-01-01','2026-01-01');
  INSERT INTO categories (id,name,type,macro_category,color) VALUES
    ('a','Arriendo','expense','Vida','#ffffff'), ('b','Bus','expense','Vida','#ffffff'), ('s','Salario','income','income','#ffffff')`;

async function setup(before?: (f: Fixture) => Promise<unknown>) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(EXTRA);
  await before?.(f);
  let view!: ReactTestRenderer;
  const screen = (refreshKey: number) => (
    <TransactionsScreenWithAdd activeTheme="dark" database={f.database} refreshKey={refreshKey}
      onForceRefresh={() => view.update(screen(refreshKey + 1))} initialDraft={before ? undefined : { accountId: '', action: 'create' }} />
  );
  await act(async () => { view = create(screen(0)); });
  const form = () => view.root.findByType(AddTransactionModal);
  const controls = () => form().findAll(node => typeof node.type !== 'string' && typeof node.props.onPress === 'function'
    && typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityState);
  /** What TalkBack says of the controls with this text. */
  const said = (text: string) => [...new Set(controls().map(node => String(node.props.accessibilityLabel)).filter(label => label.includes(text)))];
  const state = (text: string) => controls().find(node => String(node.props.accessibilityLabel).includes(text))?.props.accessibilityState;
  /** `last`: with both pickers of a transfer open, the option of the destination. */
  const tap = (start: string, last = false) => act(async () => {
    await controls().filter(node => String(node.props.accessibilityLabel).startsWith(start)).at(last ? -1 : 0)!.props.onPress();
  });
  const input = (label: string) => form().findAllByType(TextInput).find(node => node.props.accessibilityLabel === label);
  const write = (label: string, text: string) => act(async () => input(label)!.props.onChangeText(text));
  const save = () => act(async () => form().props.onSave());
  const all = (sql: string) => f.native.prepare(sql).all();
  const money = () => all('SELECT id, balance_amount AS balance, debt_balance_amount AS debt FROM accounts ORDER BY id') as { id: string; balance: number; debt: number | null }[];
  const debts = () => Object.fromEntries(money().filter(({ debt }) => debt !== null).map(({ id, debt }) => [id, debt]));
  const balances = () => Object.fromEntries(money().filter(({ debt }) => debt === null).map(({ id, balance }) => [id, balance]));
  const edit = async (id: string) => {
    const { props } = view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === id)!;
    await act(async () => props.onPress(props.tx));
    await act(async () => view.root.findByType(CategorizationModal).props.onEditTransaction(props.tx));
  };
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, form, said, state, tap, input, write, saveForm: save, all, money, debts, balances, edit, close };
}
type Screen = Awaited<ReturnType<typeof setup>>;

const insert = (f: Fixture, values: Record<string, string | number>) => {
  const row = { amount: 3000, currency: 'COP', description: 'Tienda', merchant_name: 'Tienda', date: '2026-10-05', account_id: 'bank', type: 'expense',
    direction: 'outflow', status: 'posted', payment_method: 'debit', created_at: '2026-10-05', updated_at: '2026-10-05', ...values };
  f.native.prepare(`INSERT INTO transactions (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row));
};
const fillExpense = async (s: Screen) => {
  await s.write('Importe en pesos', '3000');
  await s.write('Descripción', 'Tienda');
  await s.tap('Arriendo');
};

describe('the date', () => {
  const dates = (s: Screen) => s.all('SELECT civil_date AS date, date_precision AS precision FROM transactions');

  // In the first and the last one, it is already the next day in UTC.
  test.each([
    ['late at night', '2026-10-12T03:30:00Z', '2026-10-11', '2026-10-10'],
    ['the first day of a month', '2026-03-01T15:00:00Z', '2026-03-01', '2026-02-28'],
    ['the last night of the year', '2026-01-01T04:59:00Z', '2025-12-31', '2025-12-30'],
  ])('«Hoy» and «Ayer» are the days of Colombia: %s', async (_name, now, today, yesterday) => {
    setClock(now);
    for (const [days, expected] of [[[], today], [['Ayer'], yesterday], [['Ayer', 'Hoy'], today]] as const) {
      const s = await setup();
      try {
        expect([s.state('Hoy'), s.input('Fecha')]).toEqual([{ selected: true }, undefined]);
        await fillExpense(s);
        for (const day of days) await s.tap(day);
        await s.saveForm();
        expect(alert).not.toHaveBeenCalled();
        expect(dates(s)).toEqual([{ date: expected, precision: 'date' }]);
      } finally { await s.close(); }
    }
  });

  test('another date is written; a future one is rejected without writes, even if it is already that day in UTC', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    setClock('2026-10-12T03:30:00Z');
    const s = await setup();
    try {
      await fillExpense(s);
      const start = s.money();
      await s.tap('Otra fecha');
      await s.write('Fecha', '2026-10-12');
      await s.saveForm();
      expect(alert).toHaveBeenLastCalledWith('Error', 'La fecha no puede ser posterior a hoy.');
      expect([dates(s), s.money(), s.form().props.visible]).toEqual([[], start, true]);
      // Writing the date of a shortcut does not take the field away.
      await s.write('Fecha', '2026-10-10');
      expect(s.input('Fecha')).toBeDefined();
      await s.write('Fecha', '2026-09-30');
      await s.saveForm();
      expect(dates(s)).toEqual([{ date: '2026-09-30', precision: 'date' }]);
    } finally { await s.close(); }
  });

  test('editing shows the saved date, and choosing the same day again does not rewrite it', async () => {
    setClock('2026-10-12T03:30:00Z');
    const s = await setup(async f => { insert(f, { id: 'old', date: '2026-10-05' }); insert(f, { id: 'today', date: '2026-10-11T00:00:00.000Z' }); });
    try {
      await s.edit('old');
      expect([s.state('Otra fecha'), s.input('Fecha')!.props.value]).toEqual([{ selected: true }, '2026-10-05']);
      await s.edit('today');
      await s.tap('Hoy');
      await s.tap('Otra fecha');
      await s.tap('Hoy');
      await s.write('Descripción', 'Editado');
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect(s.all("SELECT merchant_name AS name, date, civil_date AS civil FROM transactions WHERE id = 'today'"))
        .toEqual([{ name: 'Editado', date: '2026-10-11T00:00:00.000Z', civil: null }]);
    } finally { await s.close(); }
  });
});

describe('«Más detalles»', () => {
  test('a new movement starts with it closed, and what is written inside is saved', async () => {
    const s = await setup();
    try {
      expect([s.said('más detalles'), s.input('Nota (opcional)')]).toEqual([['Hora y nota, opcionales, más detalles'], undefined]);
      await fillExpense(s);
      await s.tap('Ayer');
      await s.tap('Hora y nota');
      await s.write('Nota (opcional)', 'Con Ana');
      await s.tap('Agregar hora');
      await s.write('Hora en Colombia', '08:15');
      await s.tap('Hora y nota');
      expect(s.said('más detalles')).toEqual(['Hora: 08:15 · Nota: Con Ana, más detalles']);
      await s.saveForm();
      expect(s.all('SELECT local_time AS time, notes FROM transactions')).toEqual([{ time: '08:15', notes: 'Débito • Con Ana' }]);
    } finally { await s.close(); }
  });

  test('editing says, without opening it, that there is an hour and a note, and keeps them', async () => {
    const s = await setup(async f => insert(f, { id: 'full', date: '2026-10-05T13:15:00.000Z', civil_date: '2026-10-05', local_time: '08:15',
      time_zone: 'America/Bogota', date_precision: 'dateTime', notes: 'Débito • Con Ana' }));
    try {
      const saved = () => s.all('SELECT date, civil_date, local_time, date_precision, notes FROM transactions');
      const start = saved();
      await s.edit('full');
      expect([s.said('más detalles'), s.state('más detalles')]).toEqual([['Hora: 08:15 · Nota: Con Ana, más detalles'], { expanded: false }]);
      await s.write('Descripción', 'Editado');
      await s.saveForm();
      expect([alert.mock.calls, saved(), s.all('SELECT merchant_name AS name FROM transactions')]).toEqual([[], start, [{ name: 'Editado' }]]);
    } finally { await s.close(); }
  });

  test('closing it with an hour that was never written takes the hour away: hidden, it would block the save', async () => {
    const s = await setup();
    try {
      await fillExpense(s);
      await s.tap('Hora y nota');
      await s.tap('Agregar hora');
      await s.tap('Hora y nota');
      expect(s.state('más detalles')).toEqual({ expanded: false });
      await s.saveForm();
      expect([alert.mock.calls, s.all('SELECT local_time AS time FROM transactions')]).toEqual([[], [{ time: null }]]);
    } finally { await s.close(); }
  });
});

describe('a transfer', () => {
  const start = async (amount: string) => {
    const s = await setup();
    await s.tap('Transferir');
    await s.write('Importe en pesos', amount);
    await s.write('Descripción', 'Traslado');
    return s;
  };

  test('both sides offer only debit accounts and are never the same one', async () => {
    const s = await start('2000');
    try {
      await s.tap('Banco,', true);
      expect(s.said('Cuenta de destino')).toEqual(['Cuenta de destino, Banco, Cuenta débito']);
      await s.tap('Cuenta de origen');
      expect(['Visa', 'Oro', 'Otra tarjeta', 'Crear tarjeta'].flatMap(s.said)).toEqual([]);
      // The destination becomes the source: it has to be chosen again, and the source is not offered.
      await s.tap('Banco,');
      expect([s.said('Cuenta de origen'), s.said('Cuenta de destino')]).toEqual([['Cuenta de origen, Banco, Cuenta débito'], ['Cuenta de destino, Elige una cuenta']]);
      const before = s.money();
      await s.saveForm();
      expect([alert.mock.calls.length, s.money(), s.all('SELECT id FROM transactions')]).toEqual([1, before, []]);
      // Its options are in sight again, without opening it.
      await s.tap('Cuenta de origen');
      await s.tap('Banco,');
      expect(['Banco,', 'Destino,', 'Billetera,', 'Visa', 'Oro', 'Otra tarjeta'].flatMap(s.said).filter(label => !label.startsWith('Cuenta de')))
        .toEqual(['Destino, Cuenta débito', 'Billetera, Efectivo']);
      await s.write('Nuevo banco o cuenta de destino', 'Fresco');
      await s.tap('Crear banco de destino');
      expect([s.said('Cuenta de origen'), s.said('Cuenta de destino')]).toEqual([['Cuenta de origen, Banco, Cuenta débito'], ['Cuenta de destino, Fresco, Cuenta débito']]);
      await s.tap('Cuenta de destino');
      await s.tap('Billetera,');
      await s.saveForm();
      expect(s.balances()).toMatchObject({ bank: 998000, cash: 52000, target: 0 });
    } finally { await s.close(); }
  });

  // The form repeats the rule of the save to show it: these are the amounts that would tell them apart.
  test.each([
    ['100', 1, '1', 4999899, 1000100], ['15000', 60, '60', 4984940, 1015000], ['12345,67', 49, '49', 4987605.33, 1012345.67], ['1000125', 4001, '4.001', 3995874, 2000125]])(
    'the 4x1000 of %s that the form says is the one that is deducted', async (amount, tax, shown, target, bank) => {
      const s = await start(amount);
      try {
        await s.tap('Banco,', true);
        await s.tap('Cuenta de origen');
        await s.tap('Destino,');
        s.native.exec("UPDATE accounts SET balance_amount = 5000000 WHERE id = 'target'");
        expect(s.said('Cobro 4x1000')).toEqual(['Cobro 4x1000, No se descuenta en esta transferencia']);
        await s.tap('Cobro 4x1000');
        expect(s.said('Cobro 4x1000')[0]!.replace(/\s/g, ' ')).toBe(`Cobro 4x1000, Se descontarán $ ${shown} además del importe`);
        await s.saveForm();
        expect(alert).not.toHaveBeenCalled();
        expect(s.all("SELECT amount, account_id AS account FROM transactions WHERE id LIKE '%-4x1000'")).toEqual([{ amount: tax, account: 'target' }]);
        expect(s.balances()).toEqual({ target, bank, cash: 50000 });
      } finally { await s.close(); }
    });

  // The app does not open the edit of a transfer yet (`handleCardPress`): this holds the form to the save.
  test('editing one says the tax it was saved with while the amount stays, and the new one if it changes', async () => {
    const s = await setup(async f => {
      insert(f, { id: 't', amount: 15000, type: 'internalTransfer', target_account_id: 'target', notes: 'Transferencia • Registro manual' });
      insert(f, { id: 't-in', amount: 15000, type: 'internalTransfer', direction: 'inflow', account_id: 'target', target_account_id: 'bank' });
      insert(f, { id: 't-4x1000', amount: 61, description: 'Impuesto 4x1000' });
    });
    try {
      const taxes = () => s.all("SELECT amount FROM transactions WHERE id = 't-4x1000'");
      const before = s.balances();
      await s.edit('t');
      expect(s.said('Cobro 4x1000')[0]).toMatch(/Se descontarán \$\s61 además/);
      await s.saveForm();
      expect([taxes(), s.balances()]).toEqual([[{ amount: 61 }], before]);
      await s.edit('t');
      await s.write('Importe en pesos', '20000');
      expect(s.said('Cobro 4x1000')[0]).toMatch(/Se descontarán \$\s80 además/);
      await s.saveForm();
      expect([alert.mock.calls, taxes(), s.balances()]).toEqual([[], [{ amount: 80 }], { ...before, bank: before.bank! - 5019, target: before.target! + 5000 }]);
      await s.edit('t');
      await s.tap('Cobro 4x1000');
      await s.saveForm();
      expect([taxes(), s.balances().bank]).toEqual([[], before.bank! - 5019 + 80]);
      await s.edit('t');
      await s.tap('Cobro 4x1000');
      expect(s.said('Cobro 4x1000')[0]).toMatch(/Se descontarán \$\s80 además/);
      await s.saveForm();
      expect([taxes(), s.balances().bank]).toEqual([[{ amount: 80 }], before.bank! - 5019]);
    } finally { await s.close(); }
  });
});

describe('a refund of a card that becomes an expense', () => {
  const refund = async (f: Fixture) => {
    // A real debt next to it: without it, a debt of zero could not go down.
    await f.save({ accountId: 'card', amount: 9000, merchantName: 'Compra', operationType: 'Crédito' });
    insert(f, { id: 'refund', account_id: 'card', type: 'refund', direction: 'inflow', payment_method: 'credit', credit_card_hint: 'Visa',
      notes: 'Crédito • Registro manual | Cuotas: 6 | Sin intereses: 2' });
  };
  const toExpense = async () => {
    const s = await setup(refund);
    await s.edit('refund');
    await s.tap('Gasto');
    return s;
  };
  const row = (s: Screen) => s.all("SELECT type, direction, account_id AS account, payment_method AS method FROM transactions WHERE id = 'refund'");
  const plans = (s: Screen) => s.all("SELECT account_id AS account, installment_count AS count FROM installment_purchases WHERE transaction_id = 'refund'");

  test('starts without an account and with one installment, and does not save until one is chosen', async () => {
    const s = await toExpense();
    try {
      const { newAccount, newOperationType, newCreditCardHint, creditInstallmentCount, hasInterestFreeInstallments, interestFreeInstallmentCount } = s.form().props;
      expect([s.said('Pagas con'), newAccount, newOperationType, newCreditCardHint, creditInstallmentCount, hasInterestFreeInstallments, interestFreeInstallmentCount])
        .toEqual([['Pagas con, Elige una cuenta'], '', 'Débito', '', '1', false, '']);
      const start = [s.money(), row(s)];
      await s.saveForm();
      expect(alert).toHaveBeenCalledTimes(1);
      expect([s.money(), row(s)]).toEqual(start);
    } finally { await s.close(); }
  });

  test('no debt changes with a debit account; with a card, only the debt of that card', async () => {
    const debit = await toExpense();
    try {
      const [debts, balances] = [debit.debts(), debit.balances()];
      expect(debts).toEqual({ card: 9000, gold: 0 });
      await debit.tap('Pagas con');
      await debit.tap('Banco,');
      await debit.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect([row(debit), plans(debit)]).toEqual([[{ type: 'expense', direction: 'outflow', account: 'bank', method: 'debit' }], []]);
      expect([debit.debts(), debit.balances()]).toEqual([debts, { ...balances, bank: balances.bank! - 3000 }]);
    } finally { await debit.close(); }
    const card = await toExpense();
    try {
      const [debts, balances] = [card.debts(), card.balances()];
      await card.tap('Pagas con');
      await card.tap('Oro,');
      await card.tap('3 cuotas');
      await card.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect([row(card), plans(card)]).toEqual([[{ type: 'expense', direction: 'outflow', account: 'gold', method: 'credit' }], [{ account: 'gold', count: 3 }]]);
      expect([card.debts(), card.balances()]).toEqual([{ ...debts, gold: 3000 }, balances]);
    } finally { await card.close(); }
  });
});

test('the suggested descriptions only appear in an income, not in a refund, and fill the description', async () => {
  const s = await setup(async f => insert(f, { id: 'refund', type: 'refund', direction: 'inflow' }));
  try {
    const suggested = () => ['Venta', 'Intereses', 'Regalo'].flatMap(s.said);
    await s.edit('refund');
    expect(suggested()).toEqual([]);
    for (const type of ['Gasto', 'Transferir']) {
      await s.tap(type);
      expect(suggested()).toEqual([]);
    }
    await s.tap('Ingreso');
    expect(suggested()).toEqual(['Venta', 'Intereses', 'Regalo']);
    await s.tap('Regalo');
    expect(s.input('Descripción')!.props.value).toBe('Regalo');
  } finally { await s.close(); }
});
