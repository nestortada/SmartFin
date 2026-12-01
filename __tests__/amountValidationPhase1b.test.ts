// Fase 1b, etapa 1b.2: D5 (importes con más de dos decimales o ≤ 0 en centavos se rechazan, sin redondear) y D-Z
// (una compra a cuotas necesita al menos un centavo por cuota). En cada punto de entrada, un rechazo no escribe nada:
// se comparan todas las tablas antes y después. Promueve las aceptaciones de `aiAmountValidation.repro.ts`.
// SQLite real en Node, en memoria, con datos sintéticos.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { updateTransactionQuickly } from '../src/modules/transactions/useCases/updateTransactionQuickly';
import { statementChargesForCycle } from '../src/modules/creditCards/useCases/creditCardStatementCharges';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import { INVALID_COP_AMOUNT_MESSAGE, requireInstallmentCountWithinCents, validCopAmountCents } from '../src/shared/utils/copAmountValidation';
import { toExactCopCents } from '../src/shared/utils/exactCopCents';
import type { AiCommandPlan, Transaction } from '../src/modules/transactions/types';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;

const OUT_OF_CONTRACT = [0.004, 0.005, 10.005, 1e-7];

function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

async function withFixture<T>(run: (f: Fixture) => Promise<T>): Promise<T> {
  const f = await creditCardFixture();
  f.at(CYCLE_DATES[0]!);
  try { return await run(f); } finally { f.native.close(); }
}

/** Runs a rejected command and checks that every table is identical before and after. Returns the message. */
async function rejectedWithoutWrites(f: Fixture, command: () => Promise<unknown>): Promise<string> {
  const before = tables(f);
  let message = 'accepted';
  try { await command(); } catch (error) { message = (error as Error).message; }
  expect(tables(f)).toEqual(before);
  return message;
}

function aiPlan(f: Fixture, entity: 'transaction' | 'subscription', fields: Record<string, unknown>, draftId = 'draft') {
  const plan = { version: 1, answeredFields: [], summary: 'IA sintética',
    actions: [{ id: 'action', entity, operation: 'create', fields }] } as unknown as AiCommandPlan;
  return () => executeAiCommandPlan(manageSQLiteDatabase(f.database), draftId, plan);
}
const aiExpense = (f: Fixture, amount: number, extra: Record<string, unknown> = {}) => aiPlan(f, 'transaction',
  { accountId: 'bank', amount, description: 'Gasto IA', transactionType: 'expense', date: '2026-10-11', ...extra });
const noReminders = { getStatus: async () => ({ available: false, permission: 'denied' as const }),
  requestPermission: async () => ({ available: false, permission: 'denied' as const }), ensureMaintenance: async () => undefined,
  schedule: async () => undefined, cancel: async () => undefined, cancelAll: async () => undefined };
const subscriptionApi = (f: Fixture) => createSubscriptionApi({
  repository: createSqliteSubscriptionRepository(manageSQLiteDatabase(f.database)), reminderService: noReminders });
const SUBSCRIPTION = { name: 'Servicio', amount: 44900, anchorDate: '2026-10-15', accountId: 'bank',
  recurrence: { periodicity: 'monthly' as const }, reminders: { enabled: false } };

describe('D5: the domain validator', () => {
  test('accepts positive two-decimal amounts and rejects everything else, without rounding', () => {
    expect([0.01, 0.3, 0.49, 1234.56, 600000].map(validCopAmountCents)).toEqual([1, 30, 49, 123456, 60000000]);
    const invalid = [...OUT_OF_CONTRACT, 0, -0, -5, -0.4, NaN, Infinity, -Infinity, 2 ** 46, '10' as unknown as number];
    // toStrictEqual: toEqual would also accept arrays of a different length made only of undefined.
    expect(invalid.map(validCopAmountCents)).toStrictEqual(invalid.map(() => undefined));
  });

  test('D-Z: the message gives the maximum valid number of installments', () => {
    expect(() => requireInstallmentCountWithinCents(0.05, 6)).toThrow('Una compra de $0,05 admite como máximo 5 cuotas');
    expect(() => requireInstallmentCountWithinCents(0.01, 2)).toThrow('Una compra de $0,01 no se puede diferir a cuotas');
    for (const [amount, count] of [[0.4, 2], [0.05, 5], [1, 3], [600000, 6], [100000, 3], [0.01, 1]] as const)
      expect(() => requireInstallmentCountWithinCents(amount, count)).not.toThrow();
  });
});

