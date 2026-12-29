// Stage 4.6C (docs/fase-4/PLAN.md): transfers, dates, failures and states of Movements (PR 1), its header and filters (PR 2), its row (PR 3) and its detail (PR 4). Real screen on real SQLite in
// Node, synthetic data. The buttons are pressed in the sheet itself, as the person does; TalkBack and layout need a device.
import React from 'react';
import { Alert, ScrollView, SectionList, StatusBar, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { AccountPickerModal, CategoryPickerModal, DebitAccountModal, InlineOpTypeModal, InstallmentPickerModal, MonthPickerModal } from '../src/modules/transactions/ui/components/FilterModals';
import { MovementSwitch } from '../src/modules/transactions/ui/components/MovementSwitch';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { createSqliteCreditCardAlertRepository } from '../src/modules/creditCards/repositories';
import { Button, MoneyText } from '../src/shared/components';
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { createWriteGuard, WriteGuardContext } from '../src/shared/hooks';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
let alert: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
const insert = (f: Fixture, values: Record<string, string | number>) => {
  const row = { amount: 15000, currency: 'COP', description: 'Tienda', merchant_name: 'Tienda', date: '2026-10-05', account_id: 'bank', type: 'expense',
    direction: 'outflow', status: 'posted', payment_method: 'debit', created_at: '2026-10-05', updated_at: '2026-10-05', ...values };
  f.native.prepare(`INSERT INTO transactions (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row));
};
/** 15.000 from «Banco» to «Destino», with a 4x1000 of 61 that the person put in a category. */
const transfer = (f: Fixture) => {
  insert(f, { id: 't', type: 'internalTransfer', target_account_id: 'target', description: 'Traslado', merchant_name: 'Traslado', notes: 'Transferencia • Registro manual' });
  insert(f, { id: 't-in', type: 'internalTransfer', direction: 'inflow', account_id: 'target', target_account_id: 'bank', description: 'Entrada: Traslado', merchant_name: 'Entrada: Traslado' });
  insert(f, { id: 't-4x1000', amount: 61, description: 'Impuesto 4x1000', merchant_name: 'Impuesto 4x1000', category_id: 'food', subcategory_id: 'fees' });
};

async function setup(before: (f: Fixture) => unknown = () => undefined) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
      ('food','Mercado','expense','food','#ffffff'), ('fun','Ocio','expense','entertainment','#ffffff');
    INSERT INTO subcategories (id,category_id,name,created_at,updated_at) VALUES ('fees','food','Comisiones','2026-01-01','2026-01-01')`);
  await before(f);
  return f;
}

async function open(before?: (f: Fixture) => unknown, failOnStart?: string) {
  const f = await setup(before);
  f.failOn(failOnStart);
  let view!: ReactTestRenderer;
  // One guard for the whole app, as AppNavigator gives it.
  const guard = createWriteGuard();
  const screen = (refreshKey: number) => (
    <WriteGuardContext.Provider value={guard}>
      <TransactionsScreen activeTheme="dark" database={f.database} refreshKey={refreshKey} onForceRefresh={() => view.update(screen(refreshKey + 1))} />
    </WriteGuardContext.Provider>
  );
  await act(async () => { view = create(screen(0)); });
  const textOf = (node: ReactTestInstance) => node.findAllByType(Text).map(text => [text.props.children].flat(3).join('')).join(' ');
  const sheet = () => view.root.findByType(CategorizationModal);
  const press = (label: string, inside: ReactTestInstance = view.root) => act(async () => {
    const button = inside.findAll(node => typeof node.type !== 'string' && typeof node.props.onPress === 'function' && textOf(node) === label)[0];
    if (!button) throw new Error(`No button «${label}»`);
    await button.props.onPress();
  });
  const tapRow = (id: string) => act(async () => {
    const { props } = view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === id)!;
    await props.onPress(props.tx);
  });
  const confirmDelete = async () => {
    await press('Eliminar', sheet());
    const [, message, buttons] = alert.mock.calls.pop()!;
    await act(async () => buttons.at(-1).onPress());
    return message as string;
  };
  const all = (sql: string) => f.native.prepare(sql).all();
  const balances = () => Object.fromEntries((all("SELECT id, balance_amount AS amount FROM accounts WHERE type = 'bankAccount'") as { id: string; amount: number }[])
    .map(({ id, amount }) => [id, amount]));
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, view, guard, said: () => textOf(view.root), sheet, press, tapRow, confirmDelete, all, balances, close,
    form: () => view.root.findByType(AddTransactionModal) };
}

