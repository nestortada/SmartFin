// Stage 4.6E, PR 5a (docs/fase-4/PLAN.md), decisions 1 and 2: the unpaid charges of a subscription follow its account, and the
// expense just saved for a charge is proposed, never linked by itself.
// Real use cases and real AppNavigator on real SQLite in Node with synthetic data; never Android.
import React from 'react';
import { AccessibilityInfo, AppState, Modal, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { financialState, requireIntegralRollback, type FinancialState } from './helpers/financialState';
import { AppNavigator } from '../src/navigation/AppNavigator';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { accountMoveText } from '../src/modules/subscriptions/useCases/subscriptionPresentation';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';

let mockDatabase: unknown;
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => Object.assign(() => null, { show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/database', () => ({
  ...jest.requireActual('../src/database'),
  openSmartFinDatabase: async () => mockDatabase,
  closeSmartFinDatabase: async () => undefined,
}));
jest.mock('../src/modules/settings/services/financialDeletionLifecycle', () => ({
  ...jest.requireActual('../src/modules/settings/services/financialDeletionLifecycle'),
  recoverFinancialDeletion: async () => ({ status: 'none' }),
}));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({ getSubscriptionApi: jest.fn() }));
jest.mock('../src/modules/dashboard/ui/DashboardScreen', () => ({ DashboardScreen: 'Dashboard' }));
jest.mock('../src/modules/transactions/ui/AiAssistantScreen', () => ({ AiAssistantScreen: 'Assistant' }));

jest.setTimeout(60000); // the first cold render of the app can take over 5 s
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'clearTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE); // 2026-10-11 in Colombia
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const LATER = '2026-10-11T13:00:00.000Z';
const REMINDERS = { enabled: true, offsets: [1], hour: 9, minute: 0 };

/** The gym, on an account that is closed now: July paid, August skipped, September overdue at its own price, one due today. */
async function gym() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','other','#ffffff')");
  const api = createSubscriptionApi({
    repository: createSqliteSubscriptionRepository(f.database),
    reminderService: {
      getStatus: async () => ({ available: true, permission: 'granted' }),
      requestPermission: async () => ({ available: true, permission: 'granted' }),
      schedule: async () => undefined, cancel: async () => undefined, cancelAll: async () => undefined, ensureMaintenance: async () => undefined,
    },
  });
  jest.mocked(getSubscriptionApi).mockResolvedValue(api);
  const base = { accountId: 'bank', categoryId: 'fun', anchorDate: '2026-07-11', recurrence: { periodicity: 'monthly' as const }, reminders: REMINDERS };
  const { id } = (await api.createSubscription({ ...base, name: 'Gimnasio', amount: 89900.5 })).value;
  await api.createSubscription({ ...base, name: 'Otra', amount: 5000 });
  const charge = (date: string) => `subscription-occurrence:${id}:${date}`;
  const paid = await f.save({ amount: 89900.5, merchantName: 'Gimnasio' });
  await api.confirmSubscriptionPayment({ occurrenceId: charge('2026-07-11'), transactionId: paid.transaction.id });
  await api.skipSubscriptionOccurrence(charge('2026-08-11'), 'de viaje');
  await api.updateSubscriptionOccurrenceAmount(charge('2026-09-11'), 91000.25);
  f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'bank'");
  jest.setSystemTime(new Date(LATER));
  await api.syncSubscriptions(); // what opening the app writes is not the doing of the change
  return { api, charge, f, id };
}

/** `before` with only what changing the account may write. Anything else in any table makes the comparison fail. */
function moved(before: FinancialState, id: string, accountId: string | null): FinancialState['tables'] {
  const audit = { account_id: accountId, updated_at: LATER };
  const unpaid = before.tables.subscription_occurrences!
    .filter(row => row.subscription_id === id && ['pending', 'overdue'].includes(String(row.status))).map(row => row.id);
  const change = (table: string, matches: (row: Record<string, unknown>) => boolean, values: object) =>
    before.tables[table]!.map(row => (matches(row) ? { ...row, ...values } : row));
  const gymRow = before.tables.recurring_subscriptions!.find(row => row.id === id)!;
  return {
    ...before.tables,
    recurring_subscriptions: change('recurring_subscriptions', row => row.id === id, { ...audit, schedule_revision: Number(gymRow.schedule_revision) + 1 }),
    subscription_occurrences: change('subscription_occurrences', row => unpaid.includes(row.id as string), audit),
    cash_flow_events: change('cash_flow_events', row => unpaid.includes(row.source_entity_id as string), audit),
    smart_alerts: change('smart_alerts', row => row.id === `subscription-account-${id}`, { status: 'resolved', resolved_at: LATER, updated_at: LATER }),
  };
}
const byId = (tables: FinancialState['tables']) => Object.fromEntries(Object.entries(tables)
  .filter(([name]) => name !== 'financial_data_revision') // counts every write, for the backup
  .map(([name, rows]) => [name, [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)))]));