// Promoted from aiAmountValidation.repro.ts (acceptance `each`, 0,004 · 0,005 · 10,005 · 1e-7).
describe('D5 at every entry point: rejected with a clear message and zero writes', () => {
  test.each(OUT_OF_CONTRACT)('AI expense of %p never persists outside the two-decimal contract', amount => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, aiExpense(f, amount))).toBe(INVALID_COP_AMOUNT_MESSAGE);
  }));

  test.each(OUT_OF_CONTRACT)('manual expense, income, transfer and credit purchase of %p', amount => withFixture(async f => {
    for (const changes of [{}, { transactionType: 'income' as const },
      { transactionType: 'internalTransfer' as const, targetAccountId: 'target' },
      { accountId: 'card', operationType: 'Crédito' as const, installmentCountInput: '3' }]) {
      expect(await rejectedWithoutWrites(f, () => f.save({ amount, ...changes }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    }
  }));

  test('editing a movement to a new amount outside the contract (manual and AI)', () => withFixture(async f => {
    const { transaction } = await f.save({ amount: 1000 });
    expect(await rejectedWithoutWrites(f, () => f.save({ amount: 10.005, editingTransaction: transaction }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [{ id: 'edit', entity: 'transaction',
      operation: 'update', targetId: transaction.id, fields: { amount: 0.005 } }] } as unknown as AiCommandPlan;
    expect(await rejectedWithoutWrites(f, () => executeAiCommandPlan(manageSQLiteDatabase(f.database), 'draft-edit', plan)))
      .toBe(INVALID_COP_AMOUNT_MESSAGE);
  }));

  test('card payment of 10,005 is rejected instead of rounded to 10 (partial payment)', () => withFixture(async f => {
    await f.purchase(1000, 1, CYCLE_DATES[0]!);
    for (const amount of [10.005, 0.004, 1e-7]) {
      expect(await rejectedWithoutWrites(f, () => f.pay(amount, CYCLE_DATES[0]!))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    }
    // Unchanged: a valid partial payment of 10 is still registered.
    await expect(f.pay(10, CYCLE_DATES[0]!)).resolves.toMatchObject({ paidAmount: 10 });
  }));

  test('subscriptions: 0,005 is rejected (no longer stored as 0,01) when created, edited or by the AI', () => withFixture(async f => {
    const api = subscriptionApi(f);
    expect(await rejectedWithoutWrites(f, () => api.createSubscription({ ...SUBSCRIPTION, amount: 0.005 }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    const created = await api.createSubscription(SUBSCRIPTION);
    const id = created.value.id;
    const occurrence = (await api.getSubscriptionHistory(id))[0]!;
    expect(await rejectedWithoutWrites(f, () => api.updateSubscription(id, { amount: 10.005 }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    expect(await rejectedWithoutWrites(f, () => api.updateSubscriptionOccurrenceAmount(occurrence.id, 0.005))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    // Valid sub-peso amounts are still accepted by the AI path (0,30 stored exactly, not rounded).
    await aiPlan(f, 'subscription', { name: 'Servicio IA', amount: 0.3, accountId: 'bank', anchorDate: '2026-10-15',
      periodicity: 'monthly', remindersEnabled: false }, 'draft-sub-valid')();
    expect(f.native.prepare("SELECT amount FROM recurring_subscriptions WHERE name = 'Servicio IA'").all()).toEqual([{ amount: 0.3 }]);
    for (const amount of [0.004, 0.005]) {
      expect(await rejectedWithoutWrites(f, aiPlan(f, 'subscription', { name: 'Servicio IA', amount, accountId: 'bank',
        anchorDate: '2026-10-15', periodicity: 'monthly', remindersEnabled: false }, `draft-sub-${amount}`)))
        .toBe(INVALID_COP_AMOUNT_MESSAGE);
    }
  }));
});

describe('D-Z: an installment purchase needs at least one cent per installment', () => {
  const MAX_FIVE = 'Una compra de $0,05 admite como máximo 5 cuotas (cada cuota debe ser de al menos $0,01).';

  test('manual and AI purchases are rejected with the maximum valid count and zero writes', () => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, () => f.purchase(0.05, 6, CYCLE_DATES[0]!))).toBe(MAX_FIVE);
    expect(await rejectedWithoutWrites(f, () => f.purchase(0.01, 2, CYCLE_DATES[0]!)))
      .toBe('Una compra de $0,01 no se puede diferir a cuotas: regístrala en 1 cuota.');
    expect(await rejectedWithoutWrites(f, aiExpense(f, 0.05, { accountId: 'card', installmentCount: 6 }))).toBe(MAX_FIVE);
  }));

  test('changing the installments of an existing purchase (quick action and edit) is rejected too', () => withFixture(async f => {
    const { transaction } = await f.purchase(0.05, 1, CYCLE_DATES[0]!);
    expect(await rejectedWithoutWrites(f, () => updateTransactionQuickly(f, transaction.id,
      { kind: 'installments', installmentCount: 6, interestFreeCount: 0 }))).toBe(MAX_FIVE);
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'card', operationType: 'Crédito', amount: 0.05,
      installmentCountInput: '6', editingTransaction: transaction }))).toBe(MAX_FIVE);
  }));

  // Adapted from aiAmountValidation.repro.ts:94 (owner decision 2026-11-30): it now reads the installments the engine
  // bills, not the stored whole-peso `monthly_amount` (which stays Math.round(total / n), not rewritten: D7).
  test('a positive installment purchase never bills an installment of 0 (AI, 0,40 in 2: 0,20 + 0,20)', () => withFixture(async f => {
    await aiExpense(f, 0.4, { accountId: 'card', installmentCount: 2 })();
    const purchases = (await f.transactionRepository.getTransactions()).filter(t => t.accountId === 'card');
    const installments = await f.creditCardRepository.getInstallmentPurchases(['card']);
    const byTransaction = new Map(installments.map(p => [p.transactionId, p]));
    const billed = [['2026-09-21', '2026-10-20'], ['2026-10-21', '2026-11-20'], ['2026-11-21', '2026-12-20']]
      .flatMap(([cycleStart, cycleEnd]) => statementChargesForCycle({ closingDay: 20, cycleStart: cycleStart!, cycleEnd: cycleEnd!,
        installmentsByTransactionId: byTransaction, purchases }).charges)
      .map(charge => [charge.amount, charge.installmentPosition]);
    expect(billed).toEqual([[0.2, 1], [0.2, 2]]);
  }));
});

describe('D-Z boundary: exactly one cent per installment is valid and every billed installment is at least 0,01', () => {
  test.each([[0.05, 5], [0.02, 2]] as const)('%p in %i installments (manual and AI)', (total, count) => withFixture(async f => {
    await f.purchase(total, count, CYCLE_DATES[0]!, 'Manual');
    await aiExpense(f, total, { accountId: 'card', installmentCount: count, description: 'IA' })();
    const purchases = (await f.transactionRepository.getTransactions()).filter(t => t.accountId === 'card');
    const byTransaction = new Map((await f.creditCardRepository.getInstallmentPurchases(['card'])).map(p => [p.transactionId, p]));
    expect(byTransaction.size).toBe(2);
    const cycles = [['2026-09-21', '2026-10-20'], ['2026-10-21', '2026-11-20'], ['2026-11-21', '2026-12-20'],
      ['2026-12-21', '2027-01-20'], ['2027-01-21', '2027-02-20'], ['2027-02-21', '2027-03-20']];
    for (const purchase of purchases) {
      const billed = cycles.flatMap(([cycleStart, cycleEnd]) => statementChargesForCycle({ closingDay: 20, cycleStart: cycleStart!,
        cycleEnd: cycleEnd!, installmentsByTransactionId: byTransaction, purchases: [purchase] }).charges)
        .map(charge => toExactCopCents(charge.amount)!);
      expect(billed).toHaveLength(count);
      expect(billed.every(cents => cents >= 1)).toBe(true);
      expect(billed.reduce((sum, cents) => sum + cents, 0)).toBe(toExactCopCents(total));
    }
  }));
});

describe('valid amounts keep working exactly as before', () => {
  test('0,01 · 0,30 · 1.234,56 by the AI and by hand are stored exactly', () => withFixture(async f => {
    for (const amount of [0.01, 0.3]) await aiPlan(f, 'transaction', { accountId: 'bank', amount, description: 'Gasto IA',
      transactionType: 'expense', date: '2026-10-11' }, `draft-${amount}`)();
    await f.save({ amount: 1234.56 });
    const expenses = (await f.transactionRepository.getTransactions()).filter(t => t.type === 'expense').map(t => t.amount).sort((a, b) => a - b);
    expect(expenses).toEqual([0.01, 0.3, 1234.56]);
    expect((await f.accountRepository.getAccounts()).find(a => a.id === 'bank')?.balance.amount).toBe(998765.13);
  }));

  test('600.000 in 6 and 100.000 in 3 store the same plans as before', () => withFixture(async f => {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    await f.purchase(100000, 3, CYCLE_DATES[0]!, 'Nevera');
    const plans = (await f.installments()).map(p => [p.totalAmount, p.installmentCount, p.monthlyAmount]).sort((a, b) => a[0]! - b[0]!);
    expect(plans).toEqual([[100000, 3, 33333], [600000, 6, 100000]]);
    expect((await f.card())?.debtBalance?.amount).toBe(700000);
  }));
});

describe('existing data outside the contract is not rewritten and stays readable and editable', () => {
  test('a stored 10,005 movement is read as is and an edit that keeps its amount succeeds', () => withFixture(async f => {
    const { transaction } = await f.save({ amount: 1000 });
    f.native.prepare('UPDATE transactions SET amount = 10.005 WHERE id = ?;').run(transaction.id);
    const legacy = (await f.transactionRepository.getTransactions()).find(t => t.id === transaction.id) as Transaction;
    expect(legacy.amount).toBe(10.005);
    expect(toExactCopCents(legacy.amount)).toBeUndefined();
    await f.save({ amount: legacy.amount, merchantName: 'Renombrado', editingTransaction: legacy });
    const edited = (await f.transactionRepository.getTransactions()).find(t => t.id === transaction.id);
    expect(edited).toMatchObject({ amount: 10.005, description: 'Renombrado' });
  }));

  test('new installment terms on a stored 10,005 purchase are rejected with a message about the stored amount', () => withFixture(async f => {
    const { transaction } = await f.purchase(1000, 3, CYCLE_DATES[0]!);
    f.native.prepare('UPDATE transactions SET amount = 10.005 WHERE id = ?;').run(transaction.id);
    f.native.prepare('UPDATE installment_purchases SET total_amount = 10.005 WHERE transaction_id = ?;').run(transaction.id);
    const legacy = (await f.transactionRepository.getTransactions()).find(t => t.id === transaction.id) as Transaction;
    const message = 'El importe guardado tiene más de dos decimales: corrígelo antes de cambiar las cuotas.';
    expect(await rejectedWithoutWrites(f, () => updateTransactionQuickly(f, legacy.id,
      { kind: 'installments', installmentCount: 6, interestFreeCount: 0 }))).toBe(message);
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'card', operationType: 'Crédito', amount: 10.005,
      installmentCountInput: '6', editingTransaction: legacy }))).toBe(message);
  }));

  test('a stored plan with fewer cents than installments is kept when an edit does not change its terms', () => withFixture(async f => {
    const { transaction } = await f.purchase(1, 3, CYCLE_DATES[0]!);
    // Synthetic legacy plan: 0,02 in 3 (before D-Z), written as an older version would have left it.
    f.native.prepare('UPDATE transactions SET amount = 0.02 WHERE id = ?;').run(transaction.id);
    f.native.prepare('UPDATE installment_purchases SET total_amount = 0.02 WHERE transaction_id = ?;').run(transaction.id);
    const legacy = (await f.transactionRepository.getTransactions()).find(t => t.id === transaction.id) as Transaction;
    await f.save({ accountId: 'card', operationType: 'Crédito', amount: 0.02, installmentCountInput: '3',
      merchantName: 'Renombrada', editingTransaction: legacy });
    expect((await f.installments()).map(p => [p.totalAmount, p.installmentCount])).toEqual([[0.02, 3]]);
  }));
});
