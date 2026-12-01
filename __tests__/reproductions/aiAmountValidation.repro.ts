// Phase 0 · 4.6 Amounts accepted by the AI assistant executor. Synthetic in-memory SQLite only.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from '../helpers/financialIntegrityFixture';
import { executeAiCommandPlan } from '../../src/modules/transactions/useCases/executeAiCommandPlan';
import type { AiCommandPlan } from '../../src/modules/transactions/types';
import { phase0Evidence } from './phase0Evidence';

const evidence = phase0Evidence('aiAmountValidation');
beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] }); jest.setSystemTime(FINANCIAL_TEST_DATE); });
afterEach(() => jest.useRealTimers());

type Outcome = { error?: string; amounts: number[]; bank: number; monthlyInstallments: number[] };

/** Executes one confirmed AI action (the last gate before SQLite) in a fresh synthetic database. */
async function execute(entity: 'transaction' | 'subscription', fields: Record<string, unknown>): Promise<Outcome> {
  const f = await financialIntegrityFixture({ managed: true });
  try {
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética',
      actions: [{ id: 'action', entity, operation: 'create', fields }] } as unknown as AiCommandPlan;
    let error: string | undefined;
    try { await executeAiCommandPlan(f.database, 'draft', plan); } catch (caught) { error = (caught as Error).message; }
    const table = entity === 'transaction' ? "transactions WHERE type = 'expense'" : 'recurring_subscriptions';
    return {
      error,
      amounts: f.query(`SELECT amount FROM ${table} ORDER BY amount;`).rows.raw().map(row => row.amount as number),
      bank: f.query("SELECT balance_amount FROM accounts WHERE id = 'bank';").rows.item(0)?.balance_amount as number,
      monthlyInstallments: f.query('SELECT monthly_amount FROM installment_purchases;').rows.raw().map(row => row.monthly_amount as number),
    };
  } finally { f.native.close(); }
}
const expense = (amount: number, extra: Record<string, unknown> = {}) =>
  execute('transaction', { accountId: 'bank', amount, description: 'Gasto IA', transactionType: 'expense', date: '2026-10-11', ...extra });

test('rejected before any write: zero, negatives, NaN and infinities', async () => {
  const rows: Record<string, Outcome> = {};
  for (const amount of [0, -5, -0.4, NaN, Infinity, -Infinity]) rows[String(amount)] = await expense(amount);
  for (const outcome of Object.values(rows)) expect(outcome).toMatchObject({ amounts: [], bank: 1000000 });
  // 6B-O1 mojibake («Monto invÃ¡lido.») corrected in 1b.2 by the D5 message.
  expect(rows['0']!.error).toBe('El importe debe ser mayor que cero y tener como máximo dos decimales.');
  expect(rows.NaN!.error).toBe('El contenido incluye un número no finito.');
  expect(rows.Infinity!.error).toBe(rows.NaN!.error);
  evidence.rejected = { status: 'discarded', observed: rows };
});

test('valid two-decimal amounts, including positive values below 0,50, are stored exactly', async () => {
  const rows: Record<string, Outcome> = {};
  for (const amount of [0.3, 0.49, 0.01, 1234.56]) rows[String(amount)] = await expense(amount);
  expect(Object.values(rows).map(row => [row.amounts, row.bank])).toEqual([
    [[0.3], 999999.7], [[0.49], 999999.51], [[0.01], 999999.99], [[1234.56], 998765.44]]);
  evidence.validCents = { status: 'discarded', observed: rows };
});

test('characterization: a positive credit purchase in installments is registered with installments of 0', async () => {
  const card = (amount: number, installmentCount: number) =>
    execute('transaction', { accountId: 'card', amount, description: 'Compra IA', transactionType: 'expense', date: '2026-10-11', installmentCount });
  const rows = { '0.40 x 2': await card(0.4, 2), '1.20 x 3': await card(1.2, 3), '2 x 3': await card(2, 3) };
  expect(Object.values(rows).map(row => [row.amounts, row.monthlyInstallments])).toEqual([[[0.4], [0]], [[1.2], [0]], [[2], [1]]]);
  evidence.zeroInstallments = { status: 'confirmed', observed: rows,
    note: 'The only flow found where a positive amount ends up as 0: the monthly installment (Math.round(total / n)); same code as the manual form (4.3).' };
});

// 1b.2: the more-than-two-decimals characterization, the subscriptions characterization (0,005 → 0,01) and the
// acceptance tests (`each` 0,004 · 0,005 · 10,005 · 1e-7, and «never bills an installment of 0», adapted to read the
// installments the engine bills: owner decision 2026-11-30) moved to __tests__/amountValidationPhase1b.test.ts.
// The characterization above stays: the stored whole-peso `monthly_amount` is not rewritten (D7).