describe('a transfer', () => {
  test.each(['t', 't-in'])('opens from its row %s, always on the side that can be edited, and keeps money and the category of its tax', async row => {
    const s = await open(transfer);
    try {
      const before = s.balances();
      await s.tapRow(row);
      expect([s.sheet().props.visible, s.sheet().props.tx.id]).toEqual([true, 't']);
      const sheetText = s.sheet().findAllByType(Text).map(text => [text.props.children].flat(3).join('')).join(' ');
      expect(sheetText).toContain('Banco → Destino');
      expect(sheetText).not.toMatch(/Categoría|categoría|regla|Tipo de pago/);
      await s.press('Editar', s.sheet());
      expect([s.form().props.visible, s.form().props.newType, s.form().props.newAccount, s.form().props.newTargetAccount])
        .toEqual([true, 'internalTransfer', 'bank', 'target']);
      await act(async () => s.form().props.setNewMerchant('Ahorro'));
      await act(async () => s.form().props.onSave());
      expect(alert).not.toHaveBeenCalled();
      expect(s.balances()).toEqual(before);
      expect(s.all("SELECT id, amount, merchant_name AS name, category_id AS category, subcategory_id AS sub FROM transactions ORDER BY id")).toEqual([
        { id: 't', amount: 15000, name: 'Ahorro', category: null, sub: null },
        { id: 't-4x1000', amount: 61, name: 'Impuesto 4x1000', category: 'food', sub: 'fees' },
        { id: 't-in', amount: 15000, name: 'Entrada: Ahorro', category: null, sub: null },
      ]);
    } finally { await s.close(); }
  });

  test('with another amount its tax is calculated again and keeps its category', async () => {
    const s = await open(transfer);
    try {
      const before = s.balances();
      await s.tapRow('t');
      await s.press('Editar', s.sheet());
      await act(async () => s.form().props.setNewAmount('20000'));
      await act(async () => s.form().props.onSave());
      expect(s.all("SELECT amount, category_id AS category, subcategory_id AS sub FROM transactions WHERE id = 't-4x1000'"))
        .toEqual([{ amount: 80, category: 'food', sub: 'fees' }]);
      expect(s.balances()).toEqual({ bank: before.bank! - 5019, target: before.target! + 5000 });
    } finally { await s.close(); }
  });

  test('is deleted whole from the incoming row, after saying what goes with it', async () => {
    const s = await open(transfer);
    try {
      const before = s.balances();
      await s.tapRow('t-in');
      expect(await s.confirmDelete()).toMatch(/salida, la entrada y el 4x1000.*saldos de las dos cuentas/);
      expect([alert.mock.calls, s.all('SELECT id FROM transactions'), s.sheet().props.visible]).toEqual([[], [], false]);
      expect(s.balances()).toEqual({ bank: before.bank! + 15061, target: before.target! - 15000 });
    } finally { await s.close(); }
  });

  test('without its outgoing side it says so instead of opening something that cannot be saved', async () => {
    const s = await open(f => { transfer(f); f.native.exec("DELETE FROM transactions WHERE id = 't'"); });
    try {
      await s.tapRow('t-in');
      expect(s.sheet().props.visible).toBe(false);
      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert.mock.calls[0]![1]).toMatch(/no se encontró su salida/i);
    } finally { await s.close(); }
  });

  test('with a closed account, saving the edit says why and writes nothing', async () => {
    const s = await open(f => { transfer(f); f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'target'"); });
    try {
      const before = [s.balances(), s.all('SELECT * FROM transactions ORDER BY id')];
      await s.tapRow('t');
      await s.press('Editar', s.sheet());
      await act(async () => s.form().props.onSave());
      expect(alert.mock.calls).toEqual([['Error', expect.stringMatching(/está cerrada/)]]);
      expect([s.balances(), s.all('SELECT * FROM transactions ORDER BY id')]).toEqual(before);
    } finally { await s.close(); }
  });
});

test('the detail and the question before deleting say which account of the transfer is closed', async () => {
  const s = await open(f => { transfer(f); f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'target'"); });
  try {
    await s.tapRow('t');
    expect(s.said()).toContain('Banco → Destino (cerrada)');
    await s.press('Eliminar', s.sheet());
    expect(alert.mock.calls[0]![1]).toContain('Destino (cerrada)');
  } finally { await s.close(); }
});

test('moving the 4x1000 apart from its transfer says why it cannot be, from the quick change and from the form', async () => {
  const s = await open(transfer);
  try {
    const before = [s.balances(), s.all('SELECT * FROM transactions ORDER BY id')];
    const tax = s.view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === 't-4x1000')!.props.tx;
    await act(async () => s.view.root.findByType(InlineOpTypeModal).props.onSelectOpType(tax, 'Crédito'));
    await s.tapRow('t-4x1000');
    await s.press('Editar', s.sheet());
    await act(async () => s.form().props.setNewAccount('target'));
    await act(async () => s.form().props.onSave());
    const why = ['Error', expect.stringMatching(/4x1000 sale de la misma cuenta que su transferencia/)];
    expect(alert.mock.calls).toEqual([why, why]);
    expect([s.form().props.visible, s.balances(), s.all('SELECT * FROM transactions ORDER BY id')]).toEqual([true, ...before]);
  } finally { await s.close(); }
});

test('a tax that the person turned into an income does not pass its category to the expense that is written again', async () => {
  const s = await open(f => {
    transfer(f);
    f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('pay','Salario','income','income','#ffffff');
      UPDATE transactions SET type = 'income', direction = 'inflow', category_id = 'pay', subcategory_id = NULL WHERE id = 't-4x1000'`);
  });
  try {
    await s.tapRow('t');
    await s.press('Editar', s.sheet());
    await act(async () => s.form().props.onSave());
    expect(s.all("SELECT type, category_id AS category FROM transactions WHERE id = 't-4x1000'")).toEqual([{ type: 'expense', category: null }]);
  } finally { await s.close(); }
});

test('a row tapped while the transfer is read stays open', async () => {
  const s = await open(f => { transfer(f); insert(f, { id: 'x' }); });
  try {
    const reading = s.pauseNextExecuteSql('SELECT * FROM transactions WHERE id = ?', 'before');
    const row = (id: string) => s.view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === id)!.props;
    await act(async () => { row('t-in').onPress(row('t-in').tx); await reading.reached; });
    await s.tapRow('x');
    await act(async () => { reading.release(); await new Promise(resolve => setImmediate(() => resolve(undefined))); });
    expect(s.sheet().props.tx.id).toBe('x');
  } finally { await s.close(); }
});

test('while the category is being saved the other buttons of the detail do nothing', async () => {
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => undefined);
  const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
  try {
    await s.tapRow('x');
    await s.press('Ocio', s.sheet());
    const saving = s.pauseNextExecuteSql('UPDATE transactions SET category_id', 'before');
    await act(async () => {
      s.sheet().findAll(node => typeof node.type !== 'string' && Boolean(node.props.onPress) && node.findAllByType(Text)[0]?.props.children === 'Guardar categoría')[0]!.props.onPress();
      await saving.reached;
    });
    await s.press('Eliminar', s.sheet());
    await s.press('Editar', s.sheet());
    await s.press('Guardar categoría', s.sheet());
    expect([alert.mock.calls, s.form().props.visible, toast.mock.calls.length]).toEqual([[], false, 1]);
    await act(async () => { saving.release(); await new Promise(resolve => setImmediate(() => resolve(undefined))); });
    expect([s.sheet().props.visible, s.all('SELECT category_id AS category FROM transactions')]).toEqual([false, [{ category: 'fun' }]]);
  } finally { await s.close(); }
});

test('a movement of the night says in its detail the same day as in the list', async () => {
  const s = await open(f => insert(f, { id: 'night', date: '2026-10-07T01:30:00.000Z', civil_date: '2026-10-06', local_time: '20:30', time_zone: 'America/Bogota', date_precision: 'dateTime' }));
  try {
    await s.tapRow('night');
    expect(s.said()).toContain('06 DE OCTUBRE DE 2026');
    expect(s.said()).toContain('6 de octubre de 2026, 20:30 en Colombia');
    expect(s.said()).not.toContain('7 de octubre');
  } finally { await s.close(); }
});

describe('a write that fails keeps the detail open and says it', () => {
  test('the category', async () => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    try {
      await s.tapRow('x');
      s.failOn('UPDATE transactions SET category_id');
      await s.press('Ocio', s.sheet());
      await s.press('Guardar categoría', s.sheet());
      expect(alert.mock.calls).toEqual([['Error', expect.stringMatching(/No se pudo guardar la categoría/)]]);
      expect([s.sheet().props.visible, s.all('SELECT category_id AS category FROM transactions')]).toEqual([true, [{ category: 'food' }]]);
      s.failOn();
      await s.press('Guardar categoría', s.sheet());
      expect([s.sheet().props.visible, s.all('SELECT category_id AS category FROM transactions')]).toEqual([false, [{ category: 'fun' }]]);
    } finally { await s.close(); }
  });

  test('the deletion', async () => {
    const s = await open(f => insert(f, { id: 'x' }));
    try {
      const before = s.balances();
      await s.tapRow('x');
      s.native.exec("CREATE TRIGGER no_delete BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
      await s.confirmDelete();
      expect(alert.mock.calls).toEqual([['Error', 'No se pudo eliminar el movimiento.']]);
      expect([s.sheet().props.visible, s.balances(), s.all('SELECT id FROM transactions')]).toEqual([true, before, [{ id: 'x' }]]);
    } finally { await s.close(); }
  });
});

describe('the list says what happens', () => {
  const EMPTY = /No hay movimientos|Sin resultados|No se encontraron/;
  const HISTORY = 'FROM transactions';

  test('while it loads it does not say that there is nothing', async () => {
    const f = await setup(fixture => insert(fixture, { id: 'x' }));
    const history = f.pauseNextExecuteSql(HISTORY, 'before');
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<TransactionsScreen activeTheme="dark" database={f.database} onForceRefresh={() => undefined} />); });
    const said = () => view.root.findAllByType(Text).map(text => [text.props.children].flat(3).join('')).join(' ');
    try {
      expect(said()).toContain('Cargando movimientos');
      expect(said()).not.toMatch(EMPTY);
      await act(async () => { history.release(); await new Promise(resolve => setImmediate(() => resolve(undefined))); });
      expect(view.root.findAllByType(TransactionCard)).toHaveLength(1);
    } finally { history.release(); await act(async () => view.unmount()); f.native.close(); }
  });

  test('a failure offers to try again, and that reads them', async () => {
    const s = await open(f => insert(f, { id: 'x' }), HISTORY);
    try {
      expect(s.said()).toContain('No se pudieron cargar los movimientos.');
      expect(s.said()).not.toMatch(EMPTY);
      s.failOn();
      await s.press('Reintentar');
      expect(s.said()).not.toContain('No se pudieron cargar');
      expect(s.view.root.findAllByType(TransactionCard)).toHaveLength(1);
    } finally { await s.close(); }
  });

  test('when the next page fails it says it after the rows, where the person is, and can go on', async () => {
    const s = await open(f => { for (let i = 0; i < 60; i += 1) insert(f, { id: `x${i}` }); });
    const list = () => s.view.root.findByType(SectionList).props;
    const rows = () => list().sections.flatMap((section: { data: unknown[] }) => section.data).length;
    try {
      expect([rows(), list().ListFooterComponent]).toEqual([50, null]);
      s.failOn(HISTORY);
      await act(async () => list().onEndReached());
      expect([rows(), list().ListFooterComponent.props.message]).toEqual([50, 'No se pudieron cargar los movimientos.']);
      expect(s.said().split('No se pudieron cargar')).toHaveLength(2);
      expect(s.said()).not.toContain('Disponible en tus cuentas');
      // The list says again that its end was reached when the error changes its height: that alone does not read.
      expect(list().onEndReached).toBeUndefined();
      s.failOn();
      await act(async () => list().ListFooterComponent.props.onRetry());
      expect([rows(), list().ListFooterComponent]).toEqual([50, null]);
      await act(async () => list().onEndReached());
      expect([rows(), list().ListFooterComponent]).toEqual([60, null]);
    } finally { await s.close(); }
  });

  test.each(['installment_purchases', 'FROM accounts'])('when only %s fails, the rest of the movements can still be reached and it keeps saying it', async failing => {
    const s = await open(f => { for (let i = 0; i < 60; i += 1) insert(f, { id: `x${i}` }); }, failing);
    const list = () => s.view.root.findByType(SectionList).props;
    const rows = () => list().sections.flatMap((section: { data: unknown[] }) => section.data).length;
    // Above the rows: below them, each new page would push it away.
    const said = () => s.said().split('No se pudieron cargar los movimientos.').length - 1;
    try {
      expect([rows(), list().ListFooterComponent, said()]).toEqual([50, null, 1]);
      await act(async () => list().onEndReached());
      expect([rows(), list().ListFooterComponent, said()]).toEqual([60, null, 1]);
      expect(s.said()).not.toContain('Disponible en tus cuentas');
      s.failOn();
      await s.press('Reintentar');
      expect([rows(), said()]).toEqual([60, 0]);
      expect(s.said()).toContain('Disponible en tus cuentas');
    } finally { await s.close(); }
  });

  test('nothing saved is not the same as nothing found, which can be undone', async () => {
    const empty = await open();
    try {
      expect(empty.said()).toContain('No hay movimientos');
      expect(empty.said()).not.toContain('Quitar filtros');
    } finally { await empty.close(); }
    const s = await open(f => insert(f, { id: 'x' }));
    try {
      await act(async () => s.view.root.findByProps({ placeholder: 'Buscar por comercio, notas...' }).props.onChangeText('nada'));
      expect(s.said()).toContain('Sin resultados');
      await s.press('Quitar filtros');
      expect(s.view.root.findAllByType(TextInput)[0]!.props.value).toBe('');
      expect(s.view.root.findByType(SectionList).props.sections).toHaveLength(1);
    } finally { await s.close(); }
  });

  test.each([
    ['month', MonthPickerModal, 'onSelectMonth', '2020-01', 'selectedMonth'],
    ['account', AccountPickerModal, 'onSelectAccount', 'target', 'selectedAccount'],
    ['category', CategoryPickerModal, 'onSelectCategory', 'fun', 'selectedCategory'],
  ] as const)('a filter by %s that finds nothing says it and can be removed', async (_name, Picker, choose, value, selected) => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    try {
      const picker = () => s.view.root.findByType(Picker as React.ComponentType<Record<string, unknown>>).props;
      await act(async () => (picker()[choose] as (chosen: string) => void)(value));
      expect(s.said()).toContain('Sin resultados');
      expect(s.said()).not.toContain('No hay movimientos');
      await s.press('Quitar filtros');
      expect(picker()[selected]).toBe('all');
      expect(s.view.root.findAllByType(TransactionCard)).toHaveLength(1);
    } finally { await s.close(); }
  });

  test('without a database that opens, it says it as Inicio does', async () => {
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<TransactionsScreen activeTheme="dark" databaseFailed onForceRefresh={() => undefined} />); });
    const said = view.root.findAllByType(Text).map(text => [text.props.children].flat(3).join('')).join(' ');
    expect(said).toContain('No se pudo abrir la base de datos de este teléfono');
    expect(said).not.toMatch(EMPTY);
    await act(async () => view.unmount());
  });
});

describe('the header', () => {
  const BALANCE = 'Disponible en tus cuentas';
  const labelled = (root: ReactTestInstance, label: string | RegExp) => root.findAll(node => node.props.accessibilityRole === 'button'
    && typeof node.props.onPress === 'function' && (typeof label === 'string' ? node.props.accessibilityLabel === label : label.test(node.props.accessibilityLabel ?? '')))[0]!;
  const search = (s: Awaited<ReturnType<typeof open>>, text: string) => act(async () => s.view.root.findAllByType(TextInput)[0]!.props.onChangeText(text));

  test('says what the active accounts have, without cards nor closed accounts', async () => {
    const s = await open(f => f.native.exec(`UPDATE accounts SET balance_amount = 2500.5 WHERE id = 'target';
      UPDATE accounts SET balance_amount = 300 WHERE id = 'card';
      INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES ('old','Vieja','bankAccount','closed','COP',700,'2026-01-01','2026-01-01')`));
    try {
      expect(s.view.root.findAll(node => node.props.accessibilityLabel === `${BALANCE}, 1.002.500,50 pesos`)).not.toHaveLength(0);
    } finally { await s.close(); }
  });

  test('hides that money while the list shows only a part, and brings it back', async () => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    const picker = (type: React.ComponentType<never>) => s.view.root.findByType(type as React.ComponentType<Record<string, never>>).props as Record<string, (id: string) => void>;
    try {
      expect(s.said()).toContain(BALANCE);
      await search(s, 'tienda');
      expect([s.said().includes(BALANCE), s.view.root.findAllByType(TransactionCard).length]).toEqual([false, 1]);
      await act(async () => labelled(s.view.root, 'Borrar búsqueda').props.onPress());
      expect(s.said()).toContain(BALANCE);
      for (const [type, choose, value] of [[MonthPickerModal, 'onSelectMonth', '2026-10'], [AccountPickerModal, 'onSelectAccount', 'bank'],
        [CategoryPickerModal, 'onSelectCategory', 'food']] as const) {
        await act(async () => picker(type)[choose]!(value));
        expect([choose, s.said().includes(BALANCE)]).toEqual([choose, false]);
        await act(async () => picker(type)[choose]!('all'));
        expect([choose, s.said().includes(BALANCE)]).toEqual([choose, true]);
      }
      // The order hides nothing.
      await s.press('Recientes Primero');
      expect(s.said()).toContain(BALANCE);
      expect(labelled(s.view.root, 'Orden: Antiguos Primero').props.accessibilityState.selected).toBeUndefined();
    } finally { await s.close(); }
  });

  test('does not say zero while the accounts are being read, nor when they cannot be', async () => {
    const f = await setup();
    const accounts = f.pauseNextExecuteSql('FROM accounts', 'before');
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<TransactionsScreen activeTheme="dark" database={f.database} onForceRefresh={() => undefined} />); });
    const said = () => view.root.findAllByType(Text).map(text => [text.props.children].flat(3).join('')).join(' ');
    try {
      expect(said()).not.toContain(BALANCE);
      await act(async () => { accounts.release(); await new Promise(resolve => setImmediate(() => resolve(undefined))); });
      expect(said()).toContain(BALANCE);
    } finally { accounts.release(); await act(async () => view.unmount()); f.native.close(); }
    const failed = await open(undefined, 'FROM accounts');
    try { expect(failed.said()).not.toContain(BALANCE); } finally { await failed.close(); }
  });

  test('keeps the search field, with its keyboard, while the results come and go', async () => {
    const s = await open(f => insert(f, { id: 'x' }));
    try {
      const field = s.view.root.findAllByType(TextInput)[0]!.instance;
      await search(s, 'nada');
      expect(s.said()).toContain('Sin resultados');
      expect(s.view.root.findAllByType(TextInput)[0]!.instance).toBe(field);
      expect(s.view.root.findAllByType(TextInput)[0]!.props.value).toBe('nada');
    } finally { await s.close(); }
  });

  test.each([
    ['Mes', MonthPickerModal, 'Todos los meses', 'Septiembre 2026', 'sep'],
    ['Cuenta', AccountPickerModal, 'Todas las cuentas', 'Destino', 'sep'],
    ['Categoría', CategoryPickerModal, 'Todas las categorías', 'Ocio', 'sep'],
  ] as const)('the filter «%s» opens its sheet, marks the chosen one, closes and says it', async (name, Picker, all, value, found) => {
    const s = await open(f => {
      insert(f, { id: 'x', category_id: 'food' });
      insert(f, { id: 'sep', date: '2026-09-05', account_id: 'target', category_id: 'fun' });
    });
    try {
      const sheet = () => s.view.root.findByType(Picker as React.ComponentType<{ visible: boolean }>);
      const selected = (label: string) => labelled(sheet(), new RegExp(`^${label}(,|$)`)).props.accessibilityState.selected;
      const chip = () => labelled(s.view.root, new RegExp(`^${name}: `)).props;
      expect([sheet().props.visible, chip().accessibilityLabel, chip().accessibilityState.selected]).toEqual([false, `${name}: sin filtro`, false]);
      await act(async () => chip().onPress());
      expect([sheet().props.visible, selected(all), selected(value)]).toEqual([true, true, false]);
      await act(async () => labelled(sheet(), new RegExp(`^${value}(,|$)`)).props.onPress());
      expect([sheet().props.visible, chip().accessibilityLabel, chip().accessibilityState.selected]).toEqual([false, `${name}: ${value}`, true]);
      expect(s.view.root.findAllByType(TransactionCard).map(node => node.props.tx.id)).toEqual([found]);
      await act(async () => chip().onPress());
      expect([selected(all), selected(value)]).toEqual([false, true]);
    } finally { await s.close(); }
  });

  test('a closed account can still be a filter, and says that it is closed', async () => {
    const s = await open(f => f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'target'"));
    try {
      await act(async () => labelled(s.view.root, /^Cuenta: /).props.onPress());
      expect(labelled(s.view.root.findByType(AccountPickerModal), 'Destino, Cerrada')).toBeDefined();
    } finally { await s.close(); }
  });

  test('scrolls with the list, below the clock, with the status bar of the theme', async () => {
    const s = await open();
    try {
      expect(StyleSheet.flatten(s.view.root.findAllByType(View)[0]!.props.style).paddingTop).toBe(24);
      expect(s.view.root.findByType(SectionList).findAllByType(TextInput)).toHaveLength(1);
      expect(s.view.root.findByType(StatusBar).props.barStyle).toBe('light-content');
      await act(async () => s.view.update(<TransactionsScreen activeTheme="light" database={s.database} onForceRefresh={() => undefined} />));
      expect(s.view.root.findByType(StatusBar).props.barStyle).toBe('dark-content');
    } finally { await s.close(); }
  });

  test('the bell, once opened, says how many cards are pending', async () => {
    const s = await open();
    try {
      expect(labelled(s.view.root, 'Notificaciones')).toBeDefined();
      await createSqliteCreditCardAlertRepository(s.database).saveMissingCreditCardAlert({ creditCardHint: 'Otra' });
      await act(async () => labelled(s.view.root, 'Notificaciones').props.onPress());
      expect(labelled(s.view.root, 'Notificaciones, 1 sin resolver')).toBeDefined();
    } finally { await s.close(); }
  });
});

describe('the row', () => {
  const row = (s: Awaited<ReturnType<typeof open>>, id: string) => s.view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === id)!;
  // The space after «$» is a non-breaking one.
  const texts = (node: ReactTestInstance) => node.findAllByType(Text).map(text => [text.props.children].flat(3).join('').replace(/\u00a0/g, ' '));
  const labels = (node: ReactTestInstance) => node.findAll(button => typeof button.type === 'string' && button.props.accessibilityRole === 'button')
    .map(button => button.props.accessibilityLabel);

  test('says what, how much, category, account and hour, to the eye and to TalkBack', async () => {
    const s = await open(f => {
      insert(f, { id: 'x', amount: 15000.5, category_id: 'food', civil_date: '2026-10-05', local_time: '14:30', time_zone: 'America/Bogota', date_precision: 'dateTime' });
      insert(f, { id: 'pay', type: 'income', direction: 'inflow', merchant_name: 'Sueldo', amount: 2000 });
    });
    try {
      expect(texts(row(s, 'x')).slice(0, 3)).toEqual(['Tienda', '-$ 15.000,50', 'Mercado · Banco · 14:30 en Colombia']);
      expect(labels(row(s, 'x'))).toEqual(['Tienda, menos 15.000,50 pesos, Mercado, Banco, 14:30 en Colombia']);
      expect(row(s, 'x').findAllByType(Text).slice(0, 3).map(text => text.props.numberOfLines)).toEqual([undefined, undefined, undefined]);
      expect(texts(row(s, 'pay')).slice(0, 3)).toEqual(['Sueldo', '+$ 2.000', 'Otros · Banco']);
      expect(labels(row(s, 'pay'))[0]).toBe('Sueldo, más 2.000 pesos, Otros, Banco');
    } finally { await s.close(); }
  });

  test('says that a transfer or a card payment is one', async () => {
    const s = await open(f => { transfer(f); insert(f, { id: 'p', type: 'creditCardPayment', target_account_id: 'card', merchant_name: 'Pago' }); });
    try {
      expect(texts(row(s, 't'))).toContain('Transferencia · Banco');
      expect(texts(row(s, 't-in'))).toEqual(expect.arrayContaining(['+$ 15.000', 'Transferencia · Destino']));
      expect(texts(row(s, 'p'))).toEqual(['Pago', '-$ 15.000', 'Pago de tarjeta · Banco']);
    } finally { await s.close(); }
  });

  test('has a single button, that opens the detail', async () => {
    const s = await open(f => insert(f, { id: 'x', account_id: 'card', payment_method: 'credit' }));
    try {
      expect(labels(row(s, 'x'))).toEqual(['Tienda, menos 15.000 pesos, Otros, Visa']);
      await s.tapRow('x');
      expect([s.sheet().props.visible, s.sheet().props.tx.id]).toEqual([true, 'x']);
    } finally { await s.close(); }
  });
});

describe('the detail', () => {
  type Open = Awaited<ReturnType<typeof open>>;
  const buttons = (node: ReactTestInstance) => node.findAll(button => typeof button.type === 'string' && button.props.accessibilityRole === 'button')
    .map(button => button.props.accessibilityLabel as string);
  const controls = (s: Open) => buttons(s.sheet()).filter(label => /^(Tipo de pago|Cuotas)/.test(label));
  const purchase = (f: Fixture) => insert(f, { id: 'x', account_id: 'card', payment_method: 'credit' });

  test('offers the payment type and the installments only where they can be changed', async () => {
    const s = await open(f => {
      transfer(f); purchase(f); insert(f, { id: 'debit' });
      insert(f, { id: 'pay', type: 'income', direction: 'inflow' });
      insert(f, { id: 'back', type: 'refund', direction: 'inflow' });
      insert(f, { id: 'p', type: 'creditCardPayment', target_account_id: 'card' });
      f.native.exec("INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES ('old','Vieja','creditCard','closed','COP',0,'2026-01-01','2026-01-01')");
      insert(f, { id: 'closed', account_id: 'old', payment_method: 'credit' });
    });
    try {
      const shown: Record<string, string[]> = {};
      for (const id of ['t', 't-in', 't-4x1000', 'debit', 'x', 'pay', 'back', 'p', 'closed']) { await s.tapRow(id); shown[id] = controls(s); }
      expect(shown).toEqual({ t: [], 't-in': [], 't-4x1000': [], debit: ['Tipo de pago: Débito'], x: ['Tipo de pago: Crédito', 'Cuotas: 1'], pay: [], back: [], p: [],
        closed: ['Tipo de pago: Crédito'] });
    } finally { await s.close(); }
  });

  test.each([['income', 'inflow', 'income'], ['expense', 'outflow', 'expense']])('shows the amount of an %s with its sign', async (type, direction, kind) => {
    const s = await open(f => insert(f, { id: 'x', type, direction }));
    try {
      await s.tapRow('x');
      expect(s.sheet().findByType(MoneyText).props.kind).toBe(kind);
    } finally { await s.close(); }
  });

  test('says what it is, and its whole title', async () => {
    const title = 'Supermercado del barrio con un nombre muy largo que no cabe en dos líneas del detalle';
    const s = await open(f => { transfer(f); insert(f, { id: 'x', merchant_name: title }); insert(f, { id: 'p', type: 'creditCardPayment', target_account_id: 'card' }); });
    try {
      for (const [id, name] of [['x', 'Gasto'], ['t-in', 'Transferencia'], ['p', 'Pago de tarjeta']] as const) {
        await s.tapRow(id);
        expect(s.sheet().findAllByType(Text)[0]!.props.children).toBe(name);
      }
      await s.tapRow('x');
      expect(s.sheet().findAllByType(Text).find(text => text.props.children === title)!.props.numberOfLines).toBeUndefined();
    } finally { await s.close(); }
  });

  test('the main action of a transfer is to edit it, and it has no category to save', async () => {
    const s = await open(transfer);
    try {
      await s.tapRow('t');
      expect(buttons(s.sheet())).toEqual(['Cerrar', 'Eliminar', 'Editar']);
      const edit = s.sheet().findAllByType(Button).find(button => button.props.label === 'Editar')!;
      expect(edit.props.variant ?? 'primary').toBe('primary');
      let node: ReactTestInstance | null = edit;
      while (node && node.type !== ScrollView) node = node.parent;
      expect(node).toBeNull();
    } finally { await s.close(); }
  });

  test('stays open after changing the payment type, with the saved movement, says that its card is missing, and it can then be deleted', async () => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    try {
      const before = s.balances();
      await s.tapRow('x');
      await s.press('Tipo de pago: Débito', s.sheet());
      await s.press('Crédito', s.view.root.findByType(InlineOpTypeModal));
      expect(s.view.root.findByType(InlineOpTypeModal).props.tx).toBeNull();
      expect([s.sheet().props.visible, controls(s)]).toEqual([true, ['Tipo de pago: Crédito', 'Cuotas: 1']]);
      expect(s.balances()).toMatchObject({ ...before, bank: before.bank! + 15000 });
      expect(alert.mock.calls).toEqual([['Tarjeta pendiente', expect.any(String)]]);
      alert.mockClear();
      await s.press('Tipo de pago: Crédito', s.sheet());
      await s.press('Débito', s.view.root.findByType(InlineOpTypeModal));
      await s.press('Banco', s.view.root.findByType(DebitAccountModal));
      expect([controls(s), s.balances()]).toMatchObject([['Tipo de pago: Débito'], before]);
      expect(await s.confirmDelete()).toMatch(/no se podrá deshacer/);
      expect([alert.mock.calls, s.all('SELECT id FROM transactions'), s.sheet().props.visible]).toEqual([[], [], false]);
      expect(s.balances()).toMatchObject({ ...before, bank: before.bank! + 15000 });
    } finally { await s.close(); }
  });

  /** Stops at the first read of the movement that already finds it changed; the write itself reads it before. */
  const untilReadAgain = async (s: Awaited<ReturnType<typeof open>>, change: () => void) => {
    let reading = s.pauseNextExecuteSql('SELECT * FROM transactions WHERE id = ?', 'before');
    change();
    await reading.reached;
    while (s.all("SELECT id FROM transactions WHERE payment_method = 'debit'").length === 0) {
      const next = s.pauseNextExecuteSql('SELECT * FROM transactions WHERE id = ?', 'before');
      reading.release();
      reading = next;
      await reading.reached;
    }
    return reading;
  };

  test('after changing the payment type it can be edited, and nothing of it answers until it has the saved movement', async () => {
    const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => undefined);
    const s = await open(f => insert(f, { id: 'x', account_id: 'card', payment_method: 'credit', category_id: 'food' }));
    try {
      const before = s.balances();
      await s.tapRow('x');
      const picker = s.view.root.findByType(DebitAccountModal).props;
      let reading!: ReturnType<typeof s.pauseNextExecuteSql>;
      await act(async () => {
        reading = await untilReadAgain(s, () => picker.onSelectAccount(s.sheet().props.tx, 'bank'));
      });
      await s.press('Editar', s.sheet());
      await s.press(controls(s)[0]!, s.sheet());
      expect([s.form().props.visible, s.view.root.findByType(InlineOpTypeModal).props.tx, toast.mock.calls.length]).toEqual([false, null, 2]);
      await act(async () => { reading.release(); await new Promise(resolve => setImmediate(() => resolve(undefined))); });
      await s.press('Editar', s.sheet());
      await act(async () => s.form().props.setNewAmount('20000'));
      await act(async () => s.form().props.onSave());
      expect(alert).not.toHaveBeenCalled();
      expect(s.all('SELECT amount, payment_method AS method FROM transactions')).toEqual([{ amount: 20000, method: 'debit' }]);
      expect(s.balances()).toEqual({ ...before, bank: before.bank! - 20000 });
    } finally { await s.close(); }
  });

  const toDebit = async (s: Open) => {
    await s.tapRow('x');
    await s.press('Tipo de pago: Crédito', s.sheet());
    await s.press('Débito', s.view.root.findByType(InlineOpTypeModal));
    return s.view.root.findByType(DebitAccountModal);
  };
  const saved = (s: Open) => s.all('SELECT account_id AS account, payment_method AS method FROM transactions');

  test('a purchase that goes to debit is paid by the chosen account, not by the first one', async () => {
    const s = await open(purchase);
    try {
      const before = s.balances();
      const picker = await toDebit(s);
      expect([picker.props.tx.id, saved(s), s.balances()]).toEqual(['x', [{ account: 'card', method: 'credit' }], before]);
      expect(buttons(picker)).toEqual(['Cerrar', 'Banco', 'Destino']);
      await s.press('Destino', picker);
      expect([picker.props.tx, saved(s), controls(s), alert.mock.calls]).toEqual([null, [{ account: 'target', method: 'debit' }], ['Tipo de pago: Débito'], []]);
      expect(s.balances()).toEqual({ ...before, target: before.target! - 15000 });
    } finally { await s.close(); }
  });

  test('asks also when the screen could not read its accounts', async () => {
    const s = await open(purchase, 'FROM accounts');
    try {
      s.failOn();
      const before = s.balances();
      const picker = await toDebit(s);
      expect([buttons(picker), saved(s), s.balances()]).toEqual([['Cerrar', 'Banco', 'Destino'], [{ account: 'card', method: 'credit' }], before]);
    } finally { await s.close(); }
  });

  test('without reading the accounts it says it and changes nothing', async () => {
    const s = await open(purchase);
    try {
      const before = [s.balances(), s.all('SELECT * FROM transactions')];
      s.failOn('FROM accounts');
      const picker = await toDebit(s);
      s.failOn();
      expect([picker.props.tx, alert.mock.calls]).toEqual([null, [['Error', 'No se pudieron leer tus cuentas. Inténtalo de nuevo.']]]);
      expect([s.balances(), s.all('SELECT * FROM transactions')]).toEqual(before);
    } finally { await s.close(); }
  });

  test('after an uncertain write it asks to close the app, not to try again', async () => {
    const s = await open(purchase);
    try {
      await s.guard.write(async () => { throw new SQLiteCommandFailure({ status: 'unknown', error: new Error('lost receipt') }); }).catch(() => undefined);
      const picker = await toDebit(s);
      expect([picker.props.tx, alert.mock.calls]).toEqual([null, [['Error', expect.stringMatching(/cierra SmartFin/)]]]);
      expect(saved(s)).toEqual([{ account: 'card', method: 'credit' }]);
    } finally { await s.close(); }
  });

  test('nothing of the detail answers while the accounts are read', async () => {
    const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => undefined);
    const s = await open(purchase);
    try {
      await s.tapRow('x');
      const { onSelectOpType } = s.view.root.findByType(InlineOpTypeModal).props;
      const reading = s.pauseNextExecuteSql('FROM accounts', 'before');
      let done!: Promise<unknown>;
      await act(async () => { done = onSelectOpType(s.sheet().props.tx, 'Débito'); await reading.reached; });
      await s.press('Tipo de pago: Crédito', s.sheet());
      expect([s.view.root.findByType(InlineOpTypeModal).props.tx, toast.mock.calls.length]).toEqual([null, 1]);
      await act(async () => { reading.release(); await done; });
      expect(s.view.root.findByType(DebitAccountModal).props.tx.id).toBe('x');
    } finally { await s.close(); }
  });

  test('closing the question about the account changes nothing', async () => {
    const s = await open(purchase);
    try {
      const before = [s.balances(), s.all('SELECT * FROM transactions')];
      const picker = await toDebit(s);
      await act(async () => picker.props.onClose());
      expect([picker.props.tx, s.sheet().props.visible, controls(s)[0]]).toEqual([null, true, 'Tipo de pago: Crédito']);
      expect([s.balances(), s.all('SELECT * FROM transactions')]).toEqual(before);
    } finally { await s.close(); }
  });

  test('does not ask with a single debit account', async () => {
    const s = await open(f => { purchase(f); f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'bank'"); });
    try {
      const picker = await toDebit(s);
      expect([picker.props.tx, saved(s)]).toEqual([null, [{ account: 'target', method: 'debit' }]]);
    } finally { await s.close(); }
  });

  test('does not ask for one that is already on a debit account: it stays there', async () => {
    const s = await open(f => insert(f, { id: 'x', account_id: 'target', payment_method: 'credit' }));
    try {
      const picker = await toDebit(s);
      expect([picker.props.tx, saved(s)]).toEqual([null, [{ account: 'target', method: 'debit' }]]);
    } finally { await s.close(); }
  });

  test.each([
    ['no debit account', "UPDATE accounts SET status = 'closed' WHERE id IN ('bank', 'target')", undefined, 'Crea una cuenta débito para mover esta transacción.'],
    ['the chosen account closed meanwhile', undefined, "UPDATE accounts SET status = 'closed' WHERE id = 'target'", 'La cuenta elegida ya no está disponible. Elige otra.'],
  ])('with %s it says it and changes nothing', async (_name, before, meanwhile, message) => {
    const s = await open(f => { purchase(f); if (before) f.native.exec(before); });
    try {
      const rows = [s.balances(), s.all('SELECT * FROM transactions')];
      const picker = await toDebit(s);
      if (meanwhile) { s.native.exec(meanwhile); await s.press('Destino', picker); }
      expect(alert.mock.calls).toEqual([['Error', message]]);
      expect([s.balances(), s.all('SELECT * FROM transactions')]).toEqual(rows);
    } finally { await s.close(); }
  });

  test('closes without an error if the changed movement cannot be read again', async () => {
    const s = await open(f => insert(f, { id: 'x', account_id: 'card', payment_method: 'credit' }));
    try {
      await s.tapRow('x');
      const picker = s.view.root.findByType(DebitAccountModal).props;
      await act(async () => {
        const reading = await untilReadAgain(s, () => picker.onSelectAccount(s.sheet().props.tx, 'bank'));
        s.failOn('SELECT * FROM transactions WHERE id = ?');
        reading.release();
      });
      s.failOn();
      expect([s.sheet().props.visible, alert.mock.calls, s.all('SELECT payment_method AS method FROM transactions')]).toEqual([false, [], [{ method: 'debit' }]]);
    } finally { await s.close(); }
  });

  test('stays open after saving the installments, with the new number, and keeps a category not saved yet', async () => {
    const s = await open(purchase);
    try {
      await s.tapRow('x');
      await s.press('Ocio', s.sheet());
      await s.press('Cuotas: 1', s.sheet());
      const picker = () => s.view.root.findByType(InstallmentPickerModal);
      await s.press('6', picker());
      await s.press('Guardar cuotas', picker());
      expect([picker().props.tx, s.sheet().props.visible, controls(s)]).toEqual([null, true, ['Tipo de pago: Crédito', 'Cuotas: 6']]);
      await s.press('Guardar categoría', s.sheet());
      expect(alert).not.toHaveBeenCalled();
      expect(s.all('SELECT category_id AS category FROM transactions')).toEqual([{ category: 'fun' }]);
      expect(s.all('SELECT installment_count AS count FROM installment_purchases')).toEqual([{ count: 6 }]);
    } finally { await s.close(); }
  });

  test('after saving the installments it can be deleted', async () => {
    const s = await open(purchase);
    try {
      await s.tapRow('x');
      await s.press('Cuotas: 1', s.sheet());
      const picker = s.view.root.findByType(InstallmentPickerModal);
      await s.press('6', picker);
      await s.press('Guardar cuotas', picker);
      await s.confirmDelete();
      expect([alert.mock.calls, s.all('SELECT id FROM transactions'), s.all('SELECT id FROM installment_purchases')]).toEqual([[], [], []]);
    } finally { await s.close(); }
  });

  test('with a failed change it keeps the movement as it was and says it', async () => {
    const s = await open(f => insert(f, { id: 'x' }));
    try {
      const before = [s.balances(), s.all('SELECT * FROM transactions')];
      await s.tapRow('x');
      await s.press('Tipo de pago: Débito', s.sheet());
      s.native.exec("CREATE TRIGGER no_update BEFORE UPDATE ON transactions BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
      await s.press('Crédito', s.view.root.findByType(InlineOpTypeModal));
      expect(alert.mock.calls).toEqual([['Error', 'No se pudo actualizar el movimiento.']]);
      expect([s.sheet().props.visible, controls(s)]).toEqual([true, ['Tipo de pago: Débito']]);
      expect([s.balances(), s.all('SELECT * FROM transactions')]).toEqual(before);
    } finally { await s.close(); }
  });

  test('asks before losing the name of a new category', async () => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    try {
      await s.tapRow('x');
      await s.press('Más', s.sheet());
      await act(async () => s.sheet().findAllByType(TextInput)[0]!.props.onChangeText('Mascotas'));
      // The previous category is not saved by mistake while the new one is half written.
      expect(s.sheet().findAllByType(Button).find(button => button.props.label === 'Guardar categoría')!.props.disabled).toBe(true);
      await s.press('', s.sheet()); // «Cerrar» is an icon.
      expect([alert.mock.calls.map(call => call[0]), s.sheet().props.visible]).toEqual([['¿Descartar los cambios?'], true]);
      await act(async () => s.sheet().findAll(node => node.props.accessibilityLabel === 'Color Lila' && node.props.onPress)[0]!.props.onPress());
      await s.press('Crear categoría', s.sheet());
      await s.press('Guardar categoría', s.sheet());
      expect(s.all("SELECT c.name, c.color FROM transactions t JOIN categories c ON c.id = t.category_id")).toEqual([{ name: 'Mascotas', color: '#cdbdff' }]);
    } finally { await s.close(); }
  });

  test.each(['Menos', 'Ocio'])('«%s» leaves the new category, and the chosen one can be saved', async way => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    try {
      await s.tapRow('x');
      await s.press('Más', s.sheet());
      await act(async () => s.sheet().findAllByType(TextInput)[0]!.props.onChangeText('Mascotas'));
      await s.press(way, s.sheet());
      expect(s.sheet().findAllByType(TextInput)).toHaveLength(0);
      expect(s.sheet().findAllByType(Button).find(button => button.props.label === 'Guardar categoría')!.props.disabled).toBe(false);
    } finally { await s.close(); }
  });

  test('with 36 interest-free installments «Guardar cuotas» stays outside the scroll', async () => {
    const s = await open(purchase);
    try {
      await s.tapRow('x');
      await s.press('Cuotas: 1', s.sheet());
      const picker = s.view.root.findByType(InstallmentPickerModal);
      await s.press('36', picker);
      await act(async () => picker.findByType(MovementSwitch).props.onChange(true));
      expect(picker.findByType(ScrollView).findAllByType(Text).map(text => text.props.children)).toContain('36');
      let node: ReactTestInstance | null = picker.findAllByType(Button).find(button => button.props.label === 'Guardar cuotas')!;
      while (node && node.type !== ScrollView) node = node.parent;
      expect(node).toBeNull();
    } finally { await s.close(); }
  });
});
