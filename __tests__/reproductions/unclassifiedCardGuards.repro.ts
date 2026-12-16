// Phase 2.2B reproduction (D-F3 a-b, owner decisions of 2026-12-15): «Tarjeta por clasificar» still takes debit
// movements, incomes, transfers, shared expense cash movements and subscriptions, and an edit of a purchase on a closed
// real card moves it to that account. Each case has a characterization of today's behavior and a `test.failing`
// acceptance of the fix. Real SQLite in Node, synthetic data; only the in-memory reminder service is a double.
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from '../helpers/financialIntegrityFixture';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED } from '../../src/modules/accounts/useCases/systemAccounts';
import { createSqliteSharedExpenseRepository } from '../../src/modules/transactions/repositories/sqliteSharedExpenseRepository';
import { createSharedExpenseApi } from '../../src/modules/transactions/useCases/createSharedExpenseApi';
import { createSqliteSubscriptionRepository } from '../../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { createSubscriptionApi } from '../../src/modules/subscriptions/useCases/createSubscriptionApi';
import { selectableSubscriptionAccounts } from '../../src/modules/subscriptions/useCases/subscriptionPresentation';
import { manageSQLiteDatabase } from '../../src/database/managedSQLite';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Row = Record<string, unknown>;
const one = (f: Fixture, sql: string, ...params: string[]) => f.native.prepare(sql).all(...params)[0] as Row | undefined;

async function withUnclassified() {
  const f = await financialIntegrityFixture();
  await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta', operationType: 'Crédito', amount: 50000 });
  return f;
}
function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
async function rejectedWithoutWrites(f: Fixture, command: () => Promise<unknown>) {
  const before = tables(f);
  let message: string | undefined;
  try { await command(); } catch (error) { message = (error as Error).message; }
  expect(message).toEqual(expect.any(String));
  expect(tables(f)).toEqual(before);
}
const balance = (f: Fixture) => one(f, 'SELECT balance_amount FROM accounts WHERE id = ?', UNCLASSIFIED)?.balance_amount;
const noReminders = { getStatus: async () => ({ available: false, permission: 'denied' as const }),
  requestPermission: async () => ({ available: false, permission: 'denied' as const }), ensureMaintenance: async () => undefined,
  schedule: async () => undefined, cancel: async () => undefined, cancelAll: async () => undefined };
const subscriptionApi = (f: Fixture) => createSubscriptionApi({
  repository: createSqliteSubscriptionRepository(manageSQLiteDatabase(f.database)), reminderService: noReminders });
const SUBSCRIPTION = { name: 'Servicio', amount: 44900, anchorDate: '2026-10-15', accountId: UNCLASSIFIED,
  recurrence: { periodicity: 'monthly' as const }, reminders: { enabled: false } };
async function sharedReceipt(f: Fixture) {
  const api = createSharedExpenseApi(createSqliteSharedExpenseRepository(f.database));
  const contactId = (await api.saveContact('person', 'Amiga')).entityId;
  return () => api.recordReceipt('receipt', { contactId, accountId: UNCLASSIFIED, amount: 20000,
    occurrence: { kind: 'date', date: '2026-10-05' } });
}
const cases: Array<[string, (f: Fixture) => Promise<() => Promise<unknown>>]> = [
  ['a debit expense', async f => () => f.save({ accountId: UNCLASSIFIED, merchantName: 'Débito', operationType: 'Débito', amount: 10000 })],
  ['an income', async f => () => f.save({ accountId: UNCLASSIFIED, merchantName: 'Ingreso', transactionType: 'income', amount: 10000 })],
  ['a transfer from it', async f => () => f.save({ accountId: UNCLASSIFIED, targetAccountId: 'target', transactionType: 'internalTransfer', amount: 10000 })],
  ['a transfer to it', async f => () => f.save({ accountId: 'bank', targetAccountId: UNCLASSIFIED, transactionType: 'internalTransfer', amount: 10000 })],
  ['a shared expense receipt', sharedReceipt],
];

