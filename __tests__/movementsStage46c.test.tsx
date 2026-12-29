// Stage 4.6C (docs/fase-4/PLAN.md): transfers, dates, failures and states of Movements (PR 1), its header and filters (PR 2), and its row (PR 3). Real screen on real SQLite in
// Node, synthetic data. The buttons are pressed in the sheet itself, as the person does; TalkBack and layout need a device.
import React from 'react';
import { Alert, SectionList, StatusBar, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { AccountPickerModal, CategoryPickerModal, InlineOpTypeModal, InstallmentPickerModal, MonthPickerModal } from '../src/modules/transactions/ui/components/FilterModals';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { createSqliteCreditCardAlertRepository } from '../src/modules/creditCards/repositories';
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
    await press('Eliminar Transaccion', sheet());
    const [, message, buttons] = alert.mock.calls.pop()!;
    await act(async () => buttons.at(-1).onPress());
    return message as string;
  };
  const all = (sql: string) => f.native.prepare(sql).all();
  const balances = () => Object.fromEntries((all("SELECT id, balance_amount AS amount FROM accounts WHERE type = 'bankAccount'") as { id: string; amount: number }[])
    .map(({ id, amount }) => [id, amount]));
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, view, said: () => textOf(view.root), sheet, press, tapRow, confirmDelete, all, balances, close,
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
      expect(sheetText).not.toMatch(/subcategoria|Confirmar|regla/);
      await s.press('Editar Detalles', s.sheet());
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
      await s.press('Editar Detalles', s.sheet());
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
      await s.press('Editar Detalles', s.sheet());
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
    await s.press('Eliminar Transaccion', s.sheet());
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
    await s.press('Editar Detalles', s.sheet());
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
    await s.press('Editar Detalles', s.sheet());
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
    await s.press('EN Ocio', s.sheet());
    const saving = s.pauseNextExecuteSql('UPDATE transactions SET category_id', 'before');
    await act(async () => {
      s.sheet().findAll(node => typeof node.type !== 'string' && Boolean(node.props.onPress) && node.findAllByType(Text)[0]?.props.children === 'Confirmar Ocio')[0]!.props.onPress();
      await saving.reached;
    });
    await s.press('Eliminar Transaccion', s.sheet());
    await s.press('Editar Detalles', s.sheet());
    await s.press('Confirmar Ocio', s.sheet());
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
    expect(s.said()).toContain('6 de Octubre de 2026');
    expect(s.said()).not.toContain('7 de Octubre');
  } finally { await s.close(); }
});

describe('a write that fails keeps the detail open and says it', () => {
  test('the category', async () => {
    const s = await open(f => insert(f, { id: 'x', category_id: 'food' }));
    try {
      await s.tapRow('x');
      s.failOn('UPDATE transactions SET category_id');
      await s.press('EN Ocio', s.sheet());
      await s.press('Confirmar Ocio', s.sheet());
      expect(alert.mock.calls).toEqual([['Error', expect.stringMatching(/No se pudo guardar la categoría/)]]);
      expect([s.sheet().props.visible, s.all('SELECT category_id AS category FROM transactions')]).toEqual([true, [{ category: 'food' }]]);
      s.failOn();
      await s.press('Confirmar Ocio', s.sheet());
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
      expect(labels(row(s, 'x'))).toEqual(['Tienda, menos 15.000,50 pesos, Mercado, Banco, 14:30 en Colombia', 'Tipo de pago: Débito. Tienda']);
      expect(row(s, 'x').findAllByType(Text).slice(0, 3).map(text => text.props.numberOfLines)).toEqual([undefined, undefined, undefined]);
      expect(texts(row(s, 'pay')).slice(0, 3)).toEqual(['Sueldo', '+$ 2.000', 'Otros · Banco']);
      expect(labels(row(s, 'pay'))[0]).toBe('Sueldo, más 2.000 pesos, Otros, Banco');
    } finally { await s.close(); }
  });

  test('says that a transfer or a card payment is one, and a card payment has no payment method to change', async () => {
    const s = await open(f => { transfer(f); insert(f, { id: 'p', type: 'creditCardPayment', target_account_id: 'card', merchant_name: 'Pago' }); });
    try {
      expect(texts(row(s, 't'))).toContain('Transferencia · Banco');
      expect(texts(row(s, 't-in'))).toEqual(expect.arrayContaining(['+$ 15.000', 'Transferencia · Destino']));
      expect(texts(row(s, 'p'))).toEqual(['Pago', '-$ 15.000', 'Pago de tarjeta · Banco']);
      expect(labels(row(s, 'p'))).toHaveLength(1);
    } finally { await s.close(); }
  });

  test('each part of the row opens its own thing', async () => {
    const s = await open(f => insert(f, { id: 'x', account_id: 'card', payment_method: 'credit' }));
    const tap = (label: RegExp) => act(async () => row(s, 'x').findAll(node => typeof node.props.onPress === 'function'
      && label.test(node.props.accessibilityLabel ?? ''))[0]!.props.onPress());
    try {
      expect(labels(row(s, 'x'))).toEqual(['Tienda, menos 15.000 pesos, Otros, Visa', 'Tipo de pago: Crédito. Tienda', 'Cuotas: 1. Tienda']);
      await tap(/^Tipo de pago: Crédito. Tienda$/);
      expect(s.view.root.findByType(InlineOpTypeModal).props.tx.id).toBe('x');
      await act(async () => s.view.root.findByType(InlineOpTypeModal).props.onClose());
      await tap(/^Cuotas: 1. Tienda$/);
      expect(s.view.root.findByType(InstallmentPickerModal).props.tx.id).toBe('x');
      await act(async () => s.view.root.findByType(InstallmentPickerModal).props.onClose());
      await tap(/^Tienda, menos/);
      expect([s.sheet().props.visible, s.sheet().props.tx.id]).toEqual([true, 'x']);
    } finally { await s.close(); }
  });
});
