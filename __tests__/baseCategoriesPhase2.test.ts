// Phase 2.1 (D-F1, D-F2): base categories and «Otros». Synthetic data, real SQLite in Node.
// Promoted from __tests__/reproductions/firstInstallCategories.repro.ts (Phase 0 · 4.4); its characterizations
// of the defect were retired. The AppNavigator calls (startup and after a confirmed financial deletion) are
// modeled here by calling ensureBaseCategories directly: AppNavigator is not rendered.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { realSQLite } from './helpers/realSQLite';
import { FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { SQLITE_SCHEMA_STATEMENTS } from '../src/database/sqliteSchema';
import { manageSQLiteDatabase, sqliteConnectionState } from '../src/database/managedSQLite';
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { applyVersionedMigrations } from '../src/database/migrations';
import { SHARED_LOSS_SCHEMA } from '../src/modules/transactions/database/sharedLossSchema';
import { SHARED_EXPENSE_INDEXES, SHARED_EXPENSE_SCHEMA, SHARED_EXPENSE_TRIGGERS } from '../src/modules/transactions/database/sharedExpenseSchema';
import { createSqliteCategoryRepository } from '../src/modules/categories/repositories/sqliteCategoryRepository';
import {
  BASE_CATEGORIES, createCategory, deleteCategory, ensureBaseCategories, ensureBaseCategoriesAfterDeletionRecovery,
  FALLBACK_CATEGORY_ID, tryEnsureBaseCategories,
  updateCategory,
  type CategoryManagementRepository,
} from '../src/modules/categories';
import { createSqliteFinancialDataRepository } from '../src/modules/settings/repositories/sqliteFinancialDataRepository';
import { createSqliteAccountRepository } from '../src/modules/accounts/repositories/sqliteAccountRepository';
import { createSqliteTransactionRepository } from '../src/modules/transactions/repositories/sqliteTransactionRepository';
import { createSqliteCreditCardRepository } from '../src/modules/creditCards/repositories/sqliteCreditCardRepository';
import { saveManualTransaction } from '../src/modules/transactions/useCases/saveManualTransaction';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import type { AiCommandPlan } from '../src/modules/transactions/types';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';

beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] }); jest.setSystemTime(FINANCIAL_TEST_DATE); });
afterEach(() => jest.useRealTimers());

// Independent oracle: the base set as rows, written out instead of derived from BASE_CATEGORIES.
const EXPECTED_BASE_ROWS = [
  { id: 'category-debts', name: 'Deudas', type: 'debt', macro_category: 'debts', color: '#c0acff' },
  { id: 'category-entertainment', name: 'Entretenimiento', type: 'expense', macro_category: 'entertainment', color: '#d7b7ff' },
  { id: 'category-food', name: 'Alimentación', type: 'expense', macro_category: 'food', color: '#bbc3ff' },
  { id: 'category-health', name: 'Salud', type: 'expense', macro_category: 'health', color: '#ffb4ab' },
  { id: 'category-housing', name: 'Vivienda', type: 'expense', macro_category: 'housing', color: '#8ea2ff' },
  { id: 'category-income', name: 'Ingresos', type: 'income', macro_category: 'income', color: '#00e475' },
  { id: 'category-investments', name: 'Inversiones', type: 'investment', macro_category: 'investments', color: '#62ff96' },
  { id: 'category-other', name: 'Otros', type: 'expense', macro_category: 'other', color: '#c5c5d9' },
  { id: 'category-transport', name: 'Transporte', type: 'expense', macro_category: 'transport', color: '#cdbdff' },
  { id: 'category-utilities', name: 'Servicios', type: 'expense', macro_category: 'utilities', color: '#8fd8ff' },
];
const BASE_IDS = EXPECTED_BASE_ROWS.map(row => row.id);

/**
 * A brand-new database exactly as openSmartFinDatabase/applySchema builds it (sqliteDatabase.ts): the same
 * statement filter, then the versioned migrations.
 */