describe.each(cases)('%s on «Tarjeta por clasificar»', (_name, command) => {
  test('characterization: it is accepted and changes the account', async () => {
    const f = await withUnclassified();
    try {
      await (await command(f))();
      expect(balance(f)).not.toBe(0);
    } finally { f.native.close(); }
  });
  test.failing('acceptance: it is rejected with zero writes', async () => {
    const f = await withUnclassified();
    try { await rejectedWithoutWrites(f, await command(f)); } finally { f.native.close(); }
  });
});

describe('a subscription charged to «Tarjeta por clasificar»', () => {
  test('characterization: the form offers it and the subscription is created', async () => {
    const f = await withUnclassified();
    try {
      expect(selectableSubscriptionAccounts({ accounts: await f.accountRepository.getAccounts() } as never).map(a => a.id)).toContain(UNCLASSIFIED);
      await subscriptionApi(f).createSubscription(SUBSCRIPTION);
      expect(one(f, 'SELECT account_id FROM recurring_subscriptions')).toEqual({ account_id: UNCLASSIFIED });
    } finally { f.native.close(); }
  });
  test.failing('acceptance: the form does not offer it and the creation is rejected with zero writes', async () => {
    const f = await withUnclassified();
    try {
      expect(selectableSubscriptionAccounts({ accounts: await f.accountRepository.getAccounts() } as never).map(a => a.id)).not.toContain(UNCLASSIFIED);
      await rejectedWithoutWrites(f, () => subscriptionApi(f).createSubscription(SUBSCRIPTION));
    } finally { f.native.close(); }
  });
});

// Owner decision 2 (2026-12-15): an edit that would move its balance is rejected (D-F3 b).
describe('editing a legacy debit expense on «Tarjeta por clasificar» into a credit purchase', () => {
  async function legacy() {
    const f = await withUnclassified();
    const { transaction } = await f.save({ accountId: UNCLASSIFIED, merchantName: 'Gasto heredado', operationType: 'Débito', amount: 10000 });
    const edit = () => f.save({ editingTransaction: transaction, accountId: UNCLASSIFIED, merchantName: 'Gasto heredado',
      operationType: 'Crédito', amount: 10000 });
    return { f, edit };
  }
  test('characterization: it is accepted and the account balance goes back up', async () => {
    const { f, edit } = await legacy();
    try {
      expect(balance(f)).toBe(-10000);
      await edit();
      expect(balance(f)).toBe(0);
    } finally { f.native.close(); }
  });
  test.failing('acceptance: it is rejected with zero writes', async () => {
    const { f, edit } = await legacy();
    try { await rejectedWithoutWrites(f, edit); } finally { f.native.close(); }
  });
});

// Owner decision 1 (2026-12-15): an edit that keeps a purchase on its closed real card is rejected.
describe('editing a credit purchase whose real card is closed', () => {
  async function onClosedCard() {
    const f = await withUnclassified();
    const { transaction } = await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 80000 });
    f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card';");
    const edit = () => f.save({ editingTransaction: transaction, accountId: 'card', merchantName: 'Visa editada',
      operationType: 'Crédito', amount: 80000, currentDate: FINANCIAL_TEST_DATE });
    return { f, edit, id: transaction.id };
  }
  test('characterization: the purchase moves to «Tarjeta por clasificar»', async () => {
    const { f, edit, id } = await onClosedCard();
    try {
      await edit();
      expect(one(f, 'SELECT account_id FROM transactions WHERE id = ?', id)).toEqual({ account_id: UNCLASSIFIED });
    } finally { f.native.close(); }
  });
  test.failing('acceptance: it is rejected with zero writes', async () => {
    const { f, edit } = await onClosedCard();
    try { await rejectedWithoutWrites(f, edit); } finally { f.native.close(); }
  });
});
