// Attempt 6 (from ../attempt5/phaseIntegrityHarness.js; owner authorization of 2026-11-28): fixes the attempt 5 scope defect
// (stateAfter/journalAfter were block-scoped and undefined where stage A saved its manifest: intento5-diagnostico.md); the
// stage A manifest is built from real complete snapshots (requireSnapshots), validated in its persisted form, read back, and
// consumed by stage B through the same validator (validateStageAManifest). Oracle conditions and timeouts unchanged.
// Attempt 5 (from ../attempt4/phaseIntegrityHarness.js; owner authorization of 2026-11-22): only the oracle of phaseint-lock
// changes (lockOracle: a controlled receipt timeout is accepted ONLY with all the isolation, no-write, quarantine, release
// and late-callback conditions; the explicit BUSY/LOCKED refusal stays a valid alternative with the guarantees that apply),
// and a two-process recovery campaign is added (phaseint-quarantine-stage, then the runner stops the synthetic process,
// then phaseint-quarantine-recovery in a NEW process, data preserved). Every other campaign is unchanged.
// Synthetic APK only (com.smartfin.snapshot5b2.tests). Integrity before migrations r1: the REAL production open path
// (sqliteDatabase.ts openSmartFinDatabase: resolver, patched driver, verifyOpenedDatabase, structure check, the new
// pre-migration PRAGMA integrity_check, applySchema, migrations, post checks) on the real Android driver.
// Evidence of "no write" never rests on a file hash alone:
// - SQL trace: every statement production sends to the driver connection (executeSql and transaction statements), taken by
//   wrapping the connection object the driver hands to production (harness only, production code unchanged);
// - logical native dump (PhaseC3AControl.logicalDump: Android SQLite OPEN_READONLY + NO_LOCALIZED_COLLATORS + KEEP_FILE):
//   every table except android_metadata, financial tables verbatim, schema objects, schema_migrations;
// - android_metadata and the file SHA-256 are reported apart, as effects of Android's own open, never as SmartFin writes.
// Campaigns (one process each unless noted; a refused open latches the process by design, so each refusal has its own):
// - phaseint-healthy: up-to-date, migration 4 pending, migration 5 pending, reopen (A).
// - phaseint-damaged-{index,table}-{pending,current}: real page corruption, refused before applySchema (B).
// - phaseint-hotjournal-stage / -verify (PreserveData): migration-like transaction killed for real (C).
// - phaseint-wal-healthy, -wal-damaged, -concurrent, -concurrent-damaged, -generation, -lost, -readonly, -lock, -iofault,
//   -migration-interrupted / -migration-resume (PreserveData) (D).
// - phaseint-perf-<n>-stage and phaseint-perf-<n>-cold-<k> (PreserveData): timings per step, warm and cold (new process).
import {NativeModules} from 'react-native';
import {openSmartFinDatabase, closeSmartFinDatabase} from './src/database/sqliteDatabase';
import {borrowSQLiteDatabase} from './src/database/managedSQLite';
import {withDatabaseMaintenance} from './src/database/databaseCoordination';
import {DatabaseResolutionError} from './src/database/databaseLocation';
import {buildOriginalInstallmentRevision} from './src/modules/creditCards/database/originalInstallmentRevisions';
import {representativeSeedStatements} from './representativeHistory';

const c3a = NativeModules.PhaseC3AControl;
const sqliteDriver = require('react-native-sqlite-storage');
const INTEGRITY = 'PRAGMA integrity_check';
const FIRST_SCHEMA = 'PRAGMA foreign_keys = ON';
const MIGRATIONS_START = 'CREATE TABLE IF NOT EXISTS schema_migrations';
const INTEGRITY_FAILURE = 'SQLite recovery state/integrity check failed';
const FINANCIAL = ['accounts', 'transactions', 'installment_purchases', 'financial_data_revision'];
const PERF_SIZES = [1000, 10000, 100000];
const COLD_RUNS = 3;
export const PHASE_INTEGRITY_CAMPAIGNS = ['phaseint-healthy',
  'phaseint-damaged-index-pending', 'phaseint-damaged-index-current', 'phaseint-damaged-table-pending', 'phaseint-damaged-table-current',
  'phaseint-hotjournal-stage', 'phaseint-hotjournal-verify', 'phaseint-wal-healthy', 'phaseint-wal-damaged', 'phaseint-concurrent',
  'phaseint-concurrent-damaged', 'phaseint-generation', 'phaseint-lost', 'phaseint-readonly', 'phaseint-lock', 'phaseint-iofault',
  'phaseint-migration-interrupted', 'phaseint-migration-resume', 'phaseint-quarantine-stage', 'phaseint-quarantine-recovery',
  ...PERF_SIZES.flatMap(n => ['phaseint-perf-' + n + '-stage', ...Array.from({length: COLD_RUNS}, (_, k) => 'phaseint-perf-' + n + '-cold-' + (k + 1))])];

// Attempt 5: exact production texts (sqliteLifecycle.ts receipt label 'state verification'; SmartFinDatabaseCoordinator.kt).
// Never a /timeout/ pattern: any other timeout (opening, structure verification, permission acquisition) is not accepted.
const STATE_RECEIPT_TIMEOUT = 'SQLite state verification receipt timed out';
const QUARANTINED = 'Database lifecycle quarantined; restart process';
const RECEIPT_MS = 10000; // SQLITE_LIFECYCLE_TIMEOUT_MS of production, unchanged; only read here
const PROMPT_MS = 1000; // a refusal "at once": attempt 4 answered in 2.5 ms
// The explicit SQLite refusal (alternative outcome): anchored SQLite texts and result codes only (SQLITE_BUSY = 5,
// SQLITE_LOCKED = 6), never any message that merely contains "lock" (test-reviewer M1).
const SQLITE_BUSY_OR_LOCKED = /\b(SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked)\b|\bcode [56]\b/i;
// Tables of a fully migrated SmartFin base (production schema, migrations 1-5) as PhaseC3AControl.logicalDump counts them
// (every table but android_metadata and sqlite_*): 43. Migration 4 pending = the same set without shared_loss_events (42),
// the table migration 4 creates. Verified in Node with the production schema before attempt 5 (intento5 README).
const FULL_TABLES = ['account_balance_history', 'accounts', 'ai_command_drafts', 'amortization_schedule_items', 'app_settings', 'backup_records',
  'budgets', 'cash_flow_events', 'categories', 'credit_card_billing_rules', 'credit_card_profiles', 'credit_card_statements', 'envelope_movements',
  'envelopes', 'financial_data_revision', 'financial_goals', 'financial_health_scores', 'installment_allocations', 'installment_first_cycles',
  'installment_plan_revisions', 'installment_purchases', 'investment_assets', 'loans', 'merchant_mappings', 'raw_financial_messages',
  'receipt_attachments', 'recurring_subscriptions', 'schema_migrations', 'shared_allocations', 'shared_commands', 'shared_contacts',
  'shared_expenses', 'shared_loss_events', 'shared_receipts', 'shared_returns', 'smart_alerts', 'subcategories', 'subscription_occurrences',
  'subscription_reminders', 'tax_tags', 'transaction_splits', 'transaction_tax_tags', 'transactions'];
const PENDING4_TABLES = FULL_TABLES.filter(name => name !== 'shared_loss_events');
const MIGRATION4_INDEXES = ['idx_shared_loss_participation', 'idx_shared_loss_receipt', 'idx_shared_loss_date', 'idx_shared_loss_related', 'idx_shared_loss_reversal'];
const check = (condition, message) => { if (!condition) throw Error(message); };
const canonical = value => JSON.stringify(value && typeof value === 'object'
  ? Array.isArray(value) ? value.map(v => JSON.parse(canonical(v)))
    : Object.fromEntries(Object.keys(value).sort().map(k => [k, JSON.parse(canonical(value[k]))])) : value);
const now = () => global.performance.now();
const isWrite = sql => /^\s*(CREATE|INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP|BEGIN|COMMIT|VACUUM|REINDEX)\b|^\s*PRAGMA\s+\w+\s*=/i.test(sql);
const head = sql => String(sql).trim().replace(/\s+/g, ' ').slice(0, 90);

