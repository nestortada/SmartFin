// Fase 1b, pendiente M1 de 1b.1: el cierre de una tarjeta pedido por la IA (`executeAiCommandPlan`) concilia antes de
// cerrar, en la misma transacción del plan, igual que la pantalla (`closeCreditCardWithReconciliation`). Sin conciliar,
// la IA decidía con el `debt_balance` y los extractos guardados, que pueden estar desactualizados.
// SQLite real en Node, en memoria, con datos sintéticos.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import type { AiCommandPlan } from '../src/modules/transactions/types';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;

function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

const CLOSE_CARD = { id: 'close', entity: 'creditCard', operation: 'delete', targetId: 'card', fields: {} };

/** One confirmed AI plan: by default a single action that closes the synthetic card. */
async function closeByAi(f: Fixture, draftId = 'draft-close', actions: unknown[] = [CLOSE_CARD]): Promise<string> {
  const plan = { version: 1, answeredFields: [], summary: 'Cerrar tarjeta (IA sintética)', actions } as unknown as AiCommandPlan;
  try {
    const { completed } = await executeAiCommandPlan(manageSQLiteDatabase(f.database), draftId, plan);
    return completed.join(' | ');
  } catch (error) {
    return `rejected: ${(error as Error).message}`;
  }
}

// Two synthetic desynchronisations of the stored state (stored debt 0, movements owe money). Before M1 the second one
// let the AI close the card (observed: «Tarjeta cerrada: Visa»), because no current statement existed; the first one
// was already stopped by the statement the purchase generates, but only after M1 is it the reconciled debt that rejects.
const DESYNCS: Array<[string, (f: Fixture) => Promise<void>]> = [
  ['stale debt, never reconciled', async f => {
    await f.purchase(250000.25, 1, CYCLE_DATES[0]!);
    f.native.prepare("UPDATE accounts SET debt_balance_amount = 0 WHERE id = 'card';").run();
  }],
  ['stale debt and missing statements two cycles later', async f => {
    await f.purchase(300000, 3, CYCLE_DATES[0]!, 'Nevera');
    await f.reconcile(CYCLE_DATES[0]!);
    f.native.prepare("UPDATE accounts SET debt_balance_amount = 0 WHERE id = 'card';").run();
    f.native.prepare("DELETE FROM credit_card_statements WHERE account_id = 'card';").run();
    f.at(CYCLE_DATES[2]!);
  }],
];

test.each(DESYNCS)('%s: the AI reconciles first, rejects the closure and writes nothing (no receipt either)', async (_name, desync) => {
  const f = await creditCardFixture();
  try {
    await desync(f);
    expect((await f.card())?.debtBalance?.amount).toBe(0);
    const before = tables(f);

    expect(await closeByAi(f)).toBe('rejected: No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');

    // The reconciliation the plan ran (statements, debt) is rolled back with the rejected closure.
    expect(tables(f)).toEqual(before);
    expect((await f.card())?.status).toBe('active');
  } finally { f.native.close(); }
});

test('a fully paid card is closed by the AI, its plan is kept and a repeated draft does not write again', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    for (const date of CYCLE_DATES.slice(0, 6)) {
      await f.reconcile(date);
      await f.pay(100000, date);
    }
    expect((await f.card())?.debtBalance?.amount).toBe(0);
    const { installment_purchases: plansBefore, transactions: movementsBefore } = tables(f);

    expect(await closeByAi(f)).toBe('Tarjeta cerrada: Visa');

    expect((await f.card())?.status).toBe('closed');
    const afterClose = tables(f);
    expect(afterClose.installment_purchases).toEqual(plansBefore);
    expect(afterClose.transactions).toEqual(movementsBefore);
    // Same draft again: the receipt replays the result without touching any table.
    expect(await closeByAi(f)).toBe('Tarjeta cerrada: Visa');
    expect(tables(f)).toEqual(afterClose);
  } finally { f.native.close(); }
});

/** 600.000 in 6 installments fully paid in cycle 1: reconciled debt 0, the card can be closed. */
async function paidCard(): Promise<Fixture> {
  const f = await creditCardFixture();
  await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
  await f.reconcile(CYCLE_DATES[0]!);
  await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt');
  return f;
}

test('one plan with a credit purchase and then the closure of the same card: rejected, the purchase is rolled back too', async () => {
  const f = await paidCard();
  try {
    const before = tables(f);
    const purchase = { id: 'buy', entity: 'transaction', operation: 'create',
      fields: { accountId: 'card', amount: 80000, description: 'Compra IA', transactionType: 'expense', date: '2026-10-11' } };

    expect(await closeByAi(f, 'draft-buy-close', [purchase, CLOSE_CARD])).toBe('rejected: No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');

    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

test('a later action that fails rolls back the reconciliation and the closure: no receipt, every table identical', async () => {
  const f = await paidCard();
  try {
    // A stale stored debt that the closure's reconciliation would rewrite to 0.
    f.native.prepare("UPDATE accounts SET debt_balance_amount = 1 WHERE id = 'card';").run();
    const before = tables(f);
    const failing = { id: 'later', entity: 'category', operation: 'delete', targetId: 'missing-category', fields: {} };

    expect(await closeByAi(f, 'draft-close-fail', [CLOSE_CARD, failing])).toBe('rejected: El registro seleccionado ya no existe.');

    expect(tables(f)).toEqual(before);
    expect((await f.card())?.status).toBe('active');
  } finally { f.native.close(); }
});