test.each([['another account', 'target'], ['no account', undefined]])('changing to %s moves only the unpaid charges, in every table', async (_name, accountId) => {
  const { api, charge, f, id } = await gym();
  try {
    const before = await financialState(f);
    expect(await api.getSubscriptionAccountMove(id, accountId)).toEqual({ overdue: 1, today: 1 });
    expect(await financialState(f)).toEqual(before); // asking writes nothing
    await api.updateSubscription(id, { accountId });
    const after = await financialState(f);
    expect(byId(after.tables)).toEqual(byId(moved(before, id, accountId ?? null)));
    expect(after.metrics).toEqual(before.metrics);
    const row = (date: string) => after.tables.subscription_occurrences!.find(value => value.id === charge(date))!;
    expect(['2026-07-11', '2026-08-11', '2026-09-11', '2026-10-11', '2026-11-11'].map(date => [row(date).status, row(date).account_id, row(date).expected_amount])).toEqual([
      ['paid', 'bank', 89900.5], ['skipped', 'bank', 89900.5], ['overdue', accountId ?? null, 91000.25],
      ['pending', accountId ?? null, 89900.5], ['pending', accountId ?? null, 89900.5],
    ]);
    // The same change again finds nothing to move and writes nothing.
    await api.updateSubscription(id, { accountId });
    expect(await financialState(f)).toEqual(after);
  } finally { f.native.close(); }
});

test('keeping the closed account moves nothing, also with a new schedule', async () => {
  const { api, f, id } = await gym();
  try {
    const due = () => f.query(`SELECT * FROM subscription_occurrences WHERE subscription_id = '${id}' AND expected_date <= '2026-10-11' ORDER BY id`).rows.raw();
    const before = due();
    expect(await api.getSubscriptionAccountMove(id, 'bank')).toEqual({ overdue: 0, today: 0 });
    await api.updateSubscription(id, { name: 'Gimnasio sur', billingDay: 20, amount: 95000 });
    expect(due()).toEqual(before);
  } finally { f.native.close(); }
});

test('a charge left on an earlier account stays there without a change of account, and the reason says how to bring it', async () => {
  const { api, charge, f, id } = await gym();
  try {
    // As the version before this rule left it: the subscription moved and its overdue charge did not.
    f.native.exec(`UPDATE recurring_subscriptions SET account_id = 'target' WHERE id = '${id}'`);
    const due = () => f.query(`SELECT * FROM subscription_occurrences WHERE id = '${charge('2026-09-11')}'`).rows.item(0)!;
    const before = due();
    await api.updateSubscription(id, { name: 'Gimnasio sur' });
    expect(due()).toEqual(before);
    const { transaction } = await f.save({ accountId: 'target', amount: 91000.25, merchantName: 'Gimnasio' });
    const mismatch = async () => (await api.getSubscriptionPaymentProposal({ occurrenceId: charge('2026-09-11'), transactionId: transaction.id }))!.mismatch;
    expect(await mismatch()).toContain('sigue en la cuenta anterior');
    await api.updateSubscription(id, { accountId: undefined });
    await api.updateSubscription(id, { accountId: 'target' });
    expect([due().account_id, await mismatch()]).toEqual(['target', undefined]);
  } finally { f.native.close(); }
});

test('with a new schedule too, the due charges only change account', async () => {
  const { api, f, id } = await gym();
  try {
    const due = () => f.query(`SELECT expected_date, expected_amount, status, account_id FROM subscription_occurrences
      WHERE subscription_id = '${id}' AND expected_date BETWEEN '2026-09-01' AND '2026-10-11' ORDER BY expected_date`).rows.raw();
    await api.updateSubscription(id, { accountId: 'target', billingDay: 20, amount: 95000 });
    expect(due()).toEqual([
      { expected_date: '2026-09-11', expected_amount: 91000.25, status: 'overdue', account_id: 'target' },
      { expected_date: '2026-10-11', expected_amount: 89900.5, status: 'pending', account_id: 'target' },
    ]);
  } finally { f.native.close(); }
});