// ─── Trace and fault points on the connection production receives from the driver (harness only) ────────────────
const trace = {statements: [], transactions: [], openStartedAt: null, faults: {}, native: [], observe: false, fileStates: [], diagnose: false};
// Attempt 4: structured diagnosis events, phaseint-lock only (trace.diagnose). Monotonic time (performance.now, ms) and wall
// time; every event is written to logcat at once (PHASEINT_EVENT), so the timeline survives a hang or a process death, and it
// also travels in captureError when the case fails. An event only states what JavaScript observed at that boundary: a
// "sql-send-to-driver" means JS called the driver, never that SQLite received the statement (dumpsys dbinfo shows that).
const diag = [];
function ev(event, detail) {
  if (!trace.diagnose) return;
  const e = {seq: diag.length + 1, stage: trace.stage, event, t: Number(now().toFixed(3)), wall: Date.now(), ...(detail === undefined ? {} : {detail})};
  diag.push(e);
  console.log('PHASEINT_EVENT:' + JSON.stringify(e));
}
function resetTrace() { trace.statements = []; trace.transactions = []; trace.native = []; trace.faults = {}; trace.fileStates = []; }
// Attempt 3: journal observation (WAL campaign only). PhaseC3AControl.fileState reads the file header and the side files
// without opening SQLite; each record carries how many SmartFin statements had been sent at that moment.
// An observation failure is recorded ({at, error}) and never rejects a promise production is waiting on; the missing state
// then fails the WAL campaign ("Journal observation incomplete"). The SHA-256 is read only when no connection is open.
async function observeFile(at, withSha = false) {
  if (!trace.observe) return;
  try { trace.fileStates.push({at, statementsSent: trace.statements.length, ...JSON.parse(await c3a.fileState(withSha))}); }
  catch (failure) { trace.fileStates.push({at, error: String(failure && failure.message || failure)}); }
}
function instrument(db) {
  if (!db || db.__phaseIntegrity) return db;
  db.__phaseIntegrity = true;
  const rawExecute = db.executeSql.bind(db);
  // Attempt 2: EXACTLY the arguments the caller passed are forwarded. The driver's promise runtime appends its own
  // callbacks after them (sqlite.js createPromiseRuntime: originalFn.call(this, ...args, success, error)); attempt 1 passed
  // explicit undefined callbacks, which pushed the runtime's callbacks out of the signature (the promise never settled).
  db.executeSql = (...args) => {
    const sql = args[0];
    const entry = {sql: head(sql), kind: 'executeSql', t0: now(), t1: null, ok: null};
    trace.statements.push(entry);
    const finish = (ok, failure) => {
      entry.t1 = now(); entry.ok = ok;
      if (failure !== undefined) entry.error = String(failure && failure.message || failure);
      ev(ok ? 'sql-callback-ok' : 'sql-callback-error', {sql: entry.sql, ms: Number((entry.t1 - entry.t0).toFixed(3)), ...(entry.error ? {error: entry.error} : {})});
    };
    const fault = trace.faults.executeSql && String(sql).startsWith(trace.faults.executeSql.sql) && !trace.faults.executeSql.used ? trace.faults.executeSql : null;
    if (fault) {
      fault.used = true;
      if (fault.action === 'reject') { entry.injected = 'reject'; finish(false, 'phaseint injected I/O failure at the driver boundary'); return Promise.reject(new Error('phaseint injected I/O failure at the driver boundary')); }
      if (fault.action === 'lock') {
        entry.injected = 'exclusive-lock-before';
        ev('lock-acquire-start', {beforeSql: entry.sql});
        return c3a.holdExclusiveLock().then(held => {
          ev('lock-acquire-confirmed', {held, ms: Number((now() - entry.t0).toFixed(3))});
          ev('sql-send-to-driver', {sql: entry.sql});
          return rawExecute(...args);
        }, failure => { ev('lock-acquire-error', {error: String(failure && failure.message || failure)}); throw failure; })
          .then(result => { finish(true); return result; }, failure => { finish(false, failure); throw failure; });
      }
    }
    ev('sql-send-to-driver', {sql: entry.sql});
    const firstIntegrity = trace.observe && String(sql).startsWith(INTEGRITY) && !trace.statements.slice(0, -1).some(e => e.sql.startsWith(INTEGRITY));
    return Promise.resolve(rawExecute(...args)).then(async result => { finish(true); if (firstIntegrity) await observeFile('after-pre-check'); return result; },
      failure => { finish(false, failure); throw failure; });
  };
  for (const method of ['transaction', 'readTransaction']) {
    const raw = db[method].bind(db);
    db[method] = (operation, ...rest) => {
      const tx = {method, t0: now(), t1: null, ok: null};
      trace.transactions.push(tx);
      // Same arguments as the caller passed (production: promise runtime, operation only); timing from the returned promise.
      const result = raw(transaction => {
        const rawTx = transaction.executeSql.bind(transaction);
        // Attempt 2: the transaction statements keep the caller's arguments and callbacks untouched (their error semantics
        // come from the driver's promise runtime); only the text is recorded, so their individual end time is not measured.
        transaction.executeSql = (sql, ...rest) => {
          const entry = {sql: head(sql), kind: 'transaction', t0: now(), t1: null, ok: null};
          trace.statements.push(entry);
          let text = sql;
          const fault = trace.faults.transaction;
          if (fault && !fault.used && String(sql).startsWith(fault.sql)) {
            // A REAL driver failure inside the transaction: the statement is replaced by one SQLite rejects.
            fault.used = true; entry.injected = 'driver-error'; text = 'SELECT phaseint_injected_failure()';
          }
          return rawTx(text, ...rest);
        };
        return operation(transaction);
      }, ...rest);
      if (result && typeof result.then === 'function')
        return result.then(async value => { tx.t1 = now(); tx.ok = true; await observeFile('after-migration-transaction'); return value; },
          failure => { tx.t1 = now(); tx.ok = false; throw failure; });
      return result;
    };
  }
  // Attempt 4: production's close of this connection (discard after a failure) is visible while diagnosing.
  const rawClose = db.close.bind(db);
  db.close = (...args) => {
    if (!trace.diagnose) return rawClose(...args);
    ev('driver-close-call');
    return Promise.resolve(rawClose(...args)).then(value => { ev('driver-close-resolved'); return value; },
      failure => { ev('driver-close-rejected', {error: String(failure && failure.message || failure)}); throw failure; });
  };
  return db;
}
let installed = false;
function installTrace() {
  if (installed) return;
  installed = true;
  const previous = sqliteDriver.openDatabase;
  sqliteDriver.openDatabase = function phaseIntegrityOpenDatabase(params, success, error) {
    trace.native.push({event: 'driver-open', name: params && params.name, openExisting: !!(params && params.smartfinOpenExisting), t: now()});
    // Attempt 3: with observation on, the connection reaches production only after the file state right after Android's
    // open has been recorded (no SmartFin statement can have run on it yet).
    const ok = typeof success === 'function'
      ? db => {
        ev('driver-open-success');
        return trace.observe ? observeFile('after-android-open').then(() => success(instrument(db))) : success(instrument(db));
      }
      : success;
    ev('driver-open-call', {name: params && params.name, openExisting: !!(params && params.smartfinOpenExisting)});
    // Attempt 4: the driver's error callback is only wrapped while diagnosing; the same error object reaches production.
    const fail = trace.diagnose && typeof error === 'function'
      ? failure => { ev('driver-open-error', {error: String(failure && failure.message || failure)}); return error(failure); }
      : error;
    return previous.call(sqliteDriver, params, ok, fail);
  };
  const life = NativeModules.SmartFinDatabaseLifecycle;
  // Attempt 4: every native lifecycle call (coordinator permit, resolution, verification, binding, quarantine) is timed
  // while diagnosing. Outside diagnosis the methods new to attempt 4 are called directly (no added promise chain) and
  // resolveDatabase / verifyOpenedDatabase keep the attempt 3 timing and observation.
  const ATTEMPT3_WRAPPED = ['resolveDatabase', 'verifyOpenedDatabase'];
  for (const method of ['acquire', 'checkOwner', 'release', 'resolveDatabase', 'verifyOpenedDatabase', 'releaseDatabaseBinding',
    'classifyOpenFailure', 'quarantine', 'discard', 'confirmFreshInstall']) {
    try {
      const raw = life[method];
      if (typeof raw !== 'function') { trace.native.push({event: method + '-absent'}); continue; }
      life[method] = (...args) => {
        if (!trace.diagnose && !ATTEMPT3_WRAPPED.includes(method)) return raw(...args);
        const t0 = now();
        ev('native-' + method + '-call');
        const result = raw(...args);
        if (!result || typeof result.then !== 'function') { ev('native-' + method + '-returned'); return result; }
        let chained = result.then(value => { ev('native-' + method + '-resolved', {ms: Number((now() - t0).toFixed(3))}); return value; },
          failure => { ev('native-' + method + '-rejected', {ms: Number((now() - t0).toFixed(3)), error: String(failure && failure.message || failure)}); throw failure; });
        if (method === 'resolveDatabase' || method === 'verifyOpenedDatabase') chained = chained.finally(() => trace.native.push({event: method, t0, t1: now()}));
        // Attempt 3: with observation on, the state right after SmartFin's native resolution (before the driver open).
        if (method === 'resolveDatabase') chained = chained.then(async answer => { await observeFile('after-resolve'); return answer; });
        return chained;
      };
    } catch (failure) { trace.native.push({event: method + '-not-wrapped', error: String(failure)}); }
  }
  // Attempt 4: the driver's native bridge (lib/sqlite.core.js plugin.exec looks NativeModules.SQLite[method] up on every
  // call): when the batch is handed to the native module and when its callback returns, while diagnosing only.
  const bridge = NativeModules.SQLite;
  for (const method of ['executeSqlBatch', 'backgroundExecuteSqlBatch']) {
    try {
      const raw = bridge && bridge[method];
      if (typeof raw !== 'function') { trace.native.push({event: 'bridge-' + method + '-absent'}); continue; }
      bridge[method] = (options, success, error) => {
        if (!trace.diagnose) return raw(options, success, error);
        const t0 = now();
        const sqls = ((options && options.executes) || []).map(item => head(item && item.sql));
        ev('bridge-' + method + '-call', {sqls});
        return raw(options,
          (...values) => { ev('bridge-' + method + '-callback-ok', {sqls, ms: Number((now() - t0).toFixed(3))}); return success && success(...values); },
          (...values) => { ev('bridge-' + method + '-callback-error', {sqls, ms: Number((now() - t0).toFixed(3)), error: String(values[0] && values[0].message || values[0])}); return error && error(...values); });
      };
    } catch (failure) { trace.native.push({event: 'bridge-' + method + '-not-wrapped', error: String(failure)}); }
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────────────────────────────────────
const dump = async () => JSON.parse(await c3a.logicalDump());
const state = async () => JSON.parse(await c3a.inspect());
const nativeIntegrity = async () => JSON.parse(await c3a.nativeIntegrity()).map(row => row.integrity_check);
async function owned(operation) {
  return withDatabaseMaintenance(async permit => operation(borrowSQLiteDatabase(await openSmartFinDatabase(permit), permit), permit));
}
async function refusal(operation) {
  try { await operation(); } catch (error) { return error; }
  throw Error('Operation was accepted');
}
/** Times the production open; returns the trace of THIS open. */
async function timedOpen() {
  resetTrace();
  const t0 = now();
  let error = null;
  try { await openSmartFinDatabase(); } catch (failure) { error = failure; }
  const t1 = now();
  return {t0, t1, totalMs: t1 - t0, error, statements: trace.statements.slice(), transactions: trace.transactions.slice(), native: trace.native.slice()};
}
function phases(open) {
  const s = open.statements;
  const integrity = s.filter(e => e.sql.startsWith(INTEGRITY));
  const migrationsStart = s.find(e => e.sql.startsWith(MIGRATIONS_START));
  const migrationTx = open.transactions.find(tx => migrationsStart && tx.t0 >= migrationsStart.t0);
  const native = name => open.native.filter(e => e.event === name).map(e => e.t1 - e.t0);
  const firstIntegrity = integrity[0];
  return {
    inspectionMs: firstIntegrity ? firstIntegrity.t0 - open.t0 : null,
    resolveDatabaseMs: native('resolveDatabase')[0] ?? null,
    verifyOpenedMs: native('verifyOpenedDatabase')[0] ?? null,
    integrity1Ms: firstIntegrity && firstIntegrity.t1 !== null ? firstIntegrity.t1 - firstIntegrity.t0 : null,
    applySchemaMs: firstIntegrity && migrationsStart ? migrationsStart.t0 - firstIntegrity.t1 : null,
    migrationsMs: migrationsStart && migrationTx && migrationTx.t1 !== null ? migrationTx.t1 - migrationsStart.t0 : null,
    integrity2Ms: integrity[1] && integrity[1].t1 !== null ? integrity[1].t1 - integrity[1].t0 : null,
    totalMs: open.totalMs,
  };
}
/** Statements production sent before the first integrity check, and whether any is a write. */
function orderEvidence(open) {
  const at = open.statements.findIndex(e => e.sql.startsWith(INTEGRITY));
  const before = at < 0 ? open.statements : open.statements.slice(0, at);
  return {integrityAt: at, before: before.map(e => e.sql), writesBefore: before.filter(e => isWrite(e.sql)).map(e => e.sql)};
}
const writes = open => open.statements.filter(e => isWrite(e.sql)).map(e => e.sql);
const migrationInserts = (open, version) => open.statements.filter(e => e.sql.startsWith('INSERT INTO schema_migrations VALUES (' + version)).length;
const versions = d => (d.verbatim.schema_migrations || []).map(row => row.version).sort((a, b) => a - b);
const hasObject = (d, name) => d.schema.some(row => row.name === name);
function sameFinancial(a, b) {
  for (const table of FINANCIAL) check(canonical(a.verbatim[table]) === canonical(b.verbatim[table]), 'Financial rows differ: ' + table);
}
/** Logical equality except the tables a migration legitimately adds or records. */
function sameExcept(a, b, allowed) {
  const names = [...new Set([...Object.keys(a.tables), ...Object.keys(b.tables)])].filter(name => !allowed.includes(name));
  const different = names.filter(name => a.tables[name] !== b.tables[name]);
  check(different.length === 0, 'Tables differ: ' + different.join(', '));
}
function androidEffects(before, after) {
  return {androidMetadataBefore: before.androidMetadata, androidMetadataAfter: after.androidMetadata,
    androidMetadataChanged: canonical(before.androidMetadata) !== canonical(after.androidMetadata),
    databaseSha256Before: before.databaseSha256, databaseSha256After: after.databaseSha256,
    databaseSha256Changed: before.databaseSha256 !== after.databaseSha256};
}
function compact(open) {
  return {totalMs: open.totalMs, error: open.error ? String(open.error.message || open.error) : null, errorCode: open.error && open.error.code,
    statements: open.statements.map(e => ({sql: e.sql, kind: e.kind, ms: e.t1 === null ? null : Number((e.t1 - e.t0).toFixed(2)), ok: e.ok,
      ...(e.injected ? {injected: e.injected} : {}), ...(e.error ? {error: e.error} : {})})),
    transactions: open.transactions.map(tx => ({method: tx.method, ms: tx.t1 === null ? null : Number((tx.t1 - tx.t0).toFixed(2)), ok: tx.ok})),
    native: open.native.map(e => ({event: e.event, ...(e.t1 !== undefined ? {ms: Number((e.t1 - e.t0).toFixed(2))} : {}), ...(e.error ? {error: e.error} : {})})),
    phases: phases(open)};
}

// ─── Synthetic arrangements through production connections ───────────────────────────────────────────────────
async function makeMigration4Pending() {
  await owned(async db => {
    await db.executeSql('DROP TABLE shared_loss_events');
    await db.executeSql('DELETE FROM schema_migrations WHERE version = 4');
  });
}
async function makeMigration5Pending() {
  const tables = ['installment_allocations', 'installment_plan_revisions', 'credit_card_billing_rules', 'installment_first_cycles'];
  await owned(async db => {
    const [rows] = await db.executeSql(`SELECT name FROM sqlite_master WHERE type='trigger' AND (${tables.map(t => `sql LIKE '%${t}%'`).join(' OR ')})`);
    for (let i = 0; i < rows.rows.length; i++) await db.executeSql(`DROP TRIGGER "${rows.rows.item(i).name}"`);
    for (const table of tables) await db.executeSql('DROP TABLE ' + table);
    await db.executeSql('DELETE FROM schema_migrations WHERE version = 5');
  });
}
async function pageOf(object) {
  return owned(async db => {
    const [root] = await db.executeSql('SELECT rootpage FROM sqlite_master WHERE name = ?', [object]);
    const [size] = await db.executeSql('PRAGMA page_size');
    return {rootPage: root.rows.item(0).rootpage, pageSize: size.rows.item(0).page_size};
  });
}
async function freshSeeded(d) {
  await c3a.arrange('reset');
  await d.seed();
}

// ─── A: healthy databases ────────────────────────────────────────────────────────────────────────────────────
async function expectHealthyOpen(open, label) {
  check(!open.error, label + ': open refused: ' + String(open.error));
  const order = orderEvidence(open);
  check(order.integrityAt >= 0 && order.writesBefore.length === 0, label + ': a write preceded the integrity check: ' + order.writesBefore);
  const integrity = open.statements.filter(e => e.sql.startsWith(INTEGRITY));
  check(integrity.length === 2 && integrity.every(e => e.ok === true), label + ': expected two successful integrity checks');
  check(open.statements[order.integrityAt + 1] && open.statements[order.integrityAt + 1].sql.startsWith(FIRST_SCHEMA), label + ': applySchema did not follow the check');
  return order;
}
async function runHealthy(d) {
  await d.record('A1-up-to-date', async () => {
    await freshSeeded(d); await closeSmartFinDatabase();
    const before = await dump();
    const open = await timedOpen();
    await expectHealthyOpen(open, 'A1');
    check([4, 5].every(v => migrationInserts(open, v) === 0), 'A1: a migration ran again');
    await closeSmartFinDatabase();
    const after = await dump();
    sameExcept(before, after, []); sameFinancial(before, after);
    check(canonical(versions(after)) === canonical([1, 2, 3, 4, 5]), 'A1: versions');
    return {open: compact(open), versions: versions(after), android: androidEffects(before, after), integrity: await nativeIntegrity()};
  });
  await d.record('A2-migration-4-pending', async () => {
    await makeMigration4Pending(); await closeSmartFinDatabase();
    const before = await dump();
    check(!hasObject(before, 'shared_loss_events') && canonical(versions(before)) === canonical([1, 2, 3, 5]), 'A2: not pending');
    const open = await timedOpen();
    await expectHealthyOpen(open, 'A2');
    check(migrationInserts(open, 4) === 1 && migrationInserts(open, 5) === 0, 'A2: migration 4 not applied exactly once');
    await closeSmartFinDatabase();
    const after = await dump();
    sameExcept(before, after, ['schema_migrations', 'shared_loss_events']); sameFinancial(before, after);
    check(canonical(versions(after)) === canonical([1, 2, 3, 4, 5]) && hasObject(after, 'shared_loss_events') &&
      after.rowCounts.shared_loss_events === 0, 'A2: migration 4 result');
    for (const index of ['idx_shared_loss_participation', 'idx_shared_loss_receipt', 'idx_shared_loss_date', 'idx_shared_loss_related', 'idx_shared_loss_reversal'])
      check(hasObject(after, index), 'A2: missing ' + index);
    const reopen = await timedOpen();
    await expectHealthyOpen(reopen, 'A2 reopen');
    check(migrationInserts(reopen, 4) === 0, 'A2: migration repeated on reopen');
    await closeSmartFinDatabase();
    const again = await dump();
    sameExcept(after, again, []);
    return {open: compact(open), reopen: compact(reopen), versionsBefore: versions(before), versionsAfter: versions(after), android: androidEffects(before, again)};
  });
  await d.record('A3-migration-5-pending', async () => {
    await makeMigration5Pending(); await closeSmartFinDatabase();
    const before = await dump();
    check(!hasObject(before, 'installment_plan_revisions') && canonical(versions(before)) === canonical([1, 2, 3, 4]), 'A3: not pending');
    const purchases = before.verbatim.installment_purchases;
    check(purchases.length > 0, 'A3: no installment purchases');
    const open = await timedOpen();
    await expectHealthyOpen(open, 'A3');
    check(migrationInserts(open, 5) === 1, 'A3: migration 5 not applied exactly once');
    await closeSmartFinDatabase();
    const after = await dump();
    sameExcept(before, after, ['schema_migrations', 'installment_allocations', 'installment_plan_revisions', 'credit_card_billing_rules', 'installment_first_cycles']);
    sameFinancial(before, after);
    const expected = purchases.map(row => buildOriginalInstallmentRevision(row)).map(r => ({installment_purchase_id: r.installmentPurchaseId,
      revision_number: 0, source: 'original', remaining_principal_cents: r.remainingPrincipalCents, installment_amount_cents: r.installmentAmountCents}));
    const actual = after.verbatim.installment_plan_revisions.map(r => ({installment_purchase_id: r.installment_purchase_id, revision_number: r.revision_number,
      source: r.source, remaining_principal_cents: r.remaining_principal_cents, installment_amount_cents: r.installment_amount_cents}));
    check(canonical(actual) === canonical(expected), 'A3: original revisions differ: ' + JSON.stringify(actual) + ' vs ' + JSON.stringify(expected));
    check(canonical(versions(after)) === canonical([1, 2, 3, 4, 5]), 'A3: versions');
    const reopen = await timedOpen();
    await expectHealthyOpen(reopen, 'A3 reopen');
    check(migrationInserts(reopen, 5) === 0, 'A3: migration repeated on reopen');
    await closeSmartFinDatabase();
    sameExcept(after, await dump(), []);
    return {open: compact(open), reopen: compact(reopen), revisions: actual, android: androidEffects(before, after)};
  });
}

// ─── B: damaged databases (one refusal per process) ──────────────────────────────────────────────────────────
const DAMAGE = {index: 'idx_transactions_account_id', table: 'accounts'};
async function runDamaged(d, kind, pending, {wal = false} = {}) {
  await d.record(`B-${kind}-${pending ? 'pending' : 'current'}${wal ? '-wal' : ''}`, async () => {
    await freshSeeded(d);
    if (wal) await owned(db => db.executeSql('PRAGMA journal_mode=WAL'));
    if (pending) await makeMigration4Pending();
    const page = await pageOf(DAMAGE[kind]);
    await closeSmartFinDatabase();
    const clean = await dump();
    const corruption = JSON.parse(await c3a.corruptPage(kind, page.rootPage, page.pageSize));
    const integrityBefore = await nativeIntegrity();
    check(canonical(integrityBefore) !== canonical(['ok']), 'Corruption not detected by SQLite: ' + integrityBefore);
    const before = await dump(); // still readable: the corruption is not superficial
    sameExcept(clean, before, []);
    const stateBefore = await state();
    const open = await timedOpen();
    check(open.error && String(open.error.message) === INTEGRITY_FAILURE, 'Expected the integrity refusal, got ' + String(open.error));
    const order = orderEvidence(open);
    check(order.integrityAt >= 0 && order.writesBefore.length === 0 && writes(open).length === 0, 'A write was sent: ' + writes(open));
    check(!open.statements.some(e => e.sql.startsWith(FIRST_SCHEMA)) && open.transactions.length === 0, 'applySchema or a migration started');
    check(migrationInserts(open, 4) === 0 && migrationInserts(open, 5) === 0, 'A migration ran');
    const second = await refusal(() => openSmartFinDatabase());
    check(second === open.error || String(second) === String(open.error), 'Restart-required latch missing');
    const after = await dump();
    sameExcept(before, after, []); sameFinancial(before, after);
    check(canonical(versions(after)) === canonical(versions(before)) && hasObject(after, 'shared_loss_events') === hasObject(before, 'shared_loss_events'),
      'Migrations or tables changed');
    check(canonical(after.schema) === canonical(before.schema), 'Schema objects changed');
    const stateAfter = await state();
    check(stateAfter.files.includes('phase5b2_synthetic.db') && stateAfter.identity === stateBefore.identity, 'The database was removed or replaced');
    check(canonical(stateAfter.metadata) === canonical(stateBefore.metadata) && stateAfter.jsBinding === null, 'Metadata changed or binding not released');
    check(canonical(await nativeIntegrity()) === canonical(integrityBefore), 'Corruption changed');
    return {corruption, integrity: integrityBefore, open: compact(open), order, versions: versions(after), android: androidEffects(before, after),
      identity: stateAfter.identity, files: stateAfter.files};
  });
}

// ─── C: hot journal of a migration-like transaction killed for real ──────────────────────────────────────────
async function runHotJournalStage(d) {
  await d.record('hot-journal-migration-stage', async () => {
    await freshSeeded(d);
    await makeMigration4Pending();
    await closeSmartFinDatabase();
    const committed = await dump();
    const native = await state();
    const held = JSON.parse(await c3a.hotJournalMigrationStage());
    check(held.journalMagic === true && held.rollbackMode === true && held.databaseSha256AfterSpill !== held.committedSha256,
      'No real hot journal before the kill: ' + JSON.stringify(held));
    const proc = JSON.parse(await c3a.processIdentity());
    await c3a.saveIntegrityRestart(JSON.stringify({committed, metadata: native.metadata, identity: native.identity, held, process: proc}));
    return {held, versions: versions(committed), identity: native.identity};
  });
}
async function runHotJournalVerify(d) {
  const saved = JSON.parse(await c3a.readIntegrityRestart());
  await d.record('hot-journal-after-kill', async () => {
    const evidence = JSON.parse(await c3a.hotJournalEvidence(saved.held.committedSha256));
    check(evidence.journalExists && evidence.journalMagic && evidence.rollbackMode && evidence.differsFromCommitted, 'No hot journal: ' + JSON.stringify(evidence));
    const proc = JSON.parse(await c3a.processIdentity());
    check(proc.nonce !== saved.process.nonce && proc.pid !== saved.held.pid, 'Not a new process');
    return {evidence, process: proc};
  });
  await d.record('native-openers-without-permit-refuse-pending', async () => {
    const result = JSON.parse(await c3a.hotJournalNativeRefusal());
    for (const key of ['native', 'ownerless', 'receiver'])
      check(result[key].code === 'DATABASE_RECOVERY_PENDING' && result[key].retryable === true, key + ': ' + JSON.stringify(result[key]));
    check(result.databaseUnchanged && result.journalUnchanged && result.journalStillHot, 'A refusal touched the files');
    return result;
  });
  await d.record('owner-recovers-checks-integrity-then-migrates-once', async () => {
    const before = await state();
    check(canonical(before.metadata) === canonical(saved.metadata) && before.identity === saved.identity, 'Metadata or identity changed across the kill');
    const open = await timedOpen();
    await expectHealthyOpen(open, 'C');
    check(open.native.some(e => e.event === 'resolveDatabase'), 'Resolution not traced');
    check(migrationInserts(open, 4) === 1, 'Migration 4 not applied exactly once');
    await closeSmartFinDatabase();
    const after = await dump();
    check(!hasObject(after, 'phaseint_uncommitted'), 'The uncommitted table survived');
    sameFinancial(saved.committed, after);
    check(canonical(versions(after)) === canonical([1, 2, 3, 4, 5]), 'Versions after recovery: ' + versions(after));
    sameExcept(saved.committed, after, ['schema_migrations', 'shared_loss_events']);
    check(hasObject(after, 'idx_shared_loss_reversal'), 'Migration 4 not the real one (indexes missing)');
    const hot = JSON.parse(await c3a.hotJournalEvidence(saved.held.committedSha256));
    check(!hot.journalMagic && hot.rollbackMode, 'Journal still hot or journal mode changed');
    const stateAfter = await state();
    check(stateAfter.identity === saved.identity && canonical(stateAfter.metadata) === canonical(saved.metadata), 'Identity or metadata changed');
    const reopen = await timedOpen();
    await expectHealthyOpen(reopen, 'C reopen');
    check(migrationInserts(reopen, 4) === 0, 'Migration repeated after recovery');
    await closeSmartFinDatabase();
    sameExcept(after, await dump(), []);
    return {open: compact(open), reopen: compact(reopen), versions: versions(after), files: stateAfter.files, journalAfter: hot};
  });
}

// ─── D: regressions ──────────────────────────────────────────────────────────────────────────────────────────
async function runWalHealthy(d) {
  await d.record('wal-migration-4-pending', async () => {
    await freshSeeded(d);
    await owned(db => db.executeSql('PRAGMA journal_mode=WAL'));
    await makeMigration4Pending(); await closeSmartFinDatabase();
    // Attempt 3: the WAL file state is observed (raw header and side files, no SQLite open) before anything else reads it.
    trace.observe = true;
    let initial, afterNativeDump, open, states = [], final;
    let before, after;
    // Every observed state travels with a failure too (record() keeps error.captureError), never only with a pass.
    const observed = () => JSON.stringify({initial, afterNativeDump, states, final, statements: open && open.statements.map(e => e.sql)});
    try {
    try {
      trace.fileStates = [];
      await observeFile('initial', true); initial = trace.fileStates[0];
      before = await dump(); // read-only native view (Android SQLite OPEN_READONLY)
      trace.fileStates = [];
      await observeFile('after-native-read-only-dump', true); afterNativeDump = trace.fileStates[0];
      open = await timedOpen();
      states = trace.fileStates.slice();
      await expectHealthyOpen(open, 'WAL');
      check(migrationInserts(open, 4) === 1, 'Migration 4 not applied once');
      await closeSmartFinDatabase();
      trace.fileStates = [];
      await observeFile('after-close', true); final = trace.fileStates[0];
      after = await dump();
    } finally { trace.observe = false; }
    for (const s of [initial, afterNativeDump, final, ...states]) check(s && !s.error, 'Observation failed: ' + JSON.stringify(s));
    check(typeof initial.generationId === 'string' && initial.generationId.length > 0 && initial.generationFileIdentity === initial.identity,
      'Initial generation or its recorded identity missing: ' + JSON.stringify(initial));
    check(String(before.journalMode[0].journal_mode).toLowerCase() === 'wal', 'Not WAL before the open');
    sameFinancial(before, after); sameExcept(before, after, ['schema_migrations', 'shared_loss_events']);
    const mode = s => s.writeVersion === 2 && s.readVersion === 2 ? 'wal' : s.writeVersion === 1 && s.readVersion === 1 ? 'rollback' : 'other';
    const at = name => states.find(s => s.at === name);
    const resolved = at('after-resolve'), opened = at('after-android-open'), checked = at('after-pre-check'), migrated = at('after-migration-transaction');
    check(resolved && opened && checked && migrated, 'Journal observation incomplete: ' + JSON.stringify(states.map(s => s.at)));
    check(mode(initial) === 'wal' && mode(afterNativeDump) === 'wal', 'Initial state is not WAL: ' + JSON.stringify(initial));
    // SmartFin's native resolution leaves the mode as it was: any change happens inside the driver/Android open.
    check(mode(resolved) === 'wal', 'Journal mode changed by the resolution, before the driver open: ' + JSON.stringify(resolved));
    check(resolved.statementsSent === 0 && opened.statementsSent === 0, 'SmartFin SQL ran before the post-open observation');
    // A mode change is accepted ONLY when it is attributable to Android's own open (between the resolution and the
    // connection being handed to SmartFin, before any SmartFin statement) and SmartFin itself never changes it afterwards.
    const changedByAndroidOpen = mode(opened) !== mode(initial);
    for (const s of [opened, checked, migrated, final]) check(mode(s) !== 'other', 'Unknown journal mode at ' + s.at + ': ' + JSON.stringify(s));
    check(mode(checked) === mode(opened) && mode(migrated) === mode(opened) && mode(final) === mode(opened),
      'Journal mode changed after SmartFin received the connection (unattributed): ' + [opened, checked, migrated, final].map(mode).join(' -> '));
    check(!open.statements.some(e => /journal_mode/i.test(e.sql)), 'SmartFin sent a journal_mode statement');
    // Side files consistent with the mode: rollback means no WAL frames left; WAL means the shared memory file exists while open.
    for (const s of [opened, checked, migrated]) {
      if (mode(s) === 'rollback') check(s.walBytes === null || s.walBytes === 0, 'Rollback mode with WAL frames at ' + s.at + ': ' + JSON.stringify(s));
      else check(s.shmBytes !== null, 'WAL mode without -shm at ' + s.at);
    }
    if (mode(final) === 'rollback') check(final.walBytes === null || final.walBytes === 0, 'WAL frames left after close: ' + JSON.stringify(final));
    // Same physical file and the same generation throughout.
    for (const s of [afterNativeDump, resolved, opened, checked, migrated, final])
      check(s.identity === initial.identity && s.generationId === initial.generationId, 'Identity or generation changed at ' + s.at);
    const journalModeAfter = String(after.journalMode[0].journal_mode).toLowerCase();
    check((mode(final) === 'wal') === (journalModeAfter === 'wal'), 'Header and PRAGMA journal_mode disagree');
    return {open: compact(open), versions: versions(after), journal: {initial, afterNativeDump, states, final,
      journalModeBefore: before.journalMode, journalModeAfter: after.journalMode, changedByAndroidOpen,
      platformDefaultJournalMode: initial.platformDefaultJournalMode, compatibilityWalFlags: initial.compatibilityWalFlags,
      modes: [initial, resolved, opened, checked, migrated, final].map(s => ({at: s.at, mode: mode(s)}))}};
    } catch (error) { error.captureError = observed(); throw error; }
  });
}
async function runConcurrent(d, damaged) {
  await d.record(damaged ? 'concurrent-opens-damaged' : 'concurrent-opens-pending', async () => {
    await freshSeeded(d);
    await makeMigration4Pending();
    const page = await pageOf(DAMAGE.index);
    await closeSmartFinDatabase();
    if (damaged) JSON.parse(await c3a.corruptPage('index', page.rootPage, page.pageSize));
    const before = await dump();
    resetTrace();
    const results = await Promise.allSettled([openSmartFinDatabase(), openSmartFinDatabase()]);
    const statements = trace.statements.slice();
    const opens = trace.native.filter(e => e.event === 'driver-open').length;
    check(opens === 1, 'Driver opened ' + opens + ' times');
    if (damaged) {
      check(results.every(r => r.status === 'rejected'), 'A damaged open was accepted');
      check(!statements.some(e => isWrite(e.sql)), 'A write was sent');
    } else {
      check(results.every(r => r.status === 'fulfilled') && results[0].value === results[1].value, 'Concurrent opens did not share one connection');
      check(statements.filter(e => e.sql.startsWith(INTEGRITY)).length === 2, 'Integrity checks: expected 2');
      check(statements.filter(e => e.sql.startsWith('INSERT INTO schema_migrations VALUES (4')).length === 1, 'Migration 4 not once');
      await closeSmartFinDatabase();
    }
    const after = await dump();
    sameFinancial(before, after);
    if (damaged) sameExcept(before, after, []);
    return {results: results.map(r => r.status), statements: statements.map(e => e.sql), versions: versions(after)};
  });
}
async function runRefusedBeforeDriver(d, arrangement, code) {
  await d.record('refused-before-integrity-' + arrangement, async () => {
    const before = JSON.parse(await c3a.arrange(arrangement));
    const open = await timedOpen();
    check(open.error instanceof DatabaseResolutionError && open.error.code === code, 'Expected ' + code + ', got ' + String(open.error));
    check(open.statements.length === 0 && !open.native.some(e => e.event === 'driver-open'), 'The driver or SQL was reached');
    const after = await state();
    check(canonical(after.files) === canonical(before.files) && after.databaseSha256 === before.databaseSha256, 'Files changed');
    return {code, open: compact(open), files: after.files};
  });
}
async function runReadOnly(d) {
  await d.record('read-only-file-migration-4-pending', async () => {
    await freshSeeded(d);
    await makeMigration4Pending(); await closeSmartFinDatabase();
    const before = await dump();
    const mode = JSON.parse(await c3a.setDatabaseReadOnly(true));
    let open;
    try { open = await timedOpen(); } finally { await c3a.setDatabaseReadOnly(false); }
    check(open.error, 'Open of a read-only file with pending migration was accepted');
    const integrity = open.statements.filter(e => e.sql.startsWith(INTEGRITY));
    const failed = open.statements.find(e => e.ok === false);
    const after = await dump();
    sameExcept(before, after, []); sameFinancial(before, after);
    check(canonical(versions(after)) === canonical([1, 2, 3, 5]), 'Migration recorded on a read-only file');
    return {mode, open: compact(open), integrityOk: integrity.length > 0 && integrity[0].ok === true, firstFailure: failed ? failed.sql : null,
      android: androidEffects(before, after)};
  });
}
// Attempt 4: the events the faulted open (stage 'fault-open', between open-start and open-settled) must contain; the SQL
// events count only for PRAGMA integrity_check. A missing one is reported as not reached, never as a success.
const LOCK_EXPECTED_EVENTS = ['native-acquire-call', 'native-acquire-resolved', 'native-resolveDatabase-call', 'native-resolveDatabase-resolved',
  'driver-open-call', 'driver-open-success', 'native-verifyOpenedDatabase-call', 'native-verifyOpenedDatabase-resolved',
  'lock-acquire-start', 'lock-acquire-confirmed', 'integrity:sql-send-to-driver', 'integrity:bridge-executeSqlBatch-call|integrity:bridge-backgroundExecuteSqlBatch-call',
  'integrity:sql-callback-ok|integrity:sql-callback-error'];
function lockTimeline() {
  const start = diag.find(e => e.event === 'open-start');
  const settled = diag.find(e => e.event === 'open-settled');
  const window = diag.filter(e => start && e.seq > start.seq && (!settled || e.seq < settled.seq));
  const isIntegrity = e => {
    const detail = e.detail || {};
    return (typeof detail.sql === 'string' && detail.sql.startsWith(INTEGRITY)) || (Array.isArray(detail.sqls) && detail.sqls.some(sql => String(sql).startsWith(INTEGRITY)));
  };
  const seen = name => name.split('|').some(alternative => {
    const [scope, event] = alternative.startsWith('integrity:') ? ['integrity', alternative.slice('integrity:'.length)] : ['any', alternative];
    return window.some(e => e.event === event && (scope === 'any' || isIntegrity(e)));
  });
  // Integrity events that arrived only AFTER the open had settled (for instance a late driver callback once the lock is gone).
  const late = diag.filter(e => settled && e.seq > settled.seq && isIntegrity(e));
  return {notReached: LOCK_EXPECTED_EVENTS.filter(name => !seen(name)), openSettled: !!settled, lateIntegrityEvents: late,
    statementsAtSettle: settled && settled.detail ? settled.detail.statementsAtSettle : null};
}
// Attempt 5: integrity statement events (same rule as lockTimeline, which stays unchanged).
function integrityEvent(e) {
  const detail = e.detail || {};
  return (typeof detail.sql === 'string' && detail.sql.startsWith(INTEGRITY)) || (Array.isArray(detail.sqls) && detail.sqls.some(sql => String(sql).startsWith(INTEGRITY)));
}
/**
 * Attempt 5: oracle of phaseint-lock (and of the stage A of the quarantine recovery). Every condition is evaluated and
 * recorded (pass or fail), then the case fails if any required one fails. Two accepted outcomes only:
 * - 'receipt-timeout': the EXACT state verification receipt timeout, with conditions 1-13 below;
 * - 'busy-or-locked': the explicit SQLite refusal kept as a valid alternative (never observed in attempts 1-4): the anchored
 *   SQLite text (SQLITE_BUSY_OR_LOCKED) delivered by the integrity check's own error callback inside the window, with the
 *   conditions that apply to a refusal (4, 6 and the late callback do not: the statement ended with SQLite's own answer).
 * Anything else (another error, another timeout, an accepted open) is 'unaccepted'. A runner timeout never reaches here.
 * JavaScript only proves the statement was handed to the native bridge; that SQLite was executing it while the exclusive
 * lock was held (conditions 2 and 3, native side) is judged by the host verdict on dumpsys dbinfo (verify-lock-attempt5.cjs),
 * and condition 14 (recovery after restarting the process) by the quarantine pair.
 */
function lockOracle(open, evidence, before, afterDump, stateBefore, stateAfter, journalBefore, journalAfter) {
  const events = evidence.events;
  const find = name => events.find(e => e.event === name);
  const start = find('open-start'), settled = find('open-settled');
  const inWindow = e => !!(start && settled && e.seq > start.seq && e.seq < settled.seq);
  const afterSettle = e => !!(settled && e.seq > settled.seq);
  const message = open.error ? String(open.error.message || open.error) : '';
  const timeoutPath = open.error instanceof Error && open.error.name === 'Error' && open.error.message === STATE_RECEIPT_TIMEOUT;
  const busyPath = !!open.error && !timeoutPath && SQLITE_BUSY_OR_LOCKED.test(message);
  const path = timeoutPath ? 'receipt-timeout' : busyPath ? 'busy-or-locked' : 'unaccepted';
  const lockStart = find('lock-acquire-start'), lockConfirmed = find('lock-acquire-confirmed');
  const send = events.find(e => inWindow(e) && e.event === 'sql-send-to-driver' && integrityEvent(e));
  const bridge = events.find(e => inWindow(e) && /^bridge-(executeSqlBatch|backgroundExecuteSqlBatch)-call$/.test(e.event) && integrityEvent(e));
  const releaseStart = find('release-lock-start'), releaseEnd = find('release-lock-end');
  const callbacksInWindow = events.filter(e => inWindow(e) && /^sql-callback-(ok|error)$/.test(e.event) && integrityEvent(e));
  const late = events.filter(e => afterSettle(e) && /^sql-callback-(ok|error)$/.test(e.event) && integrityEvent(e));
  const quarantines = events.filter(e => inWindow(e) && e.event === 'native-quarantine-resolved');
  const permitRelease = events.filter(e => inWindow(e) && e.event === 'native-release-resolved');
  const rejectedNative = events.filter(e => inWindow(e) && /^native-(quarantine|release)-rejected$/.test(e.event));
  const atSettle = settled && settled.detail && Array.isArray(settled.detail.statementsAtSettle) ? settled.detail.statementsAtSettle : null;
  const integrityAtSettle = atSettle ? atSettle.filter(s => s.sql.startsWith(INTEGRITY)) : [];
  const second = evidence.second || null, maintenance = evidence.maintenance || null;
  const secondSettled = find('second-open-settled');
  const opensAfterSettle = events.filter(e => afterSettle(e) && e.event === 'driver-open-call');
  const tablesAfter = Object.keys(afterDump.tables).sort();
  const conditions = {};
  const set = (key, ok, detail) => { conditions[key] = {ok: !!ok, ...(detail === undefined ? {} : {detail})}; };
  const notApplicable = (key, why) => { conditions[key] = {ok: true, notApplicable: why}; };
  set('c1-lock-acquired-before-check', lockStart && lockConfirmed && send && inWindow(lockStart) && inWindow(lockConfirmed) &&
    lockConfirmed.detail && lockConfirmed.detail.held === true && lockStart.seq < lockConfirmed.seq && lockConfirmed.seq < send.seq && !find('lock-acquire-error'),
  {lockAcquireMs: lockConfirmed && lockConfirmed.detail ? lockConfirmed.detail.ms : null, confirmedSeq: lockConfirmed && lockConfirmed.seq, checkSentSeq: send && send.seq,
    note: 'acquired inside the open at the fault point, right before SmartFin sends the pre-migration check (before the driver open the lock would block Android\'s own open statements, outside this scenario)'});
  set('c2-lock-active-when-check-started', send && bridge && settled && releaseStart && releaseEnd && releaseStart.seq > bridge.seq && releaseStart.seq > settled.seq &&
    releaseEnd.detail && releaseEnd.detail.released === true,
  {bridgeSeq: bridge && bridge.seq, settledSeq: settled && settled.seq, releaseStartSeq: releaseStart && releaseStart.seq, nativeSide: 'host dbinfo verdict'});
  set('c3-check-handed-to-native-driver', !!bridge, {bridgeEvent: bridge && bridge.event, nativeSide: 'host dbinfo verdict: SQLite executing PRAGMA integrity_check'});
  if (timeoutPath) {
    // The receipt starts after the structure check answered (its callback precedes the lock), so the quarantine call comes
    // at least RECEIPT_MS after that callback (test-reviewer B3: measured from the receipt, not from open-start).
    const structureAnswer = events.filter(e => inWindow(e) && e.event === 'sql-callback-ok' && !integrityEvent(e) && lockStart && e.seq < lockStart.seq).pop();
    const quarantineCall = events.find(e => inWindow(e) && e.event === 'native-quarantine-call');
    set('c4-not-finished-before-deadline', settled && integrityAtSettle.length === 1 && integrityAtSettle[0].settled === false && callbacksInWindow.length === 0 &&
      typeof settled.detail.ms === 'number' && settled.detail.ms >= RECEIPT_MS && !!structureAnswer && !!quarantineCall &&
      quarantineCall.t - structureAnswer.t >= RECEIPT_MS - 1, // 1 ms: performance.now vs the RN timer clock (android-native-reviewer obs. 6)
    {settledMs: settled && settled.detail && settled.detail.ms, integrityAtSettle,
      receiptToQuarantineMs: structureAnswer && quarantineCall ? Number((quarantineCall.t - structureAnswer.t).toFixed(3)) : null});
    set('c5-expected-error', true, {path, error: message});
    set('c6-quarantine', quarantines.length >= 1 && quarantines[0].seq < settled.seq && rejectedNative.length === 0, {quarantines: quarantines.length});
  } else {
    if (busyPath) notApplicable('c4-not-finished-before-deadline', 'explicit SQLite refusal before the deadline');
    else set('c4-not-finished-before-deadline', false, {path});
    // The refusal must be the integrity check's OWN answer: its error callback inside the window with the SQLite text, the
    // statement settled with ok false when the open settled, and no later integrity callback (test-reviewer M1).
    const ownRefusal = callbacksInWindow.filter(e => e.event === 'sql-callback-error' && SQLITE_BUSY_OR_LOCKED.test(String(e.detail && e.detail.error)));
    set('c5-expected-error', busyPath && ownRefusal.length === 1 && callbacksInWindow.length === 1 && integrityAtSettle.length === 1 &&
      integrityAtSettle[0].settled === true && integrityAtSettle[0].ok === false && late.length === 0,
    {path, error: message, name: open.error && open.error.name, ownRefusal: ownRefusal.length, lateIntegrityCallbacks: late.length});
    if (busyPath) notApplicable('c6-quarantine', 'a SQLite refusal is latched (c12), not a receipt timeout');
    else set('c6-quarantine', false, {path});
  }
  const lastQuarantine = quarantines.length ? quarantines[quarantines.length - 1] : null;
  set('c7-permit-released', permitRelease.length >= 1 && rejectedNative.length === 0 && (!lastQuarantine || permitRelease[permitRelease.length - 1].seq > lastQuarantine.seq),
    {releases: permitRelease.length, rejectedNative: rejectedNative.map(e => e.event)});
  const lastStatement = open.statements[open.statements.length - 1];
  set('c8-apply-schema-not-started', !open.statements.some(e => e.sql.startsWith(FIRST_SCHEMA)) && open.transactions.length === 0 &&
    !!lastStatement && lastStatement.sql.startsWith(INTEGRITY), {statements: open.statements.map(e => e.sql), transactions: open.transactions.length});
  set('c9-no-migration', migrationInserts(open, 4) === 0 && migrationInserts(open, 5) === 0 && canonical(versions(afterDump)) === canonical([1, 2, 3, 5]) &&
    !hasObject(afterDump, 'shared_loss_events') && canonical(tablesAfter) === canonical(PENDING4_TABLES), {versions: versions(afterDump), tables: tablesAfter.length});
  set('c10-no-financial-write', writes(open).length === 0 && !trace.statements.some(e => isWrite(e.sql)) && evidence.financialEqual === true, {writes: writes(open)});
  set('c11-state-intact', evidence.logicalEqual === true && evidence.schemaEqual === true && stateAfter.identity === stateBefore.identity &&
    canonical(stateAfter.metadata) === canonical(stateBefore.metadata) && typeof journalBefore.generationId === 'string' &&
    journalAfter.generationId === journalBefore.generationId && journalAfter.identity === journalBefore.identity &&
    journalAfter.writeVersion === journalBefore.writeVersion && journalAfter.readVersion === journalBefore.readVersion,
  {identity: [stateBefore.identity, stateAfter.identity], generation: [journalBefore.generationId, journalAfter.generationId],
    sha256: [journalBefore.databaseSha256, journalAfter.databaseSha256], note: 'SHA-256 recorded only; Android\'s open may change file metadata'});
  if (timeoutPath)
    set('c12-second-open-refused-by-quarantine', second && second.accepted === false && second.error === QUARANTINED && second.ms < PROMPT_MS &&
      maintenance && maintenance.accepted === false && maintenance.error === QUARANTINED && maintenance.operationInvoked === false && maintenance.ms < PROMPT_MS,
    {second, maintenance});
  else
    set('c12-second-open-refused-by-quarantine', busyPath && second && second.accepted === false && second.ms < PROMPT_MS && (second.sameLatchedError === true || second.error === QUARANTINED),
      {second, maintenance});
  const noActivityAfterSettle = opensAfterSettle.length === 0 && !!atSettle && evidence.statementsAtEnd === atSettle.length;
  if (timeoutPath)
    set('c13-late-callbacks-harmless', late.length >= 1 && !!secondSettled && late.every(e => e.seq < secondSettled.seq) && noActivityAfterSettle,
      {late: late.map(e => ({event: e.event, seq: e.seq, ms: e.detail && e.detail.ms})), driverOpensAfterSettle: opensAfterSettle.length,
        statementsAtSettle: atSettle && atSettle.length, statementsAtEnd: evidence.statementsAtEnd});
  else
    set('c13-late-callbacks-harmless', busyPath && noActivityAfterSettle, {late: late.length, driverOpensAfterSettle: opensAfterSettle.length});
  const failed = Object.keys(conditions).filter(key => !conditions[key].ok);
  return {path, approved: path !== 'unaccepted' && failed.length === 0, failed, conditions,
    judgedElsewhere: ['c2/c3 native side: host dbinfo verdict', 'c14 recovery after restarting the process: phaseint-quarantine pair']};
}
// ─── Attempt 6: the stage A manifest (filesDir/phaseint-restart.json) between the two processes ────────────────
// Built, validated and read ONLY through these functions (stage A writes, stage B consumes). No default value is ever
// substituted: a missing, undefined or malformed field refuses the manifest.
const HEX64 = /^[0-9a-f]{64}$/;
const FILE_IDENTITY = /^\d+:\d+$/;
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
/** The captures taken after the refused open must be real and complete (state() and fileState(true) of PhaseC3AControl). */
function requireSnapshots(stateAfter, journalAfter) {
  const problems = [];
  if (!isPlainObject(stateAfter)) problems.push('stateAfter');
  else {
    if (typeof stateAfter.identity !== 'string' || !FILE_IDENTITY.test(stateAfter.identity)) problems.push('stateAfter.identity');
    if (!isPlainObject(stateAfter.metadata) || !isPlainObject(stateAfter.metadata.activeGeneration)) problems.push('stateAfter.metadata');
    if (!(stateAfter.jsBinding === null || (typeof stateAfter.jsBinding === 'string' && stateAfter.jsBinding.length > 0))) problems.push('stateAfter.jsBinding');
    if (!Number.isInteger(stateAfter.pendingOpenAttempts) || stateAfter.pendingOpenAttempts < 0) problems.push('stateAfter.pendingOpenAttempts');
  }
  if (!isPlainObject(journalAfter)) problems.push('journalAfter');
  else {
    if (typeof journalAfter.generationId !== 'string' || journalAfter.generationId.length === 0) problems.push('journalAfter.generationId');
    if (typeof journalAfter.identity !== 'string' || !FILE_IDENTITY.test(journalAfter.identity)) problems.push('journalAfter.identity');
    if (typeof journalAfter.databaseSha256 !== 'string' || !HEX64.test(journalAfter.databaseSha256)) problems.push('journalAfter.databaseSha256');
    if (!Number.isInteger(journalAfter.writeVersion) || !Number.isInteger(journalAfter.readVersion)) problems.push('journalAfter.header');
  }
  check(problems.length === 0, 'Stage A snapshots incomplete: ' + problems.join(', '));
}
function buildStageAManifest({before, stateBefore, journalBefore, stateAfter, journalAfter, processIdentity, oraclePath}) {
  requireSnapshots(stateAfter, journalAfter);
  return {kind: 'quarantine', scenario: 'exclusive-lock-at-pre-check', before, metadata: stateBefore.metadata, identity: stateBefore.identity,
    generationId: journalBefore.generationId, process: processIdentity, oraclePath, jsBindingAtEnd: stateAfter.jsBinding,
    pendingOpenAttemptsAtEnd: stateAfter.pendingOpenAttempts, databaseSha256AtEnd: journalAfter.databaseSha256,
    identityAtEnd: stateAfter.identity, generationIdAtEnd: journalAfter.generationId};
}
/** Required fields and types of the stage A manifest; returns it unchanged or throws with every problem found. */
function validateStageAManifest(manifest) {
  const problems = [];
  const need = (ok, field) => { if (!ok) problems.push(field); };
  if (!isPlainObject(manifest)) throw Error('Stage A manifest invalid: not an object');
  const before = manifest.before;
  need(manifest.kind === 'quarantine', 'kind');
  need(manifest.scenario === 'exclusive-lock-at-pre-check', 'scenario');
  need(isPlainObject(before) && isPlainObject(before.tables) && isPlainObject(before.rowCounts) && isPlainObject(before.verbatim) && Array.isArray(before.schema), 'before');
  need(isPlainObject(before) && isPlainObject(before.tables) && canonical(Object.keys(before.tables).sort()) === canonical(PENDING4_TABLES), 'before.tables');
  need(isPlainObject(before) && isPlainObject(before.verbatim) && Array.isArray(before.verbatim.schema_migrations) &&
    canonical(before.verbatim.schema_migrations.map(row => row && row.version).sort((a, b) => a - b)) === canonical([1, 2, 3, 5]), 'before.verbatim.schema_migrations');
  for (const table of FINANCIAL) need(isPlainObject(before) && isPlainObject(before.verbatim) && Array.isArray(before.verbatim[table]), 'before.verbatim.' + table);
  need(typeof manifest.generationId === 'string' && manifest.generationId.length > 0, 'generationId');
  need(isPlainObject(manifest.metadata) && isPlainObject(manifest.metadata.activeGeneration) &&
    manifest.metadata.activeGeneration.generationId === manifest.generationId, 'metadata.activeGeneration');
  need(typeof manifest.identity === 'string' && FILE_IDENTITY.test(manifest.identity), 'identity');
  const proc = manifest.process;
  need(isPlainObject(proc) && typeof proc.nonce === 'string' && proc.nonce.length > 0 && Number.isInteger(proc.pid) && Number.isInteger(proc.bootCount) &&
    typeof proc.elapsedRealtime === 'number' && Number.isFinite(proc.elapsedRealtime), 'process');
  need(['receipt-timeout', 'busy-or-locked'].includes(manifest.oraclePath), 'oraclePath');
  need(manifest.oraclePath === 'receipt-timeout' ? typeof manifest.jsBindingAtEnd === 'string' && manifest.jsBindingAtEnd.length > 0
    : manifest.jsBindingAtEnd === null || (typeof manifest.jsBindingAtEnd === 'string' && manifest.jsBindingAtEnd.length > 0), 'jsBindingAtEnd');
  need(Number.isInteger(manifest.pendingOpenAttemptsAtEnd) && manifest.pendingOpenAttemptsAtEnd >= 0, 'pendingOpenAttemptsAtEnd');
  need(typeof manifest.databaseSha256AtEnd === 'string' && HEX64.test(manifest.databaseSha256AtEnd), 'databaseSha256AtEnd');
  need(manifest.identityAtEnd === manifest.identity, 'identityAtEnd');
  need(manifest.generationIdAtEnd === manifest.generationId, 'generationIdAtEnd');
  check(problems.length === 0, 'Stage A manifest invalid: ' + problems.join(', '));
  return manifest;
}
/** What the stage A result reports about its manifest (stage B and the host verdict compare it with what was read). */
function summarizeStageAManifest(manifest, text) {
  return {textLength: text.length, keys: Object.keys(manifest).sort(), scenario: manifest.scenario, identity: manifest.identity, generationId: manifest.generationId,
    oraclePath: manifest.oraclePath, pid: manifest.process.pid, nonce: manifest.process.nonce, databaseSha256AtEnd: manifest.databaseSha256AtEnd};
}
async function runFault(d, action, {stage = false} = {}) {
  const lock = action === 'lock';
  await d.record(lock ? (stage ? 'quarantine-stage-exclusive-lock-at-pre-check' : 'exclusive-lock-at-pre-check') : 'injected-failure-at-pre-check', async () => {
    if (lock) { diag.length = 0; trace.diagnose = true; trace.stage = 'prepare'; }
    let evidence = {};
    try {
    ev('prepare-start');
    await freshSeeded(d);
    await makeMigration4Pending(); await closeSmartFinDatabase();
    const before = await dump();
    const stateBefore = lock ? await state() : null;
    const journalBefore = lock ? JSON.parse(await c3a.fileState(true)) : null;
    ev('prepare-end', {versions: versions(before), tables: Object.keys(before.tables).length});
    // Attempt 5: exactly the 42 tables of a migration-4-pending base; any other set (a missing table) stops here.
    if (lock) check(canonical(Object.keys(before.tables).sort()) === canonical(PENDING4_TABLES), 'Unexpected table set before the open: ' + Object.keys(before.tables).sort().join(','));
    resetTrace();
    let open;
    let deadline;
    try {
      trace.faults.executeSql = {sql: INTEGRITY, action};
      const t0 = now();
      let error = null;
      let settled = false;
      trace.stage = 'fault-open';
      ev('open-start');
      // Passive marker only: it never rejects or cancels anything (the production receipt starts later, at the structure check).
      if (lock) deadline = setTimeout(() => ev('case-deadline-10500ms-after-open-start', {openSettled: settled}), 10500);
      try { await openSmartFinDatabase(); } catch (failure) { error = failure; }
      settled = true;
      // The statement states are frozen here: a late driver callback cannot rewrite what was true when the open settled.
      ev('open-settled', {accepted: !error, error: error ? String(error.message || error) : null, code: error && error.code, name: error && error.name,
        ms: Number((now() - t0).toFixed(3)), statementsAtSettle: trace.statements.map(e => ({sql: e.sql, settled: e.t1 !== null, ok: e.ok}))});
      trace.stage = 'after-open';
      open = {t0, t1: now(), totalMs: now() - t0, error, statements: trace.statements.map(e => ({...e})), transactions: trace.transactions.map(tx => ({...tx})), native: trace.native.slice()};
    } finally {
      if (deadline) clearTimeout(deadline);
      if (lock) { ev('release-lock-start'); const released = await c3a.releaseLock(); ev('release-lock-end', {released}); }
      trace.faults = {};
    }
    // Attempt 6: declared here (shared by the evidence block and the stage A manifest below); assigned only from real
    // captures; requireSnapshots refuses null or incomplete values before anything is persisted.
    let stateAfter = null, journalAfter = null;
    if (lock) {
      // Evidence first (kept on failure through captureError), then the same checks as attempt 3, in the same order.
      // state() and fileState(true) read the file while the failed driver connection may still be open (single process).
      await new Promise(resolve => setTimeout(resolve, 1500)); // passive: lets a late driver callback after the release be recorded
      stateAfter = await state();
      journalAfter = JSON.parse(await c3a.fileState(true));
      const afterDump = await dump();
      evidence = {open: compact(open), events: diag.slice(), ...lockTimeline(),
        integrityStatements: open.statements.filter(e => e.sql.startsWith(INTEGRITY)).length, writes: writes(open),
        before: {versions: versions(before), tables: Object.keys(before.tables).length, metadata: stateBefore.metadata, identity: stateBefore.identity, journal: journalBefore},
        after: {versions: versions(afterDump), tables: Object.keys(afterDump.tables).length, metadata: stateAfter.metadata, identity: stateAfter.identity,
          jsBinding: stateAfter.jsBinding, pendingOpenAttempts: stateAfter.pendingOpenAttempts, journal: journalAfter},
        logicalEqual: canonical(before.tables) === canonical(afterDump.tables), schemaEqual: canonical(before.schema) === canonical(afterDump.schema),
        financialEqual: FINANCIAL.every(table => canonical(before.verbatim[table]) === canonical(afterDump.verbatim[table]))};
      // Attempt 5: the refusals are part of the oracle, so they are taken BEFORE the checks (evidence kept on failure).
      // Does the process answer a new open at once (latched/quarantined refusal), or hang?
      trace.stage = 'second-open';
      const secondStart = now();
      evidence.second = await openSmartFinDatabase().then(() => ({accepted: true}), failure => ({accepted: false,
        error: String(failure && failure.message || failure), sameLatchedError: failure === open.error}));
      evidence.second.ms = Number((now() - secondStart).toFixed(3));
      ev('second-open-settled', evidence.second);
      // No unsafe reuse: no database owner can be obtained any more, so no repository can send SQL on any connection.
      trace.stage = 'maintenance-probe';
      let operationInvoked = false;
      const maintenanceStart = now();
      evidence.maintenance = await withDatabaseMaintenance(async () => { operationInvoked = true; }).then(() => ({accepted: true}),
        failure => ({accepted: false, error: String(failure && failure.message || failure)}));
      evidence.maintenance.ms = Number((now() - maintenanceStart).toFixed(3));
      evidence.maintenance.operationInvoked = operationInvoked;
      ev('maintenance-probe-settled', evidence.maintenance);
      evidence.statementsAtEnd = trace.statements.length;
      evidence.events = diag.slice();
      evidence.oracle = lockOracle(open, evidence, before, afterDump, stateBefore, stateAfter, journalBefore, journalAfter);
      ev('oracle', {path: evidence.oracle.path, approved: evidence.oracle.approved, failed: evidence.oracle.failed});
      evidence.events = diag.slice();
    }
    // The checks of attempts 3 and 4 (no write, logical and financial equality, versions) are kept; only the phaseint-lock
    // acceptance ("Not a lock failure", /lock|busy/ alone) is replaced by the attempt 5 oracle.
    check(open.error, 'The open was accepted');
    if (lock) check(evidence.oracle.approved, 'phaseint-lock oracle (' + evidence.oracle.path + '): failed ' + evidence.oracle.failed.join(', '));
    check(open.statements.filter(e => e.sql.startsWith(INTEGRITY)).length === 1 && !open.statements.some(e => isWrite(e.sql)), 'A write or a second check was sent');
    const after = await dump();
    sameExcept(before, after, []); sameFinancial(before, after);
    check(canonical(versions(after)) === canonical([1, 2, 3, 5]), 'Versions changed');
    if (lock && stage) {
      // Stage A of the recovery pair: what the new process must find (the runner stops this process next). Attempt 6: the
      // manifest is built from the real snapshots (refused if incomplete), validated in its persisted (JSON) form, written,
      // read back and compared, all before the stage is reported as passed.
      const manifest = buildStageAManifest({before, stateBefore, journalBefore, stateAfter, journalAfter,
        processIdentity: JSON.parse(await c3a.processIdentity()), oraclePath: evidence.oracle.path});
      const text = JSON.stringify(manifest);
      validateStageAManifest(JSON.parse(text));
      await c3a.saveIntegrityRestart(text);
      const readBack = await c3a.readIntegrityRestart();
      check(readBack === text, 'The persisted stage A manifest differs from what was written');
      validateStageAManifest(JSON.parse(readBack));
      ev('restart-evidence-saved', {textLength: text.length});
      evidence.restartSaved = true;
      evidence.manifestSummary = summarizeStageAManifest(manifest, text);
      evidence.manifestText = text; // stage B compares the text it reads with this one, character for character
      evidence.events = diag.slice();
    }
    return lock ? evidence : {open: compact(open)};
    } catch (error) {
      if (lock) error.captureError = JSON.stringify({...evidence, events: diag.slice(), ...lockTimeline(),
        statements: trace.statements.map(e => ({sql: e.sql, ok: e.ok, settled: e.t1 !== null}))});
      throw error;
    } finally { trace.diagnose = false; trace.stage = undefined; }
  });
}
async function runMigrationInterrupted(d) {
  await d.record('migration-interrupted-by-driver-error', async () => {
    await freshSeeded(d);
    await makeMigration4Pending(); await closeSmartFinDatabase();
    const before = await dump();
    resetTrace();
    trace.faults.transaction = {sql: 'INSERT INTO schema_migrations VALUES (4'};
    const t0 = now();
    let error = null;
    try { await openSmartFinDatabase(); } catch (failure) { error = failure; }
    const open = {t0, t1: now(), totalMs: now() - t0, error, statements: trace.statements.slice(), transactions: trace.transactions.slice(), native: trace.native.slice()};
    trace.faults = {};
    check(error, 'The interrupted migration was accepted');
    check(orderEvidence(open).writesBefore.length === 0, 'A write preceded the integrity check');
    check(open.statements.some(e => e.injected === 'driver-error'), 'Fault not reached');
    const after = await dump();
    sameExcept(before, after, []); sameFinancial(before, after);
    check(canonical(versions(after)) === canonical([1, 2, 3, 5]) && !hasObject(after, 'shared_loss_events'), 'Migration not rolled back');
    await c3a.saveIntegrityRestart(JSON.stringify({before, process: JSON.parse(await c3a.processIdentity())}));
    return {open: compact(open), versions: versions(after)};
  });
}
async function runMigrationResume(d) {
  const saved = JSON.parse(await c3a.readIntegrityRestart());
  await d.record('migration-resumes-once-after-restart', async () => {
    const proc = JSON.parse(await c3a.processIdentity());
    check(proc.nonce !== saved.process.nonce, 'Not a new process');
    const open = await timedOpen();
    await expectHealthyOpen(open, 'resume');
    check(migrationInserts(open, 4) === 1, 'Migration 4 not applied once');
    await closeSmartFinDatabase();
    const after = await dump();
    sameFinancial(saved.before, after); sameExcept(saved.before, after, ['schema_migrations', 'shared_loss_events']);
    check(canonical(versions(after)) === canonical([1, 2, 3, 4, 5]), 'Versions');
    return {open: compact(open), versions: versions(after)};
  });
}
// Attempt 5: recovery after the quarantine, in a NEW process (stage B; the runner stopped the stage A process for real and
// relaunched with the app data preserved, Android not rebooted). The original data (stage A snapshot) and the expected
// result of migration 4 are told apart: only schema_migrations (one new row, version 4) and shared_loss_events (new, empty,
// with its indexes) may differ; every other table, the financial rows verbatim, identity and generation stay the same.
async function runQuarantineRecovery(d) {
  let saved = null;
  diag.length = 0; trace.diagnose = true;
  try {
    let current;
    await d.record('new-process-without-previous-quarantine', async () => {
      trace.stage = 'recovery-inspect';
      // Attempt 6: read and validated by the same function stage A applied before persisting it (no field defaulted).
      const rawManifest = await c3a.readIntegrityRestart();
      saved = validateStageAManifest(JSON.parse(rawManifest));
      const proc = JSON.parse(await c3a.processIdentity());
      check(proc.nonce !== saved.process.nonce && proc.pid !== saved.process.pid, 'Not a new process: ' + JSON.stringify({proc, stageA: saved.process}));
      // Same Android boot (Android was not rebooted) and this process started after stage A recorded its evidence (B1).
      check(proc.bootCount === saved.process.bootCount && proc.processStartElapsedRealtime > saved.process.elapsedRealtime,
        'Android rebooted or the process is not newer than stage A: ' + JSON.stringify({proc, stageA: saved.process}));
      // The host copy of the stage A result (pushed by the two-stage runner): stage A passed its own oracle.
      const host = JSON.parse(await c3a.readHostEvidence());
      const stageA = JSON.parse(host.text);
      const lockCase = (stageA.cases || []).find(c => c.name === 'quarantine-stage-exclusive-lock-at-pre-check');
      check(stageA.campaign === 'phaseint-quarantine-stage' && stageA.passed === true && lockCase && lockCase.passed === true &&
        lockCase.evidence.oracle.approved === true && lockCase.evidence.restartSaved === true, 'Stage A did not pass its oracle');
      // The manifest read here is the one stage A reported writing (same base, generation, scenario, process and outcome).
      const reported = lockCase.evidence.manifestSummary;
      check(isPlainObject(reported) && canonical(reported) === canonical(summarizeStageAManifest(saved, rawManifest)),
        'The manifest read differs from the one stage A reported: ' + JSON.stringify({reported, read: summarizeStageAManifest(saved, rawManifest)}));
      check(lockCase.evidence.manifestText === rawManifest, 'The manifest text read differs from the text stage A wrote');
      // The recovery is tied to the outcome stage A actually had (B2). After a receipt timeout the binding is retained until
      // restart (quarantine by design); after an explicit SQLite refusal production's discard released it.
      check(saved.oraclePath === lockCase.evidence.oracle.path && ['receipt-timeout', 'busy-or-locked'].includes(saved.oraclePath), 'Stage A outcome mismatch');
      if (saved.oraclePath === 'receipt-timeout') check(saved.jsBindingAtEnd !== null, 'Stage A did not end with its binding retained (nothing to recover from)');
      // Nothing of the previous process survives in this one: no binding, no pending attempt, the coordinator not quarantined.
      const native = await state();
      check(native.jsBinding === null && native.pendingOpenAttempts === 0, 'The new process carries the previous binding: ' + JSON.stringify(native));
      check(native.identity === saved.identity && canonical(native.metadata) === canonical(saved.metadata), 'Identity or generation changed across the restart');
      const file = JSON.parse(await c3a.fileState(true));
      check(file.generationId === saved.generationId && file.identity === saved.identity && file.writeVersion === 1 && file.readVersion === 1,
        'Generation, identity or journal mode changed: ' + JSON.stringify(file));
      // No hot journal is left by the killed process (android-native-reviewer obs. 5). The SHA-256 is only recorded.
      const hot = JSON.parse(await c3a.hotJournalEvidence(String(saved.databaseSha256AtEnd)));
      check(hot.journalMagic === false && hot.rollbackMode === true, 'Hot journal or journal mode changed before the recovery open: ' + JSON.stringify(hot));
      current = await dump();
      sameExcept(saved.before, current, []); sameFinancial(saved.before, current);
      check(canonical(Object.keys(current.tables).sort()) === canonical(PENDING4_TABLES) && canonical(versions(current)) === canonical([1, 2, 3, 5]),
        'Not the migration-4-pending base of stage A');
      const integrity = await nativeIntegrity();
      check(canonical(integrity) === canonical(['ok']), 'Native integrity before the open: ' + integrity);
      return {process: proc, stageAProcess: saved.process, stageAOraclePath: saved.oraclePath, stageAEvidenceSha256: host.sha256,
        stageABindingAtEnd: saved.jsBindingAtEnd, stageAPendingOpenAttemptsAtEnd: saved.pendingOpenAttemptsAtEnd,
        bindingNow: native.jsBinding, pendingOpenAttemptsNow: native.pendingOpenAttempts, file, hotJournal: hot,
        databaseSha256SameAsStageAEnd: hot.differsFromCommitted === false, nativeIntegrity: integrity};
    });
    await d.record('first-open-checks-integrity-then-migrates-once', async () => {
      trace.stage = 'recovery-open';
      ev('recovery-open-start');
      const open = await timedOpen();
      ev('recovery-open-settled', {accepted: !open.error, error: open.error ? String(open.error.message || open.error) : null, ms: Number(open.totalMs.toFixed(3))});
      await expectHealthyOpen(open, 'recovery'); // refusal = failure; no write before the check; two successful integrity checks
      check(migrationInserts(open, 4) === 1 && migrationInserts(open, 5) === 0, 'Migration 4 not applied exactly once');
      await closeSmartFinDatabase();
      const after = await dump();
      // Expected result of migration 4 on the original data.
      sameFinancial(saved.before, after);
      sameExcept(saved.before, after, ['schema_migrations', 'shared_loss_events']);
      check(canonical(Object.keys(after.tables).sort()) === canonical(FULL_TABLES), 'Tables after migration 4: ' + Object.keys(after.tables).length);
      check(after.rowCounts.shared_loss_events === 0, 'shared_loss_events is not empty');
      for (const index of MIGRATION4_INDEXES) check(hasObject(after, index), 'Missing ' + index);
      const rowsBefore = saved.before.verbatim.schema_migrations, rowsAfter = after.verbatim.schema_migrations;
      const added = rowsAfter.filter(row => !rowsBefore.some(old => canonical(old) === canonical(row)));
      check(rowsBefore.every(old => rowsAfter.some(row => canonical(row) === canonical(old))) && rowsAfter.length === rowsBefore.length + 1 &&
        added.length === 1 && added[0].version === 4, 'schema_migrations is not the original rows plus one version 4 row');
      for (const table of Object.keys(saved.before.rowCounts))
        if (table !== 'schema_migrations') check(after.rowCounts[table] === saved.before.rowCounts[table], 'Row count changed: ' + table);
      check(canonical(versions(after)) === canonical([1, 2, 3, 4, 5]), 'Versions after recovery: ' + versions(after));
      // Schema objects: exactly the original ones plus migration 4's own (table shared_loss_events and its indexes) (B4).
      const ownByMigration4 = row => row.tbl_name === 'shared_loss_events';
      check(!saved.before.schema.some(ownByMigration4) && canonical(after.schema.filter(row => !ownByMigration4(row))) === canonical(saved.before.schema),
        'Schema objects outside migration 4 changed');
      const native = await state();
      check(native.identity === saved.identity && canonical(native.metadata) === canonical(saved.metadata), 'Identity or metadata changed by the recovery open');
      const fileAfter = JSON.parse(await c3a.fileState(true));
      check(fileAfter.generationId === saved.generationId && fileAfter.identity === saved.identity, 'Generation changed by the recovery open');
      const integrity = await nativeIntegrity();
      check(canonical(integrity) === canonical(['ok']), 'Native integrity after the migration: ' + integrity);
      return {open: compact(open), versionsBefore: versions(saved.before), versionsAfter: versions(after), tablesBefore: Object.keys(saved.before.tables).length,
        tablesAfter: Object.keys(after.tables).length, addedMigrationRow: added[0], nativeIntegrity: integrity, identity: native.identity};
    });
    await d.record('reopen-does-not-migrate-again', async () => {
      trace.stage = 'recovery-reopen';
      const migrated = await dump();
      const reopen = await timedOpen();
      await expectHealthyOpen(reopen, 'recovery reopen');
      check(migrationInserts(reopen, 4) === 0 && migrationInserts(reopen, 5) === 0, 'A migration ran again');
      await closeSmartFinDatabase();
      const again = await dump();
      sameExcept(migrated, again, []); sameFinancial(saved.before, again);
      return {reopen: compact(reopen), versions: versions(again), events: diag.slice()};
    });
  } finally { trace.diagnose = false; trace.stage = undefined; }
}

// ─── Performance ─────────────────────────────────────────────────────────────────────────────────────────────
async function sample(label, temperature) {
  const open = await timedOpen();
  check(!open.error, label + ': open refused: ' + String(open.error));
  const p = phases(open);
  await closeSmartFinDatabase();
  return {label, temperature, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null ? null : Number(v.toFixed(2))]))};
}
async function runPerfStage(d, size) {
  await d.record('perf-' + size + '-seed', async () => {
    await freshSeeded(d);
    const t0 = now();
    await owned(async db => { for (const sql of representativeSeedStatements(size)) await db.executeSql(sql); });
    const seedMs = now() - t0;
    const [count] = await owned(db => db.executeSql("SELECT count(*) AS n, min(date) AS first, max(date) AS last FROM transactions WHERE id LIKE 'rep-%'"));
    await closeSmartFinDatabase();
    const row = count.rows.item(0);
    check(row.n === size, 'Seeded ' + row.n + ' movements');
    const native = await state();
    return {size, seedMs, movements: row.n, firstDate: row.first, lastDate: row.last, databaseBytes: native.fileSizes['phase5b2_synthetic.db']};
  });
  const samples = [];
  for (let i = 0; i < 5; i++) await d.record('perf-' + size + '-warm-' + (i + 1), async () => { const s = await sample('warm', 'warm (same process, closed and reopened)'); samples.push(s); return s; });
  await d.record('perf-' + size + '-migration-4-pending', async () => {
    await makeMigration4Pending(); await closeSmartFinDatabase();
    const s = await sample('migration-4-pending', 'warm');
    return s;
  });
  await c3a.saveIntegrityRestart(JSON.stringify({size, process: JSON.parse(await c3a.processIdentity())}));
}
async function runPerfCold(d, size) {
  const saved = JSON.parse(await c3a.readIntegrityRestart());
  check(saved.size === size, 'Perf stage of another size: ' + saved.size);
  await d.record('perf-' + size + '-cold', async () => {
    const proc = JSON.parse(await c3a.processIdentity());
    return {...(await sample('cold', 'cold (first open in a new process)')), process: proc};
  });
  for (let i = 0; i < 2; i++) await d.record('perf-' + size + '-warm-after-cold-' + (i + 1), () => sample('warm', 'warm (same process)'));
}

