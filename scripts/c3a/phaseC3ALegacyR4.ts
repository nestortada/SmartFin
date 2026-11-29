// C3A r4 — HARNESS ONLY. Builds a synthetic SmartFin installation as a pre-C3A version left it: the application database
// with the current schema (migration 5, unchanged by C3A) and a real 1a.4B history, and NO resolver metadata.
// It never calls the resolver (resolveSmartFinDatabase / openSmartFinDatabase): the file is opened directly through the
// production driver wrapper (openConfirmedSQLiteConnection, which creates it, as every pre-C3A version did) and managed
// WITHOUT a generation binding. Schema statements and versioned migrations are applied exactly like the Node equivalence
// harness of 1a.4B (same DEFERRED set as production's applySchema). Only synthetic data, synthetic package only.
// Used by the Android harness (copied as ./phaseC3ALegacyR4.ts into the synthetic workspace) and by Node tests.
import { enablePromise } from 'react-native-sqlite-storage';
import type { SmartFinSQLiteDatabase } from '../../src/database/sqliteDatabase';
import { openConfirmedSQLiteConnection } from '../../src/database/sqliteLifecycle';
import { manageSQLiteDatabase } from '../../src/database/managedSQLite';
import { runSharedSQLiteTransaction } from '../../src/database/atomicSQLite';
import { SQLITE_SCHEMA_STATEMENTS } from '../../src/database/sqliteSchema';
import { applyVersionedMigrations } from '../../src/database/migrations';
import { SHARED_LOSS_SCHEMA } from '../../src/modules/transactions/database/sharedLossSchema';
import { INSTALLMENT_HISTORY_SCHEMA } from '../../src/modules/creditCards/database/installmentHistorySchema';
import { SHARED_EXPENSE_INDEXES, SHARED_EXPENSE_SCHEMA, SHARED_EXPENSE_TRIGGERS } from '../../src/modules/transactions/database/sharedExpenseSchema';
import { runPhase1A4BIdempotency } from '../phase1a4b/probes';

type Row = Record<string, unknown>;
export type FinancialDump = Record<string, Row[]>;
const DEFERRED = [...SHARED_LOSS_SCHEMA, ...SHARED_EXPENSE_SCHEMA, ...SHARED_EXPENSE_INDEXES, ...SHARED_EXPENSE_TRIGGERS,
  ...INSTALLMENT_HISTORY_SCHEMA];
const rows = (result: { rows: { length: number; item: (index: number) => unknown } }) =>
  Array.from({ length: result.rows.length }, (_, index) => result.rows.item(index) as Row);

/** Every application table, every row in rowid order (financial rows, revision counter, command receipts, migrations). */
export async function financialDump(database: SmartFinSQLiteDatabase): Promise<FinancialDump> {
  const [tables] = await database.executeSql(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'android_metadata' ORDER BY name");
  const dump: FinancialDump = {};
  for (const { name } of rows(tables) as { name: string }[]) {
    const [result] = await database.executeSql(`SELECT * FROM "${name}" ORDER BY rowid`);
    dump[name] = rows(result);
  }
  return dump;
}

/** Figures the two stages compare explicitly (besides the full dump). */
export function legacySummary(dump: FinancialDump) {
  const count = (table: string) => (dump[table] ?? []).length;
  return {
    tables: Object.keys(dump).length,
    rowCounts: Object.fromEntries(Object.entries(dump).map(([table, list]) => [table, list.length])),
    transactions: count('transactions'), accounts: count('accounts'), installmentPurchases: count('installment_purchases'),
    allocations: count('installment_allocations'), revisions: count('installment_plan_revisions'),
    schemaMigrations: dump.schema_migrations ?? [], financialDataRevision: dump.financial_data_revision ?? [],
    commandIds: (dump.installment_allocations ?? []).map(row => row.command_id ?? null),
  };
}

export const WAL_PENDING_ROWS = ['c3a-wal-1', 'c3a-wal-2'] as const;

/**
 * Stage A. Creates `name` (synthetic package only) without the resolver and fills it with the 1a.4B idempotency history
 * (purchases, extraordinary payments with command_id, allocations, revisions, D6 reversal). With `walPending`, the file is
 * switched to WAL and two more committed transactions stay in the -wal file: the connection is NOT closed, as when an
 * earlier version is terminated abruptly. Otherwise the connection is closed (closed, consistent file).
 */
export async function buildLegacyInstallation(options: { name: string; walPending: boolean }) {
  enablePromise(true);
  const raw = await openConfirmedSQLiteConnection({ name: options.name, location: 'default' });
  const database = manageSQLiteDatabase(raw); // no DatabaseBinding: not a resolved generation
  await database.executeSql('PRAGMA foreign_keys = ON;');
  for (const statement of SQLITE_SCHEMA_STATEMENTS) if (!DEFERRED.includes(statement)) await database.executeSql(statement);
  await applyVersionedMigrations(database);
  // Writes counted by SQLite itself (total_changes of this connection), on Node and on Android alike.
  const totalChanges = async () => Number(rows((await database.executeSql('SELECT total_changes() AS n'))[0])[0]?.n ?? 0);
  const history = await runPhase1A4BIdempotency(database, async run => { const before = await totalChanges(); await run(); return (await totalChanges()) - before; });
  let journalMode: unknown = null;
  if (options.walPending) {
    const [mode] = await database.executeSql('PRAGMA journal_mode=WAL;');
    journalMode = rows(mode)[0]?.journal_mode ?? null;
    for (const id of WAL_PENDING_ROWS)
      await runSharedSQLiteTransaction(database, scope => scope.executeSql(
        "INSERT INTO accounts(id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES (?,?,'bankAccount','active','COP',12345,'2026-10-18','2026-10-18')",
        [id, 'WAL synthetic ' + id]));
  }
  const dump = await financialDump(database);
  if (!options.walPending) await database.close();
  return { history, dump, summary: legacySummary(dump), journalMode, database, closed: !options.walPending };
}

/** JSON with sorted keys: comparison independent of the driver's column order. */
export function canonical(value: unknown): string {
  return JSON.stringify(value && typeof value === 'object'
    ? Array.isArray(value) ? value.map(item => JSON.parse(canonical(item)))
      : Object.fromEntries(Object.keys(value as Row).sort().map(key => [key, JSON.parse(canonical((value as Row)[key]))]))
    : value);
}