test('a failure before or after any write leaves every table as it was', async () => {
  const discovery = await gym();
  discovery.f.resetTrace();
  await discovery.api.updateSubscription(discovery.id, { accountId: 'target' });
  const commit = discovery.f.trace.findIndex(entry => /^COMMIT/.test(entry.sql));
  const writes = discovery.f.trace.slice(0, commit).filter(entry => entry.write).length;
  expect(discovery.f.trace.filter(entry => /^BEGIN/.test(entry.sql))).toHaveLength(1);
  discovery.f.native.close();
  expect(writes).toBeGreaterThan(8);
  const { api, f, id } = await gym();
  try {
    const before = await financialState(f);
    for (let write = 1; write <= writes; write += 1) for (const phase of ['before', 'after'] as const) {
      f.resetTrace();
      f.injectFault({ write, phase });
      await expect(api.updateSubscription(id, { accountId: 'target' })).rejects.toThrow();
      expect(f.trace.some(entry => entry.outcome === `injected-${phase}`)).toBe(true);
      requireIntegralRollback(before, await financialState(f));
    }
  } finally { f.native.close(); }
});

test('what the form says counts each kind of charge', () => {
  expect(accountMoveText({ overdue: 2, today: 1 }, 'Destino')).toContain('pasarán a «Destino» 2 cobros vencidos y 1 de hoy, sin pagar');
  expect(accountMoveText({ overdue: 1, today: 0 }, 'Destino')).toContain('pasará a «Destino» 1 cobro vencido, sin pagar');
  expect(accountMoveText({ overdue: 0, today: 1 })).toContain('quedará sin cuenta 1 cobro de hoy, sin pagar');
  expect(accountMoveText({ overdue: 0, today: 0 }, 'Destino')).toContain('no hay vencidos ni de hoy');
});

const spoken = (text: string) => jest.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.filter(([said]) => said.includes(text)).length;
const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

async function openApp() {
  const g = await gym();
  mockDatabase = g.f.database;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AppNavigator />); });
  const find = (label: string) => {
    let node: ReactTestInstance | null | undefined = view.root.findAll(item => item.props.accessibilityLabel === label || (item.type === Text && textOf(item) === label))[0];
    while (node && !node.props.onPress) node = node.parent;
    return node;
  };
  /** `times` taps before React renders again: the handler is the same for all of them. */
  const tap = async (label: string, times = 1) => {
    const button = find(label);
    if (!button) throw new Error(`Missing button: ${label}`);
    const { onPress } = button.props;
    await act(async () => { for (let i = 0; i < times; i++) onPress(); });
  };
  const steps = async (...labels: string[]) => { for (const label of labels) await tap(label); };
  await steps('Más', 'Suscripciones');
  return {
    ...g, find, steps, tap,
    link: (charge: string) => act(async () => view.root.findAll(node => node.props.accessibilityLabel === 'Vincular'
      && node.props.accessibilityHint === `Gimnasio, ${charge}` && node.props.onPress)[0]!.props.onPress()),
    form: () => view.root.findByType(AddTransactionModal).props,
    linked: () => g.f.query("SELECT COUNT(*) AS n FROM subscription_occurrences WHERE status = 'paid'").rows.item(0)!.n,
    movements: () => g.f.query('SELECT COUNT(*) AS n FROM transactions').rows.item(0)!.n,
    sheets: () => view.root.findAllByType(Modal).filter(modal => modal.props.visible !== false).length,
    shows: (text: string) => view.root.findAllByType(Text).some(node => textOf(node).includes(text)),
    close: async () => { await act(async () => view.unmount()); g.f.native.close(); },
  };
}

test('the form says what will move before it can be saved, and two taps save it once', async () => {
  const s = await openApp();
  try {
    await s.steps('Ver Gimnasio', 'Editar suscripción');
    expect(s.shows('Al guardar,')).toBe(false);
    let answer!: () => void;
    const held = new Promise<void>(resolve => { answer = resolve; });
    const real = s.api.getSubscriptionAccountMove;
    const read = jest.spyOn(s.api, 'getSubscriptionAccountMove').mockImplementationOnce(async (...args) => { await held; return real(...args); });
    const update = jest.spyOn(s.api, 'updateSubscription');
    await s.steps('Cuenta (opcional)', 'Destino', 'Guardar cambios');
    expect(update).not.toHaveBeenCalled(); // not known yet
    await act(async () => answer());
    expect(s.shows('pasarán a «Destino» 1 cobro vencido y 1 de hoy, sin pagar')).toBe(true);
    await s.steps('Cuenta (opcional)', 'Sin cuenta asignada');
    expect(s.shows('quedarán sin cuenta 1 cobro vencido y 1 de hoy, sin pagar')).toBe(true);
    read.mockRejectedValueOnce(new Error('fallo'));
    await s.steps('Cuenta (opcional)', 'Destino', 'Guardar cambios');
    expect(update).not.toHaveBeenCalled();
    expect(spoken('No se pudo comprobar')).toBe(1);
    read.mockRejectedValueOnce(new Error('fallo'));
    await s.tap('Reintentar');
    await s.tap('Reintentar');
    expect(s.shows('pasarán a «Destino» 1 cobro vencido y 1 de hoy, sin pagar')).toBe(true);
    await s.tap('Guardar cambios', 2);
    expect(update).toHaveBeenCalledTimes(1);
    expect((await s.api.getSubscriptionById(s.id))?.accountId).toBe('target');
  } finally { await s.close(); }
});