export async function runPhaseIntegrity(campaign, d) {
  check(PHASE_INTEGRITY_CAMPAIGNS.includes(campaign), 'Unknown integrity campaign');
  check(c3a && typeof c3a.logicalDump === 'function' && typeof c3a.corruptPage === 'function' && typeof c3a.fileState === 'function', 'Integrity probe missing');
  installTrace();
  await d.control.recoveryEnabled(false);
  await d.record('isolation', () => d.control.isolation());
  await d.record('runtime', async () => {
    check(!!global.HermesInternal, 'Hermes release required');
    return {hermes: true, api: d.control.getConstants().api, process: JSON.parse(await c3a.processIdentity()),
      lifecycleWrapped: !trace.native.some(e => /not-wrapped/.test(e.event))};
  });
  if (campaign === 'phaseint-healthy') return runHealthy(d);
  const damaged = /^phaseint-damaged-(index|table)-(pending|current)$/.exec(campaign);
  if (damaged) return runDamaged(d, damaged[1], damaged[2] === 'pending');
  if (campaign === 'phaseint-hotjournal-stage') return runHotJournalStage(d);
  if (campaign === 'phaseint-hotjournal-verify') return runHotJournalVerify(d);
  if (campaign === 'phaseint-wal-healthy') return runWalHealthy(d);
  if (campaign === 'phaseint-wal-damaged') return runDamaged(d, 'index', true, {wal: true});
  if (campaign === 'phaseint-concurrent') return runConcurrent(d, false);
  if (campaign === 'phaseint-concurrent-damaged') return runConcurrent(d, true);
  if (campaign === 'phaseint-generation') return runRefusedBeforeDriver(d, 'identity', 'FILE_IDENTITY_MISMATCH');
  if (campaign === 'phaseint-lost') return runRefusedBeforeDriver(d, 'lost', 'DATABASE_LOST');
  if (campaign === 'phaseint-readonly') return runReadOnly(d);
  if (campaign === 'phaseint-lock') return runFault(d, 'lock');
  if (campaign === 'phaseint-iofault') return runFault(d, 'reject');
  if (campaign === 'phaseint-migration-interrupted') return runMigrationInterrupted(d);
  if (campaign === 'phaseint-migration-resume') return runMigrationResume(d);
  if (campaign === 'phaseint-quarantine-stage') return runFault(d, 'lock', {stage: true});
  if (campaign === 'phaseint-quarantine-recovery') return runQuarantineRecovery(d);
  const perf = /^phaseint-perf-(\d+)-(stage|cold-\d)$/.exec(campaign);
  if (perf) return perf[2] === 'stage' ? runPerfStage(d, Number(perf[1])) : runPerfCold(d, Number(perf[1]));
  throw Error('Unrouted integrity campaign ' + campaign);
}
