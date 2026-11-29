import {
  enablePromise,
  type DatabaseParams,
  type SQLiteDatabase,
} from 'react-native-sqlite-storage';

import { SQLITE_SCHEMA_STATEMENTS } from './sqliteSchema';
import {
  activateDatabaseBinding,
  assertResolutionUsable,
  classifyOpenFailure,
  confirmFreshDatabase,
  isDatabaseBindingCurrent,
  DatabaseResolutionError,
  releaseDatabaseBinding,
  REQUIRED_SMARTFIN_TABLES,
  resolveSmartFinDatabase,
  verifyOpenedDatabase,
} from './databaseLocation';

import { applyVersionedMigrations } from './migrations';
import { SHARED_LOSS_SCHEMA } from '../modules/transactions/database/sharedLossSchema';
import { INSTALLMENT_HISTORY_SCHEMA } from '../modules/creditCards/database/installmentHistorySchema';
import { SHARED_EXPENSE_INDEXES, SHARED_EXPENSE_SCHEMA, SHARED_EXPENSE_TRIGGERS } from '../modules/transactions/database/sharedExpenseSchema';
import {
  withDatabaseMaintenance,
  verifyNativeDatabaseOwner,
  type DatabasePermit,
} from './databaseCoordination';
import {
  borrowSQLiteDatabase,
  discardSQLiteConnection,
  manageSQLiteDatabase,
  sqliteConnectionState,
} from './managedSQLite';
import {
  isDriverReportedOpenFailure,
  openConfirmedSQLiteConnection,
  sqliteLifecycleReceipt,
} from './sqliteLifecycle';

export type SmartFinSQLiteDatabase = SQLiteDatabase;

let databasePromise: Promise<SmartFinSQLiteDatabase> | undefined;
let failedInitialization: SmartFinSQLiteDatabase | undefined;
let promiseRuntimeEnabled = false;
// A failed receipt/check requires restart and explicit review, not automatic reopen.
// C3A r5 (D-5): only an open failure the driver itself reported through its error callback (marked positively by
// sqliteLifecycle) is classified, its binding released and left unlatched. Everything else latches: a connection that was
// opened, a receipt timeout (even if its quarantine failed), a synchronous driver throw or any other rejection.
let openingFailure: { error: unknown } | undefined;

/** C3A r5 (D-5): marks a driver open failure already classified by Kotlin (binding released, nothing opened). */
class DriverOpenRefused extends Error {
  constructor(readonly typed: DatabaseResolutionError) { super(typed.message); this.name = 'DriverOpenRefused'; }
}

async function applySchema(database: SmartFinSQLiteDatabase): Promise<void> {
  for (const statement of SQLITE_SCHEMA_STATEMENTS) {
    if (SHARED_LOSS_SCHEMA.includes(statement)) continue;
    // Migration 5 creates its tables, revision 0 rows and triggers in one transaction.
    if (INSTALLMENT_HISTORY_SCHEMA.includes(statement)) continue;
    // Installed tables acquire their new columns in the versioned migration.
    if ([...SHARED_EXPENSE_SCHEMA, ...SHARED_EXPENSE_INDEXES, ...SHARED_EXPENSE_TRIGGERS].includes(statement)) continue;
    await database.executeSql(statement);
  }

  await applyVersionedMigrations(database);
}