test('the gym with its account closed: its expense is explained, and after changing the account it is linked with one button', async () => {
  const s = await openApp();
  try {
    await s.tap('Ver Gimnasio');
    await s.link('11 de septiembre de 2026');
    await s.tap('Registrar nuevo gasto');
    expect(s.form().newAccount).toBe(''); // a closed account is not offered
    await act(async () => s.form().setNewAccount('target'));
    await act(async () => { s.form().onSave(); s.form().onSave(); });
    expect(s.movements()).toBe(2);
    expect(s.shows('Gasto recién guardado')).toBe(true);
    expect(s.shows('salió de una cuenta distinta a la del cobro')).toBe(true);
    expect(s.find('Vincular este gasto')).toBeFalsy();
    expect(s.linked()).toBe(1);
    await s.steps('Cerrar', 'Editar suscripción', 'Cuenta (opcional)', 'Destino', 'Guardar cambios');
    // Now another one for the charge of today, on the account of the gym.
    await s.link('11 de octubre de 2026');
    await s.tap('Registrar nuevo gasto');
    expect(s.form().newAccount).toBe('target');
    await act(async () => { s.form().onSave(); });
    expect([s.movements(), s.linked()]).toEqual([3, 1]); // proposed, not linked
    const before = await s.f.snapshot();
    const confirm = jest.spyOn(s.api, 'confirmSubscriptionPayment');
    await s.tap('Vincular este gasto', 2);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect([s.movements(), s.linked(), s.sheets()]).toEqual([3, 2, 0]);
    expect(await s.f.snapshot()).toEqual(before);
  } finally { await s.close(); }
});

test('until the expense just saved is known, registering another one is not offered', async () => {
  const s = await openApp();
  try {
    const propose = jest.spyOn(s.api, 'getSubscriptionPaymentProposal').mockRejectedValue(new Error('fallo'));
    await s.tap('Ver Gimnasio');
    await s.link('11 de octubre de 2026');
    await s.tap('Registrar nuevo gasto');
    await act(async () => s.form().setNewAccount('target'));
    await act(async () => { s.form().onSave(); });
    expect([s.shows('fallo'), s.find('Registrar nuevo gasto')]).toEqual([true, undefined]);
    propose.mockRestore();
    await s.tap('Reintentar');
    expect([s.shows('salió de una cuenta distinta'), !!s.find('Registrar nuevo gasto')]).toEqual([true, true]);
  } finally { await s.close(); }
});

test('closing Movimientos without saving proposes nothing', async () => {
  const s = await openApp();
  try {
    const propose = jest.spyOn(s.api, 'getSubscriptionPaymentProposal');
    await s.tap('Ver Gimnasio');
    await s.link('11 de octubre de 2026');
    await s.tap('Registrar nuevo gasto');
    await act(async () => s.form().onClose());
    expect(s.shows('Vincular cobro esperado')).toBe(true);
    expect([s.shows('recién guardado'), s.movements()]).toEqual([false, 1]);
    expect(propose).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('a movement that is not an expense, or is already linked, says why', async () => {
  const { api, charge, f } = await gym();
  try {
    const occurrenceId = charge('2026-10-11');
    const reason = async (transactionId: string) => (await api.getSubscriptionPaymentProposal({ occurrenceId, transactionId }))?.mismatch;
    const income = await f.save({ accountId: 'target', amount: 10, merchantName: 'Venta', transactionType: 'income' });
    expect(await reason(income.transaction.id)).toContain('No es un gasto');
    const linked = f.query('SELECT transaction_id AS id FROM subscription_occurrences WHERE transaction_id IS NOT NULL').rows.item(0)!.id as string;
    expect(await reason(linked)).toContain('ya está vinculado');
    const expense = await f.save({ accountId: 'target', amount: 10, merchantName: 'Gimnasio' });
    const skipped = await api.getSubscriptionPaymentProposal({ occurrenceId: charge('2026-08-11'), transactionId: expense.transaction.id });
    expect(skipped?.mismatch).toBe('El cobro ya está resuelto.');
    expect(await api.getSubscriptionPaymentProposal({ occurrenceId, transactionId: 'gone' })).toBeUndefined();
  } finally { f.native.close(); }
});