async function freshInstall() {
  const sql = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE });
  const skipped = [...SHARED_LOSS_SCHEMA, ...SHARED_EXPENSE_SCHEMA, ...SHARED_EXPENSE_INDEXES, ...SHARED_EXPENSE_TRIGGERS];
  for (const statement of SQLITE_SCHEMA_STATEMENTS) if (!skipped.includes(statement)) sql.native.exec(statement);
  await applyVersionedMigrations(sql.database);
  const categories = createSqliteCategoryRepository(sql.database);
  const integrity = () => ({
    integrity: sql.query('PRAGMA integrity_check;').rows.item(0),
    foreignKeys: sql.query('PRAGMA foreign_key_check;').rows.raw(),
  });
  const ids = (table: string) => sql.query(`SELECT id FROM ${table} ORDER BY id;`).rows.raw().map(row => row.id);
  const categoryRows = () => sql.query('SELECT id, name, type, macro_category, color FROM categories ORDER BY id;').rows.raw();
  return { ...sql, categories, integrity, ids, categoryRows };
}
type Fresh = Awaited<ReturnType<typeof freshInstall>>;
const CLEAN = { integrity: { integrity_check: 'ok' }, foreignKeys: [] };

async function rejection(promise: Promise<unknown>) {
  try { await promise; return undefined; } catch (error) { return (error as Error).message; }
}

async function createAndDelete(f: Fresh) {
  const custom = await createCategory(f.categories, { name: 'Mascotas', type: 'expense', color: '#123456' });
  f.native.prepare(`INSERT INTO transactions (id,account_id,category_id,amount,currency,direction,type,status,date,description,created_at,updated_at)
    VALUES ('tx-pet','bank',?,1000,'COP','outflow','expense','posted','2026-10-11','Concentrado','2026-10-11','2026-10-11');`).run(custom.id);
  const deletion = await rejection(deleteCategory(f.categories, custom.id));
  return { custom, deletion, transactionCategory: f.query("SELECT category_id FROM transactions WHERE id='tx-pet';").rows.item(0)?.category_id };
}

function insertBank(f: Fresh) {
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at)
    VALUES ('bank','Banco','bankAccount','active','COP',1000000,'2026-01-01','2026-01-01');`);
}

async function deleteFinancialData(f: Fresh, id: string) {
  const result = await createSqliteFinancialDataRepository(f.database)
    .deleteFinancialData(id, { workIds: [], backupJobIds: [], snapshotIds: [] });
  expect(result.status).toBe('confirmed');
}

// Promoted acceptance 1 (was test.failing).
test('acceptance: «Otros» exists on a fresh installation once the startup ensures the base set', async () => {
  const f = await freshInstall();
  try {
    expect(f.ids('categories')).toEqual([]);
    expect(await ensureBaseCategories(f.categories)).toEqual(BASE_CATEGORIES.map(category => category.id));
    expect(f.categoryRows()).toEqual(EXPECTED_BASE_ROWS);
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

// Promoted acceptance 2 (was test.failing): no startup ensure, deleteCategory ensures «Otros» itself.
test('acceptance: a custom category can be deleted on a fresh installation, reassigning to «Otros»', async () => {
  const f = await freshInstall();
  try {
    insertBank(f);
    const result = await createAndDelete(f);
    expect(result).toMatchObject({ deletion: undefined, transactionCategory: FALLBACK_CATEGORY_ID });
    expect(f.ids('categories')).toEqual([FALLBACK_CATEGORY_ID]);
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

// Promoted acceptance 3 (was test.failing): the ensure after a confirmed deletion recreates the base set.
test('acceptance: «Otros» is recreated after the financial deletion and category deletion reassigns to it', async () => {
  const f = await freshInstall();
  try {
    await ensureBaseCategories(f.categories);
    await deleteFinancialData(f, '33333333-3333-4333-8333-333333333333');
    expect(f.ids('categories')).toEqual([]);
    await ensureBaseCategories(f.categories);
    expect(f.categoryRows()).toEqual(EXPECTED_BASE_ROWS);
    insertBank(f);
    expect(await createAndDelete(f)).toMatchObject({ deletion: undefined, transactionCategory: FALLBACK_CATEGORY_ID });
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

test('after the financial deletion, deleteCategory works even if the post-deletion ensure did not run', async () => {
  const f = await freshInstall();
  try {
    await ensureBaseCategories(f.categories);
    await deleteFinancialData(f, '22222222-2222-4222-8222-222222222222');
    insertBank(f);
    expect(await createAndDelete(f)).toMatchObject({ deletion: undefined, transactionCategory: FALLBACK_CATEGORY_ID });
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

test('old database with own categories and no «Otros»: only «Otros» is added, own rows stay identical', async () => {
  const f = await freshInstall();
  try {
    f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
      ('category-food','Comida','expense','food','#111111'),
      ('category-expense-mascotas-1','Mascotas','expense','other','#222222');`);
    const before = f.categoryRows();
    expect(await ensureBaseCategories(f.categories)).toEqual([FALLBACK_CATEGORY_ID]);
    expect(f.categoryRows()).toEqual([...before, EXPECTED_BASE_ROWS.find(row => row.id === FALLBACK_CATEGORY_ID)]);
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