/** Read-only: an existing generation must already show the SmartFin structure; nothing is created or migrated. */
async function assertSmartFinStructure(database: SmartFinSQLiteDatabase): Promise<void> {
  const [found] = await database.executeSql(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${REQUIRED_SMARTFIN_TABLES.map(() => '?').join(',')})`,
    [...REQUIRED_SMARTFIN_TABLES],
  );
  if (found.rows.length !== REQUIRED_SMARTFIN_TABLES.length)
    throw new DatabaseResolutionError('SCHEMA_UNRECOGNIZED', false, true);
}

/** Read-only full integrity check of the confirmed state, required before ANY schema statement or migration may write.
 *  A hot rollback journal was already rolled back by its exclusive owner (native resolution), and SQLite rolls back any
 *  remaining one on the connection's first read (open, structure check or this check), so the check sees committed pages
 *  only. Covers the SQL of SmartFin: what Android's own open does (android_metadata) is outside this guarantee. Same failure
 *  as the post-migration check. */
async function assertIntegrityBeforeWrites(database: SmartFinSQLiteDatabase): Promise<void> {
  const [integrity] = await database.executeSql('PRAGMA integrity_check;');
  if (integrity.rows.length !== 1 || integrity.rows.item(0).integrity_check !== 'ok')
    throw new Error('SQLite recovery state/integrity check failed');
}

export async function openSmartFinDatabase(
  permit?: DatabasePermit,
): Promise<SmartFinSQLiteDatabase> {
  return withDatabaseMaintenance(async owner => {
    await verifyNativeDatabaseOwner(owner);
    if (openingFailure) throw openingFailure.error;
    if (failedInitialization) {
      await discardSQLiteConnection(failedInitialization, owner);
      failedInitialization = undefined;
    }
    if (!promiseRuntimeEnabled) {
      enablePromise(true);
      promiseRuntimeEnabled = true;
    }

    if (databasePromise) {
      const previous = await databasePromise;
      const state = sqliteConnectionState(previous);
      // C3A: a connection of an invalidated generation is closed and never reused.
      const obsolete = state?.binding !== undefined && !isDatabaseBindingCurrent(state.binding);
      if (state?.status !== 'open' || obsolete) {
        if (state?.status !== 'closed')
          await discardSQLiteConnection(previous, owner);
        if (state?.binding) await releaseDatabaseBinding(owner, state.binding);
        databasePromise = undefined;
      }
    }
    if (!databasePromise) {
      // Resolution happens before any driver call; a refusal (pending recovery, lost database, invalid
      // metadata) is thrown as DatabaseResolutionError and no file name is ever guessed or created.
      const resolution = await resolveSmartFinDatabase(owner);
      // C3A r2 (D-2): no driver call happened, so the native binding registered by the resolution is released.
      try { assertResolutionUsable(resolution.binding); }
      catch (error) { await releaseDatabaseBinding(owner, resolution.binding); throw error; }
      // C3A r2 (D-1): an already registered generation is opened WITHOUT create (patched driver); only a verified fresh
      // installation may create the file.
      const openExisting = resolution.binding.managed && !resolution.freshInstall;
      databasePromise = openConfirmedSQLiteConnection({
        location: 'default',
        name: resolution.binding.fileName,
        ...(openExisting ? { smartfinOpenExisting: true } : {}),
      } as DatabaseParams)
        .catch(async (error: unknown) => {
          // C3A r5 (D-5): the driver reported that its native open failed. No connection exists (the driver already
          // dropped its open state), so Kotlin classifies THIS attempt and releases only its binding. The driver text is
          // never interpreted (it is the same generic text for every cause). Anything not reported by the driver's
          // error callback (timeout, synchronous throw, quarantine failure) keeps the restart-required latch below.
          if (!resolution.binding.managed || !isDriverReportedOpenFailure(error)) throw error;
          throw new DriverOpenRefused(await classifyOpenFailure(owner, resolution));
        })
        .then(async database => {
          const managedDatabase = manageSQLiteDatabase(database, resolution.binding);
          try {
            // Initialization uses a borrowed handle, so migration transactions never requeue.
            const owned = borrowSQLiteDatabase(managedDatabase, owner);
            // C3A r2 (D-1): prove the opened file before ANY schema statement or migration: same generation, same
            // physical identity and SmartFin content (Kotlin), and the minimum SmartFin structure (here, read-only).
            await verifyOpenedDatabase(owner, resolution.binding);
            // C3A r5 (D-5): bounded like every driver round trip. A retry right after a reported open failure can meet the
            // driver's dying native runner ("database started" without a database), whose SQL never answers; that must
            // end in the restart-required timeout below, never in an unbounded wait holding the exclusive owner.
            if (openExisting) await sqliteLifecycleReceipt(assertSmartFinStructure(owned), 'structure verification');
            // Damaged pages must be refused before applySchema or a migration writes anything to them. First part of the
            // state verification (same receipt label and failure as the post-migration checks below).
            await sqliteLifecycleReceipt(assertIntegrityBeforeWrites(owned), 'state verification');
            await sqliteLifecycleReceipt(
              (async () => {
                await applySchema(owned);
                const [mode] = await owned.executeSql('PRAGMA foreign_keys;');
                const [fk] = await owned.executeSql(
                  'PRAGMA foreign_key_check;',
                );
                const [integrity] = await owned.executeSql(
                  'PRAGMA integrity_check;',
                );
                const [revision] = await owned.executeSql(
                  'SELECT revision FROM financial_data_revision WHERE id=1;',
                );
                const value: unknown =
                  revision.rows.length === 1
                    ? revision.rows.item(0).revision
                    : undefined;
                if (
                  mode.rows.item(0).foreign_keys !== 1 ||
                  fk.rows.length ||
                  integrity.rows.item(0).integrity_check !== 'ok' ||
                  typeof value !== 'number' ||
                  !Number.isSafeInteger(value) ||
                  value < 0
                )
                  throw new Error(
                    'SQLite recovery state/integrity check failed',
                  );
              })(),
              'state verification',
            );
            // A fresh installation becomes "active" only after schema, migrations and checks passed.
            if (resolution.freshInstall) await confirmFreshDatabase(owner, resolution.binding);
            activateDatabaseBinding(resolution.binding);
            return managedDatabase;
          } catch (error) {
            try {
              await discardSQLiteConnection(managedDatabase, owner);
              await releaseDatabaseBinding(owner, resolution.binding);
            } catch {
              failedInitialization = managedDatabase;
            }
            throw error;
          }
        })
        .catch(error => {
          databasePromise = undefined;
          // Classified before any connection existed: nothing to latch; the typed error is the answer of this call.
          if (error instanceof DriverOpenRefused) throw error.typed;
          openingFailure = { error };
          throw error;
        });
    }

    return databasePromise;
  }, permit);
}

export async function closeSmartFinDatabase(
  permit?: DatabasePermit,
): Promise<void> {
  return withDatabaseMaintenance(async owner => {
    if (openingFailure) throw openingFailure.error;
    if (failedInitialization) {
      await discardSQLiteConnection(failedInitialization, owner);
      failedInitialization = undefined;
    }
    const database = await databasePromise;

    if (!database) {
      return;
    }

    const state = sqliteConnectionState(database);
    if (state?.status !== 'closed')
      await discardSQLiteConnection(database, owner);
    databasePromise = undefined;
    // Native side: no JS connection of this generation remains open (precondition of a future activation).
    if (state?.binding) await releaseDatabaseBinding(owner, state.binding);
  }, permit);
}

export async function getFinancialDataRevision(
  database: SmartFinSQLiteDatabase,
): Promise<number> {
  const [result] = await database.executeSql(
    'SELECT revision FROM financial_data_revision WHERE id = 1;',
  );

  if (result.rows.length === 0) {
    return 0;
  }

  const value: unknown = result.rows.item(0).revision;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
