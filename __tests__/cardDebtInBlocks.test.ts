// Home reads purchases, payments and plans in blocks of text (docs/fase-4/DISENO_EXTRACTOS.md, §8.2). The reference is
// the complete reading, the one of the reconciliation and of Tarjetas. Fixed seed, real SQLite, synthetic data.
import { applyVersionedMigrations } from '../src/database/migrations';
import { SQLITE_SCHEMA_STATEMENTS } from '../src/database/sqliteSchema';
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { createSqliteCreditCardRepository } from '../src/modules/creditCards/repositories';
import { readCardDebtInBlocks } from '../src/modules/creditCards/repositories/readCardDebtInBlocks';
import { readCreditCardReconciliationTransactions } from '../src/modules/creditCards/repositories/readCreditCardReconciliationTransactions';
import { deriveCardSummary } from '../src/modules/creditCards/useCases/cardStatementSummary';
import { serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/creditCardVisualMetadata';
import { getCardDebtStatements } from '../src/modules/creditCards/useCases/getCardDebtStatements';
import { createSqliteTransactionRepository } from '../src/modules/transactions/repositories/sqliteTransactionRepository';
import { transactionDateKey } from '../src/shared/utils/transactionDate';
import { realSQLite } from './helpers/realSQLite';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

const today = '2026-12-27';
const now = new Date(`${today}T17:00:00.000Z`);
type Fixture = Awaited<ReturnType<typeof open>>;

async function open(cards: number, metadata: (card: number) => string | null = () => serializeCreditCardVisualMetadata({ closingDay: 20, paymentDay: 5 })) {
  const { database, native } = realSQLite();
  for (const statement of SQLITE_SCHEMA_STATEMENTS) await database.executeSql(statement);
  await applyVersionedMigrations(database);
  const account = native.prepare(`INSERT INTO accounts (id, name, type, status, currency, balance_amount, debt_balance_amount, description, created_at, updated_at)
    VALUES (?, ?, ?, 'active', 'COP', 0, 0, ?, '2025-01-01', '2025-01-01')`);
  account.run('bank', 'Banco', 'bankAccount', null);
  const ids = Array.from({ length: cards }, (_, card) => `card${card}`);
  ids.forEach((id, card) => account.run(id, `Tarjeta ${card}`, 'creditCard', metadata(card)));
  const movement = native.prepare(`INSERT INTO transactions (id, amount, currency, description, date, civil_date, local_time, account_id, type, direction, status, target_account_id, created_at, updated_at)
    VALUES (?, ?, 'COP', 'Sintético', ?, ?, ?, ?, ?, ?, ?, ?, '2026-01-01', '2026-01-01')`);
  const plan = native.prepare(`INSERT INTO installment_purchases (id, transaction_id, account_id, total_amount, currency, installment_count, paid_installments, monthly_amount, status, created_at, updated_at)
    VALUES (?, ?, ?, 1, 'COP', ?, 0, ?, ?, ?, '2026-01-01')`);
  const debt = native.prepare('UPDATE accounts SET debt_balance_amount = ? WHERE id = ?');
  return { database, ids, movement, plan, debt };
}

const completeReading = async (database: SmartFinSQLiteDatabase, ids: string[]) => ({
  installments: await createSqliteCreditCardRepository(database).getInstallmentPurchases(ids),
  movements: await readCreditCardReconciliationTransactions(createSqliteTransactionRepository(database), ids),
});

/** Home gives what the complete reading gives. Returns how many cards could not be calculated. */
async function expectSameFigures({ database, ids }: Fixture) {
  const complete = await completeReading(database, ids);
  const accounts = (await createSqliteCreditCardRepository(database).getCreditCardAccounts()).filter(card => card.debtBalance!.amount > 0);
  const { cards } = await getCardDebtStatements(database, now);
  expect(cards).toEqual(accounts.map(account => ({
    account,
    statement: deriveCardSummary(account, complete.installments.filter(item => item.accountId === account.id), complete.movements, today)?.summary ?? 'unavailable',
  })));
  return { cards: cards.length, unavailable: cards.filter(card => card.statement === 'unavailable').length };
}

test('60 random databases: the blocks have the same movements and plans, and Home the same figures', async () => {
  let state = 11;
  const below = (limit: number) => (state = (state * 48271) % 2147483647) % limit;
  const two = (value: number) => String(value).padStart(2, '0');
  let calculated = 0;
  for (let round = 0; round < 60; round++) {
    const fixture = await open(1 + below(3), () => below(4) ? serializeCreditCardVisualMetadata({ closingDay: 1 + below(31), paymentDay: 1 + below(28) }) : null);
    const { database, ids, movement, plan, debt } = fixture;
    const cents = ids.map(() => 0);
    let plans = 0;
    for (let index = 0; index < 60 + below(100); index++) {
      const card = below(ids.length), kind = below(12);
      const isPayment = kind < 2, isRefund = kind === 2, onCard = isPayment && below(4) === 0;
      const amount = below(3) ? 100 + below(500000) : (100 + below(50000000)) / 100;
      const day = `202${5 + below(2)}-${two(1 + below(12))}-${two(1 + below(28))}`;
      const status = ['cancelled', 'pending', 'pending', ...Array(12).fill('posted')][below(15)] as string;
      const hasCivilDate = below(4) > 0;
      const id = `t${below(1000)}|é_${index}`;
      // From 19:00 in Bogota the instant is already the next day in UTC: the civil date is the one that counts.
      const instant = new Date(Date.parse(`${day}T${below(2) ? '12' : '20'}:00:00.000-05:00`)).toISOString();
      movement.run(id, amount, hasCivilDate ? instant : day, hasCivilDate ? day : below(2) ? null : '',
        below(2) ? `${10 + below(10)}:00` : null, isPayment && !onCard ? 'bank' : ids[card]!,
        isPayment ? 'creditCardPayment' : isRefund ? 'refund' : 'expense', isRefund || onCard ? 'inflow' : 'outflow', status, isPayment ? ids[card]! : null);
      if (status !== 'cancelled' && !isRefund) cents[card]! += Math.round(amount * 100) * (isPayment ? -1 : 1);
      // Some purchases have two plans, one of them cancelled or not.
      if (!isPayment) for (let copy = below(3); copy > 0; copy--) {
        plan.run(`p${plans++}`, id, ids[card]!, 1 + below(36), below(900000) / 100, below(5) ? 'active' : 'cancelled', `2026-02-01T${String(below(1e6) * 1000 + plans).padStart(9, '0')}`);
      }
    }
    ids.forEach((id, card) => debt.run(Math.max(0, cents[card]!) / 100, id));

    const complete = await completeReading(database, ids);
    const blocks = (await readCardDebtInBlocks(database, ids))!;
    const byId = <T extends { id: string }>(items: T[]) => items.sort((left, right) => left.id < right.id ? -1 : 1);
    expect(byId(blocks.movements).map(({ status: _status, direction: _direction, date: _date, ...item }) => item))
      .toEqual(byId(complete.movements).map(item => ({
        id: item.id, amount: item.amount, civilDate: transactionDateKey(item), localTime: item.localTime,
        accountId: item.accountId, targetAccountId: item.targetAccountId, type: item.type,
      })));
    expect(blocks.installments).toEqual(complete.installments.map(({ accountId, transactionId, installmentCount, monthlyAmount, status }) =>
      ({ accountId, transactionId, installmentCount, monthlyAmount, status })));
    const figures = await expectSameFigures(fixture);
    calculated += figures.cards - figures.unavailable;
  }
  expect(calculated).toBeGreaterThan(80);
});

test('the conditions of both readings: only purchases and payments of the cards asked for', async () => {
  const { database, movement, plan } = await open(3);
  const add = (id: string, accountId: string, type: string, direction: string, target: string | null = null, status = 'posted') =>
    movement.run(id, 1000, '2026-12-01', '2026-12-01', null, accountId, type, direction, status, target);
  add('buy', 'card0', 'expense', 'outflow');
  add('buyPending', 'card1', 'expense', 'outflow', null, 'pending');
  add('payToCard', 'bank', 'creditCardPayment', 'outflow', 'card0');
  add('payOnCard', 'card0', 'creditCardPayment', 'inflow');
  add('payFromCardToOther', 'card0', 'creditCardPayment', 'outflow', 'card2');
  add('noCancelled', 'card0', 'expense', 'outflow', null, 'cancelled');
  add('noInflow', 'card0', 'expense', 'inflow');
  add('noTransfer', 'card0', 'internalTransfer', 'outflow');
  add('noPayOfOther', 'bank', 'creditCardPayment', 'outflow', 'card2');
  add('noBuyOfOther', 'card2', 'expense', 'outflow');
  add('noBuyOfBank', 'bank', 'expense', 'outflow');
  plan.run('p0', 'buy', 'card0', 3, 333, 'active', '2026-12-01');
  plan.run('p2', 'noBuyOfOther', 'card2', 3, 333, 'active', '2026-12-01');

  const asked = ['card0', 'card1'];
  const expected = ['buy', 'buyPending', 'payFromCardToOther', 'payOnCard', 'payToCard'];
  for (const read of [await completeReading(database, asked), (await readCardDebtInBlocks(database, asked))!]) {
    expect(read.movements.map(item => item.id).sort()).toEqual(expected);
    expect(read.installments.map(item => item.transactionId)).toEqual(['buy']);
  }
});

test('more movements than one block, and the largest exact amount', async () => {
  const fixture = await open(1);
  const largest = 2 ** 46 * 100 - 1;
  for (let index = 0; index < 1000; index++) {
    fixture.movement.run(`t${index}`, index ? 0.01 : (largest - 999) / 100, '2026-12-01', '2026-12-01', null, 'card0', 'expense', 'outflow', 'posted', null);
  }
  fixture.debt.run(largest / 100, 'card0');
  const executeSql = fixture.database.executeSql;
  const rows: number[] = [];
  const database = { ...fixture.database, executeSql: (async (sql: string, values?: unknown[]) => {
    const result = await executeSql(sql, values);
    rows.push(result[0].rows.length);
    return result;
  }) as typeof executeSql };
  expect((await readCardDebtInBlocks(database, fixture.ids))!.movements).toHaveLength(1000);
  // Android cannot return a row larger than 2 MB: the movements must come in several.
  expect(rows).toEqual([0, 3]);
  expect(await expectSameFigures(fixture)).toEqual({ cards: 1, unavailable: 0 });
});

test.each([
  ['an amount that is not exact to the cent', (f: Fixture) => f.movement.run('x', 0.1 + 0.2, today, today, null, 'card0', 'expense', 'outflow', 'posted', null), 1],
  ['an amount above the exact limit', (f: Fixture) => f.movement.run('x', 2 ** 46, today, today, null, 'card0', 'expense', 'outflow', 'posted', null), 1],
  ['a negative amount beyond the limit', (f: Fixture) => f.movement.run('x', -(2 ** 46), today, today, null, 'card0', 'expense', 'outflow', 'posted', null), 1],
  ['a monthly amount that is not exact', (f: Fixture) => f.plan.run('p', 'buy1', 'card1', 3, 1000 / 3, 'active', '2026-01-01'), 0],
  ['a separator of rows inside an ID', (f: Fixture) => f.movement.run('x\u001ey', 5, today, today, null, 'bank', 'creditCardPayment', 'outflow', 'posted', 'card0'), 1],
  ['a separator inside an ID', (f: Fixture) => f.movement.run('x\u001fy', 5, today, today, null, 'bank', 'creditCardPayment', 'outflow', 'posted', 'card0'), 1],
])('%s: the complete reading is used and only that card can be left without figures', async (_name, add, unavailable) => {
  const fixture = await open(2);
  for (const card of [0, 1]) {
    fixture.movement.run(`buy${card}`, 300000, '2026-12-01', '2026-12-01', '10:00', `card${card}`, 'expense', 'outflow', 'posted', null);
    fixture.debt.run(300000, `card${card}`);
  }
  expect(await readCardDebtInBlocks(fixture.database, fixture.ids)).toBeDefined();
  add(fixture);
  expect(await readCardDebtInBlocks(fixture.database, fixture.ids)).toBeUndefined();
  expect(await expectSameFigures(fixture)).toEqual({ cards: 2, unavailable });
});

test('no cards, and more than the variables of SQLite allow', async () => {
  const { database } = await open(1);
  expect(await readCardDebtInBlocks(database, [])).toEqual({ movements: [], installments: [] });
  expect(await readCardDebtInBlocks(database, Array.from({ length: 301 }, (_, card) => `card${card}`))).toBeUndefined();
});

test('a damaged number of installments is reported, not shown as a figure', async () => {
  const fixture = await open(1);
  fixture.movement.run('buy', 5000, '2026-12-01', '2026-12-01', null, 'card0', 'expense', 'outflow', 'posted', null);
  fixture.debt.run(5000, 'card0');
  fixture.plan.run('p', 'buy', 'card0', 'x', 10, 'active', '2026-12-01');
  await expect(getCardDebtStatements(fixture.database, now)).rejects.toThrow('installment_count');
});

test('a failure of SQLite is not hidden by the complete reading', async () => {
  const fixture = await open(1);
  fixture.debt.run(1, 'card0');
  const executeSql = fixture.database.executeSql;
  const statements: string[] = [];
  const database = { ...fixture.database, executeSql: ((sql: string, values?: unknown[]) => {
    statements.push(sql);
    return sql.includes('group_concat') ? Promise.reject(new Error('disk I/O error')) : executeSql(sql, values);
  }) as typeof executeSql };
  await expect(getCardDebtStatements(database, now)).rejects.toThrow('disk I/O error');
  expect(statements.filter(sql => /FROM (transactions|installment_purchases)/.test(sql))).toHaveLength(1);
});