test('a renamed and recolored «Otros» is never overwritten', async () => {
  const f = await freshInstall();
  try {
    await ensureBaseCategories(f.categories);
    await updateCategory(f.categories, FALLBACK_CATEGORY_ID, { name: 'Varios', type: 'expense', color: '#abcdef' });
    const before = f.categoryRows();
    expect(before.find(row => row.id === FALLBACK_CATEGORY_ID)).toMatchObject({ name: 'Varios', color: '#abcdef' });
    expect(await ensureBaseCategories(f.categories)).toEqual([]);
    insertBank(f);
    expect(await createAndDelete(f)).toMatchObject({ deletion: undefined, transactionCategory: FALLBACK_CATEGORY_ID });
    expect(f.categoryRows()).toEqual(before);
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

test('base categories the user deleted are not recreated while other categories exist', async () => {
  const f = await freshInstall();
  try {
    await ensureBaseCategories(f.categories);
    await deleteCategory(f.categories, 'category-food');
    expect(await ensureBaseCategories(f.categories)).toEqual([]);
    expect(f.ids('categories')).toEqual(BASE_IDS.filter(id => id !== 'category-food'));
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

test('two runs in a row and two concurrent runs leave the same rows', async () => {
  const sequential = await freshInstall();
  const concurrent = await freshInstall();
  try {
    await ensureBaseCategories(sequential.categories);
    const once = sequential.categoryRows();
    expect(await ensureBaseCategories(sequential.categories)).toEqual([]);
    expect(sequential.categoryRows()).toEqual(once);
    expect(sequential.integrity()).toEqual(CLEAN);

    // Both calls read the empty table before either writes (they interleave at each awaited statement).
    const [first, second] = await Promise.all([ensureBaseCategories(concurrent.categories), ensureBaseCategories(concurrent.categories)]);
    expect(first).toEqual(BASE_CATEGORIES.map(category => category.id));
    expect(second).toEqual(first);
    expect(concurrent.categoryRows()).toEqual(once);
    expect(concurrent.integrity()).toEqual(CLEAN);
  } finally { sequential.native.close(); concurrent.native.close(); }
});

test('a rejected deleteCategory writes nothing, even on a database without «Otros»', async () => {
  const f = await freshInstall();
  try {
    f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
      ('category-debts','Deudas','debt','debts','#c0acff'),
      ('category-expense-mascotas-1','Mascotas','expense','other','#222222');`);
    const revision = () => f.query('SELECT * FROM financial_data_revision;').rows.raw();
    const before = { rows: f.categoryRows(), revision: revision() };
    expect(await rejection(deleteCategory(f.categories, 'category-missing'))).toBe('No se encontro la categoria para eliminar.');
    expect(await rejection(deleteCategory(f.categories, 'category-debts'))).toBe('No se encontro la categoria para eliminar.');
    expect({ rows: f.categoryRows(), revision: revision() }).toEqual(before);
    // The oracle is sensitive: inserting «Otros» does change the tracked revision.
    await ensureBaseCategories(f.categories);
    expect(revision()).not.toEqual(before.revision);
  } finally { f.native.close(); }
});

test('deleteCategory stops before reassigning when ensuring «Otros» fails', async () => {
  const deleteCategoryAndReassign = jest.fn();
  const repository: CategoryManagementRepository = {
    deleteCategoryAndReassign,
    getCategories: async () => [{ id: 'category-pets', name: 'Mascotas', type: 'expense', macroCategory: 'other', color: '#123456' }],
    saveCategories: async () => { throw new Error('disk I/O error'); },
  };
  await expect(deleteCategory(repository, 'category-pets')).rejects.toThrow('disk I/O error');
  expect(deleteCategoryAndReassign).not.toHaveBeenCalled();
});

test('tryEnsureBaseCategories reports a failure instead of throwing, so opening the app goes on', async () => {
  const repository = {
    getCategories: async () => [],
    saveCategories: async () => { throw new Error('database is locked'); },
  };
  await expect(tryEnsureBaseCategories(repository)).resolves.toBe(false);
  const unreadable = { getCategories: async () => { throw new Error('database is locked'); }, saveCategories: jest.fn() };
  await expect(tryEnsureBaseCategories(unreadable)).resolves.toBe(false);
  expect(unreadable.saveCategories).not.toHaveBeenCalled();
  const f = await freshInstall();
  try {
    await expect(tryEnsureBaseCategories(f.categories)).resolves.toBe(true);
    expect(f.ids('categories')).toEqual(BASE_IDS);
  } finally { f.native.close(); }
});

// A seeding that fails halfway must leave the table empty, because the next launch only recreates the
// base set on an empty table. Every write of the seeding, before and after it runs.
test.each(BASE_CATEGORIES.flatMap((category, index) => (['before', 'after'] as const).map(phase => [phase, category.name, index + 1] as const)))(
  'a seeding that fails %s saving «%s» creates nothing, and the next launch creates the whole base set',
  async (phase, _name, write) => {
    const f = await freshInstall();
    try {
      const revision = () => f.query('SELECT * FROM financial_data_revision;').rows.raw();
      const before = revision();
      f.resetTrace();
      f.injectFault({ phase, write });
      await expect(tryEnsureBaseCategories(f.categories)).resolves.toBe(false);
      expect(f.trace.find(entry => entry.outcome.startsWith('injected'))!.values[0]).toBe(BASE_CATEGORIES[write - 1]!.id);
      expect(f.ids('categories')).toEqual([]);
      expect(revision()).toEqual(before);
      await expect(tryEnsureBaseCategories(f.categories)).resolves.toBe(true);
      expect(f.categoryRows()).toEqual(EXPECTED_BASE_ROWS);
      expect(f.integrity()).toEqual(CLEAN);
    } finally { f.native.close(); }
  },
);

// Simulated in Node, not Android evidence: everything was saved, but the COMMIT reports an error. That connection is not used again and the next launch
// finds the whole set. Known limit: the app opens with that connection, so it does not read until it is restarted.
test('a seeding whose COMMIT reports an error after saving closes its connection to new work, and the next launch writes nothing', async () => {
  const f = await freshInstall();
  try {
    const connection = manageSQLiteDatabase({
      ...f.database,
      transaction: async (operation: Parameters<SmartFinSQLiteDatabase['transaction']>[0]) => {
        await f.database.transaction(operation);
        throw new Error('error while trying to commit: lost receipt');
      },
    } as unknown as SmartFinSQLiteDatabase);
    await expect(tryEnsureBaseCategories(createSqliteCategoryRepository(connection))).resolves.toBe(false);
    expect(sqliteConnectionState(connection)?.status).toBe('quarantined');
    await expect(createSqliteCategoryRepository(connection).getCategories()).rejects.toThrow('not usable');
    expect(f.categoryRows()).toEqual(EXPECTED_BASE_ROWS);
    expect(await ensureBaseCategories(f.categories)).toEqual([]);
  } finally { f.native.close(); }
});

// The assistant saves categories inside the transaction of its plan: no second BEGIN, and a later failure reverts them.
test.each([[undefined, 'COMMIT'], ['missing', 'ROLLBACK']])('categories saved by an assistant plan (later failure: %s) end with its single %s', async (missing, end) => {
  const f = await freshInstall();
  try {
    await ensureBaseCategories(f.categories);
    const before = f.categoryRows();
    f.resetTrace();
    const plan = { version: 1, answeredFields: [], summary: 'Crear y editar', actions: [
      { id: 'create', entity: 'category', operation: 'create', fields: { name: 'Mascotas', type: 'expense', color: '#123456' } },
      { id: 'edit', entity: 'category', operation: 'update', targetId: 'category-food', fields: { name: 'Comida' } },
      ...(missing ? [{ id: 'fail', entity: 'category', operation: 'delete', targetId: missing, fields: {} }] : []),
    ] } as unknown as AiCommandPlan;
    const failure = await rejection(executeAiCommandPlan(f.database, 'draft', plan));
    expect(failure === undefined).toBe(missing === undefined);
    expect(f.trace.map(entry => entry.sql.trim().split(/[ ;]/)[0]).filter(word => /^(BEGIN|COMMIT|ROLLBACK)$/.test(word!))).toEqual(['BEGIN', end]);
    // Both writes ran before the end, so the rollback had something to revert.
    expect(f.trace.filter(entry => entry.sql.includes('INTO categories') && entry.executed)).toHaveLength(2);
    if (missing) expect(f.categoryRows()).toEqual(before);
    else expect(f.categoryRows().map(row => row.name)).toEqual(expect.arrayContaining(['Mascotas', 'Comida']));
  } finally { f.native.close(); }
});

// AppNavigator calls this after an Android recovery (open while another owner recovers, and on returning to the app).
test('after a recovery, only completed or cleanupPending ensure the base set again; other statuses write nothing', async () => {
  const f = await freshInstall();
  try {
    await ensureBaseCategories(f.categories);
    await deleteFinancialData(f, '44444444-4444-4444-8444-444444444444');
    for (const status of ['none', 'unknown', 'running']) {
      expect(await ensureBaseCategoriesAfterDeletionRecovery(status, f.categories)).toBe(false);
    }
    expect(f.ids('categories')).toEqual([]);
    expect(await ensureBaseCategoriesAfterDeletionRecovery('cleanupPending', f.categories)).toBe(true);
    expect(f.categoryRows()).toEqual(EXPECTED_BASE_ROWS);
    expect(await ensureBaseCategoriesAfterDeletionRecovery('completed', f.categories)).toBe(true);
    expect(f.categoryRows()).toEqual(EXPECTED_BASE_ROWS);
    expect(f.integrity()).toEqual(CLEAN);
  } finally { f.native.close(); }
});

// Kept from the reproduction (hypothesis discarded in Phase 0): card references are created on demand.
test('an unmatched credit purchase on a fresh installation creates «Tarjeta por clasificar» with valid references', async () => {
  const f = await freshInstall();
  try {
    insertBank(f);
    const accountRepository = createSqliteAccountRepository(f.database);
    await saveManualTransaction({
      accountRepository, transactionRepository: createSqliteTransactionRepository(f.database),
      creditCardRepository: createSqliteCreditCardRepository(f.database), accounts: await accountRepository.getAccounts(),
      amount: 50000, merchantName: 'Compra con tarjeta', operationType: 'Crédito', transactionType: 'expense',
      hasInterestFreeInstallments: false, installmentCountInput: '1', interestFreeInstallmentCountInput: '',
      currentDate: FINANCIAL_TEST_DATE,
    });
    expect(f.ids('accounts')).toEqual(['account-credit-card-unclassified', 'bank']);
    expect(f.query('SELECT account_id FROM transactions;').rows.item(0)).toEqual({ account_id: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID });
    expect(f.integrity().foreignKeys).toEqual([]);
  } finally { f.native.close(); }
});
