// Before stage 4.6: deleting a category reassigns its rows and deletes it in one transaction, from the screen and from
// the assistant. Real SQLite in Node, synthetic data. The screen itself is in
// writeGuard.test.tsx; the native driver is not covered here.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { sqliteConnectionState } from '../src/database/managedSQLite';
import { createSqliteCategoryRepository, deleteCategory } from '../src/modules/categories';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import type { AiCommandPlan } from '../src/modules/transactions/types';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { financialState, financialStateDifferences } from './helpers/financialState';

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => jest.useRealTimers());

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;

/** One row in every table that the deletion touches, so each statement changes something, a movement that only loses its
 * subcategory and one it must not touch. */
async function fixture() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`
    INSERT INTO categories (id,name,type,macro_category,color) VALUES
      ('category-other','Otros','expense','other','#c5c5d9'), ('pets','Mascotas','expense','other','#123456'),
      ('food','Comida','expense','food','#654321');
    INSERT INTO subcategories (id,category_id,name,created_at,updated_at) VALUES
      ('vet','pets','Veterinario','2026-01-01','2026-01-01'), ('market','food','Mercado','2026-01-01','2026-01-01');
    INSERT INTO transactions (id,account_id,category_id,subcategory_id,amount,currency,direction,type,status,date,description,created_at,updated_at) VALUES
      ('tx-pets','bank','pets','vet',1000.25,'COP','outflow','expense','posted','2026-10-11','Consulta','2026-01-01','2026-01-01'),
      ('tx-mixed','bank','food','vet',500,'COP','outflow','expense','posted','2026-10-11','Mixta','2026-01-01','2026-01-01'),
      ('tx-food','bank','food','market',2000,'COP','outflow','expense','posted','2026-10-11','Mercado','2026-01-01','2026-01-01');
    INSERT INTO transaction_splits (id,transaction_id,split_type,amount,currency,category_id,subcategory_id,created_at,updated_at)
      VALUES ('split','tx-pets','category',1000.25,'COP','pets','vet','2026-01-01','2026-01-01');
    INSERT INTO merchant_mappings (id,raw_merchant_text,normalized_merchant_name,category_id,subcategory_id,created_at,updated_at)
      VALUES ('rule','Consulta','Consulta','pets','vet','2026-01-01','2026-01-01');
    INSERT INTO envelopes (id,name,currency,category_id,created_at,updated_at)
      VALUES ('envelope','Mascotas','COP','pets','2026-01-01','2026-01-01');
    INSERT INTO recurring_subscriptions (id,name,amount,currency,category_id,subcategory_id,periodicity,status,created_at,updated_at)
      VALUES ('plan','Plan veterinario',5000,'COP','pets','vet','monthly','paused','2026-01-01','2026-01-01');`);
  f.resetTrace();
  return f;
}

const PLAN = {
  version: 1, answeredFields: [], summary: 'Eliminar Mascotas',
  actions: [{ id: 'delete', entity: 'category', operation: 'delete', targetId: 'pets', fields: {} }],
} as unknown as AiCommandPlan;
const routes: [string, (f: Fixture) => Promise<unknown>][] = [
  ['the use case of the screen', f => deleteCategory(createSqliteCategoryRepository(f.database), 'pets')],
  ['the assistant', f => executeAiCommandPlan(f.database, 'draft', PLAN)],
];
/** Each write of the deletion, in order. The assistant adds its receipt after them. */
const WRITES = [
  'UPDATE transactions SET subcategory_id', 'UPDATE transaction_splits SET subcategory_id',
  'UPDATE merchant_mappings SET subcategory_id', 'UPDATE recurring_subscriptions SET subcategory_id',
  'UPDATE transactions SET category_id', 'UPDATE transaction_splits SET category_id',
  'UPDATE merchant_mappings SET category_id', 'UPDATE envelopes SET category_id',
  'UPDATE recurring_subscriptions SET category_id', 'DELETE FROM subcategories', 'DELETE FROM categories',
];
const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim();
const control = (f: Fixture) => f.trace.map(entry => flat(entry.sql)).filter(sql => /^(BEGIN|COMMIT|ROLLBACK)/.test(sql));
const cases = routes.flatMap(([route, remove]) => WRITES.flatMap((sql, index) =>
  (['before', 'after'] as const).map(phase => [route, phase, sql, index + 1, remove] as const)));

test.each(cases)('from %s, a failure %s «%s» leaves everything as it was', async (_route, phase, sql, write, remove) => {
  const f = await fixture();
  try {
    const before = await financialState(f);
    f.resetTrace();
    f.injectFault({ phase, write });
    await expect(remove(f)).rejects.toThrow('Injected SQLite failure');
    // The fault hit the statement that the case names.
    expect(flat(f.trace.find(entry => entry.outcome.startsWith('injected'))!.sql)).toContain(sql);
    expect(financialStateDifferences(before, await financialState(f))).toEqual([]);
    // It was a confirmed rollback: the same deletion can be repeated and completes.
    await remove(f);
    expect(f.query("SELECT id FROM categories WHERE id = 'pets'").rows.length).toBe(0);
  } finally { f.native.close(); }
});

test.each(routes)('from %s, the deletion is one transaction and reassigns the same rows as before', async (_route, remove) => {
  const f = await fixture();
  try {
    const before = await financialState(f);
    f.resetTrace();
    await remove(f);
    expect(control(f).map(sql => sql.split(/[ ;]/)[0])).toEqual(['BEGIN', 'COMMIT']);
    expect(f.trace.filter(entry => entry.write).slice(0, WRITES.length).map(entry => flat(entry.sql)))
      .toEqual(WRITES.map(sql => expect.stringContaining(sql)));
    const after = await financialState(f);
    const other = { category_id: 'category-other', updated_at: FINANCIAL_TEST_DATE.toISOString() };
    const reassigned = (table: string, changes: object) =>
      before.tables[table]!.map(row => (row.category_id === 'pets' ? { ...row, ...changes }
        : row.subcategory_id === 'vet' ? { ...row, subcategory_id: null, updated_at: other.updated_at } : row));
    for (const table of ['transactions', 'transaction_splits', 'merchant_mappings', 'recurring_subscriptions'])
      expect(after.tables[table]).toEqual(reassigned(table, { ...other, subcategory_id: null }));
    expect(after.tables.envelopes).toEqual(reassigned('envelopes', other));
    expect(after.tables.subcategories!.map(row => row.id)).toEqual(['market']);
    expect(after.tables.categories!.map(row => row.id)).toEqual(['category-other', 'food']);
    expect(after.metrics).toEqual(before.metrics);
    expect(after.integrity).toEqual(before.integrity);
  } finally { f.native.close(); }
});

test('a COMMIT without an answer is reported as unknown by the assistant, which does not retry it', async () => {
  const f = await fixture();
  f.injectFault({ phase: 'after', sql: 'COMMIT' });
  const error = await executeAiCommandPlan(f.database, 'draft', PLAN).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(SQLiteCommandFailure);
  expect((error as SQLiteCommandFailure).result.status).toBe('unknown');
  expect(sqliteConnectionState(f.database)?.status).not.toBe('open');
  expect(f.trace.filter(entry => flat(entry.sql).startsWith('DELETE FROM categories'))).toHaveLength(1);
});
