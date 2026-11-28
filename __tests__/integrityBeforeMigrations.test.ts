// Integrity before migrations: no schema statement or migration may write to a database whose confirmed state is damaged.
// Written BEFORE the fix to reproduce the defect (applySchema and migrations ran before PRAGMA integrity_check).
// Harness of databaseResolverC3AR2.test.ts: real production JavaScript (openSmartFinDatabase), real SQLite files, the
// driver simulator (patched open-existing) and a Node stand-in of the native module that delegates to the executable
// specification of SmartFinDatabaseLocation.kt (helpers/c3a/locationModel.ts), hot-journal recovery included.
// Corruption is real and localised in data pages (an index leaf entry, a table leaf page header): sqlite_master stays
// readable, so the base passes the native content check and the structure check and reaches the migration path.
// Synthetic data only. Nothing here is Android evidence.
import { realSQLite } from './helpers/realSQLite';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';
import { createDriverSimulator } from './helpers/c3a/driverSimulator';
import { SHARED_LOSS_SCHEMA } from '../src/modules/transactions/database/sharedLossSchema';
import { buildOriginalInstallmentRevision } from '../src/modules/creditCards/database/originalInstallmentRevisions';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
// Each case builds and adopts a real file-backed base (40 purchases); child processes and receipt timeouts take longer.
jest.setTimeout(30000);
type Fs = {
  mkdtempSync: (prefix: string) => string; rmSync: (target: string, options: { recursive: boolean; force: boolean }) => void;
  existsSync: (file: string) => boolean; readFileSync: (file: string) => Uint8Array & { length: number };
  writeFileSync: (file: string, data: string | Uint8Array) => void; statSync: (file: string) => { size: number };
  mkdirSync: (dir: string, options: { recursive: boolean }) => void; chmodSync: (file: string, mode: number) => void;
};
const fs = require('node:fs') as Fs;
const path = require('node:path') as { join: (...parts: string[]) => string; sep: string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array) => { digest: (e: 'hex') => string } } };
type Child = { kill: () => boolean; exitCode: number | null; once: (event: 'exit', listener: () => void) => void };
const childProcess = require('node:child_process') as { spawn: (command: string, args: string[], options: { stdio: string }) => Child };
const processInfo = require('node:process') as { execPath: string; env: Record<string, string | undefined> };
type Statement = { all: (...values: unknown[]) => Record<string, unknown>[]; get: () => Record<string, unknown> | undefined };
type Sqlite = new (f: string, o?: { readOnly: boolean }) => { prepare: (s: string) => Statement; exec: (s: string) => void; close: () => void };
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: Sqlite };

const LEGACY = 'smartfin.db';
const CHILD = path.join('__tests__', 'helpers', 'integrity', 'killedWriterChild.cjs');
const JOURNAL_MAGIC = [0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7];
const INTEGRITY = 'PRAGMA integrity_check';
const EVIDENCE = path.join('docs', 'validacion-integridad-migraciones');
const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const uri = (file: string) => 'file:' + file.split(path.sep).join('/') + '?mode=rw';

let directory: string;
let state: DeviceState;
let sqlLog: string[];
let connections: ReturnType<typeof realSQLite>[];
let inode: number;
let native: Record<string, jest.Mock>;
let lifecycle: typeof import('../src/database/sqliteDatabase');
let afterResolve: (() => void) | undefined;
let onConnect: ((f: ReturnType<typeof realSQLite>) => void) | undefined;
const children: Child[] = [];

// ─── Port of the Kotlin read-only inspection (same rules as sqliteHotJournalEngineC3AR11.test.ts) ─────────────
function hasHotJournal(file: string): boolean {
  const journal = file + '-journal';
  if (!fs.existsSync(journal)) return false;
  const bytes = fs.readFileSync(journal);
  if (bytes.length < JOURNAL_MAGIC.length || !JOURNAL_MAGIC.every((value, index) => bytes[index] === value)) return false;
  const database = fs.readFileSync(file);
  return database.length > 19 && database[18] === 1 && database[19] === 1;
}
function inspectFile(name: string): string | null {
  const file = path.join(directory, name);
  if (!fs.existsSync(file)) return 'DATABASE_LOST';
  const bytes = fs.readFileSync(file);
  if (bytes.length === 0) return 'DATABASE_EMPTY';
  if (bytes.length < 16 || String.fromCharCode(...Array.from(bytes.subarray(0, 16))) !== 'SQLite format 3\u0000') return 'DATABASE_INVALID';
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('accounts','categories','transactions')").all();
      return rows.length === 3 ? null : 'SCHEMA_UNRECOGNIZED';
    } finally { db.close(); }
  } catch (error) {
    const code = (error as { errcode?: number }).errcode ?? 0;
    if (code % 256 === 8 && hasHotJournal(file)) return 'HOT_JOURNAL';
    if (code % 256 === 5 || code % 256 === 6) return 'DATABASE_BUSY';
    return 'DATABASE_INVALID';
  }
}
/** SQLite's own rollback of a hot journal (Kotlin recoverHotJournal: read-write open without CREATE, one read). */
function rollbackHotJournal(name: string) {
  sqlLog.push('[native] hot journal rollback');
  const db = new DatabaseSync(uri(path.join(directory, name)));
  try { db.prepare('SELECT count(*) AS n FROM sqlite_master').get(); } finally { db.close(); }
  return {};
}

function startProcess() {
  jest.resetModules();
  const { NativeModules, Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  state.inspect = inspectFile;
  state.rollback = rollbackHotJournal;
  native = {
    acquire: jest.fn(async () => 'owner-token'),
    checkOwner: jest.fn(async () => undefined),
    release: jest.fn(async () => undefined),
    quarantine: jest.fn(async () => undefined),
    capture: jest.fn(async () => { throw new Error('not used'); }),
    discard: jest.fn(async () => undefined),
    resolveDatabase: jest.fn(async () => {
      const answer = model.resolveForJs(state);
      if (JSON.parse(answer).status !== 'refused') afterResolve?.();
      return answer;
    }),
    confirmFreshInstall: jest.fn(async (_token: string, generationId: string) => { model.confirmFreshInstall(state, generationId); }),
    releaseDatabaseBinding: jest.fn(async (_token: string, generationId: string) => { model.releaseJsBinding(state, generationId); }),
    classifyOpenFailure: jest.fn(async (_token: string, attemptId: string) => {
      const error = model.classifyOpenFailure(state, attemptId);
      return JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });
    }),
    verifyOpenedDatabase: jest.fn(async (_token: string, generationId: string) => {
      try { model.verifyOpened(state, generationId); return JSON.stringify({ status: 'verified' }); }
      catch (error) {
        if (!(error instanceof model.Unavailable)) throw error;
        return JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });
      }
    }),
  };
  NativeModules.SmartFinDatabaseLifecycle = native;
  state.jsBindings = new Map(); state.attempts = new Map();
  const simulator = createDriverSimulator({
    directory,
    connect: (_name, file) => {
      const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: file }); connections.push(f);
      onConnect?.(f);
      return { database: f.database, close: () => f.native.close() };
    },
    onCreate: name => { state.files.set(name, '1:' + ++inode); },
  });
  const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
  driver.openDatabase.mockImplementation(simulator.openDatabase);
  lifecycle = require('../src/database/sqliteDatabase');
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(tmpdir(), 'smartfin-integrity-'));
  state = { metadata: null, journal: false, files: new Map(), metadataWrites: 0 };
  sqlLog = []; connections = []; inode = 100; afterResolve = undefined; onConnect = undefined;
});
afterEach(async () => {
  for (const child of children.splice(0)) { if (child.exitCode === null) child.kill(); }
  for (const f of connections) { try { f.native.close(); } catch { /* closed by production code */ } }
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* Windows locks */ }
  const { Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});

// ─── Synthetic databases ─────────────────────────────────────────────────────────────────────────────────────
/** Every SQL statement the production code sent to the connection, in order (realSQLite trace, transactions included). */
const executed = () => connections.flatMap(f => f.trace.filter(entry => entry.executed || entry.outcome !== 'ok').map(entry => entry.sql.trim()));
/** Statements that may write: DDL/DML, transaction control, maintenance and PRAGMA assignments (PRAGMA x = …). */
const isWrite = (sql: string) => /^(CREATE|INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP|BEGIN|COMMIT|VACUUM|REINDEX)\b|^PRAGMA\s+\w+\s*=/i.test(sql);
/** Bytes of the database and of its -wal file (when present): an unchanged pair means nothing was written. */
const fileState = (file: string) => ({ db: sha256(file),
  // An empty -wal (no frames) and an absent one are the same state: SQLite deletes it when the last connection closes.
  wal: fs.existsSync(file + '-wal') && fs.statSync(file + '-wal').size > 0 ? sha256(file + '-wal') : null });
const writesBefore = (sql: string[], marker: string) => { const at = sql.findIndex(s => s.startsWith(marker)); return (at < 0 ? sql : sql.slice(0, at)).filter(isWrite); };
const readOnly = <T>(file: string, read: (db: InstanceType<Sqlite>) => T): T => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return read(db); } finally { db.close(); }
};
const versions = (file: string) => readOnly(file, db => db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(r => Number(r.version)));
const hasTable = (file: string, name: string) => readOnly(file, db => db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='${name}'`).all().length === 1);
const integrity = (file: string) => readOnly(file, db => db.prepare('PRAGMA integrity_check').all().map(r => String(r.integrity_check)));
/** Committed financial state that a migration must never change (balances, movements, references, revision). */
const ledger = (file: string) => readOnly(file, db => ({
  accounts: db.prepare('SELECT id, balance_amount, debt_balance_amount FROM accounts ORDER BY id').all(),
  transactions: db.prepare('SELECT id, account_id, amount, date FROM transactions ORDER BY id').all(),
  purchases: db.prepare('SELECT id, total_amount, monthly_amount, installment_count FROM installment_purchases ORDER BY id').all(),
  revision: db.prepare('SELECT revision FROM financial_data_revision WHERE id = 1').all(),
}));
/** Installment history written by migration 5 (absent before it runs). */
const installmentHistory = (file: string) => readOnly(file, db => ({
  revisions: db.prepare('SELECT installment_purchase_id, revision_number, source, remaining_principal_cents, installment_amount_cents, basis_total_amount FROM installment_plan_revisions ORDER BY installment_purchase_id, revision_number').all(),
  allocations: db.prepare('SELECT count(*) AS n FROM installment_allocations').get(),
}));

/** Registered SmartFin database (real schema, all migrations, synthetic movements), adopted once by production code. */
async function registeredBase(journalMode: 'DELETE' | 'WAL' = 'DELETE') {
  const file = path.join(directory, LEGACY);
  const f = await financialIntegrityFixture({ managed: true, syntheticPath: file });
  for (let index = 0; index < 40; index += 1)
    await f.save({ accountId: 'card', operationType: 'Crédito', installmentCountInput: '3', amount: 300000 + index * 1000, merchantName: `Compra sintética ${index}` });
  f.native.close();
  if (journalMode === 'WAL') { const db = new DatabaseSync(file); db.exec('PRAGMA journal_mode=WAL'); db.close(); }
  state.files.set(LEGACY, `1:${++inode}`);
  startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase(); // legacy adoption
  connections.length = 0; sqlLog = [];
  return file;
}
/** A database written before migration 4: shared_loss_events missing and version 4 not recorded (legitimate old base). */
function makeMigration4Pending(file: string) {
  const db = new DatabaseSync(file);
  db.exec('DROP TABLE shared_loss_events; DELETE FROM schema_migrations WHERE version = 4;');
  db.close();
}
/** A database written before migration 5 (1a.3B) that already has installment purchases: no installment history yet. */
function makeMigration5Pending(file: string) {
  const db = new DatabaseSync(file);
  const tables = ['installment_allocations', 'installment_plan_revisions', 'credit_card_billing_rules', 'installment_first_cycles'];
  const triggers = db.prepare(`SELECT name FROM sqlite_master WHERE type='trigger' AND (${tables.map(t => `sql LIKE '%${t}%'`).join(' OR ')})`).all();
  for (const { name } of triggers) db.exec(`DROP TRIGGER "${String(name)}"`);
  for (const table of tables) db.exec(`DROP TABLE ${table}`);
  db.exec('DELETE FROM schema_migrations WHERE version = 5;');
  db.close();
}

function readVarint(bytes: Uint8Array, offset: number): [number, number] {
  let value = 0;
  for (let index = 0; index < 9; index += 1) {
    const byte = bytes[offset + index]!;
    if (index === 8) return [value * 256 + byte, 9];
    value = value * 128 + (byte % 128);
    if (byte < 128) return [value, index + 1];
  }
  return [value, 9];
}
function pageOf(file: string, object: string) {
  const { rootpage, pageSize } = readOnly(file, db => ({
    rootpage: Number(db.prepare(`SELECT rootpage FROM sqlite_master WHERE name='${object}'`).get()!.rootpage),
    pageSize: Number(db.prepare('PRAGMA page_size').get()!.page_size),
  }));
  return { offset: (rootpage - 1) * pageSize, header: rootpage === 1 ? 100 : 0 };
}
/** Real corruption of an INDEX leaf page: the last payload byte of its first entry changes. With a row id of 1 (serial
 *  type 9, no bytes) that byte is the last character of the indexed account_id, so the entry no longer matches any row. */
function corruptIndexEntry(file: string, index = 'idx_transactions_account_id') {
  const bytes = fs.readFileSync(file);
  const { offset } = pageOf(file, index);
  expect(bytes[offset]).toBe(0x0a); // leaf index b-tree page
  const cell = offset + bytes[offset + 8]! * 256 + bytes[offset + 9]!;
  const [payload, length] = readVarint(bytes, cell);
  const last = cell + length + payload - 1; // last payload byte of the index record
  bytes[last] = (bytes[last]! + 97) % 256;
  fs.writeFileSync(file, bytes);
}
/** Real corruption of a TABLE leaf (data) page: its header reports fragmented bytes that do not exist. */
function corruptTablePage(file: string, table = 'accounts') {
  const bytes = fs.readFileSync(file);
  const { offset, header } = pageOf(file, table);
  expect(bytes[offset + header]).toBe(0x0d); // leaf table b-tree page
  bytes[offset + header + 7] = 60; // number of fragmented free bytes
  fs.writeFileSync(file, bytes);
}
/** The corruption is real (integrity_check fails) yet invisible to the earlier checks (sqlite_master and the ledger read). */
function expectDamagedButReachable(file: string) {
  expect(integrity(file)).not.toEqual(['ok']);
  expect(inspectFile(LEGACY)).toBeNull();
  expect(readOnly(file, db => db.prepare('SELECT count(*) AS n FROM accounts').get()!.n)).toBeGreaterThan(0);
}

async function openOutcome(): Promise<{ ok: true } | { ok: false; error: unknown }> {
  return lifecycle.openSmartFinDatabase().then(() => ({ ok: true as const }), (error: unknown) => ({ ok: false as const, error }));
}
function snapshot(file: string) {
  return { sha256: sha256(file), size: fs.statSync(file).size, migrations: versions(file), integrity: integrity(file).slice(0, 5),
    sharedLossTable: hasTable(file, 'shared_loss_events') };
}
function writeEvidence(name: string, data: unknown) {
  fs.mkdirSync(EVIDENCE, { recursive: true });
  fs.writeFileSync(path.join(EVIDENCE, name), JSON.stringify(data, null, 2) + '\n');
}

// ─── Reproduction: scenarios A and B ─────────────────────────────────────────────────────────────────────────
describe('reproducción: integridad antes de esquema y migraciones', () => {
  test('A. base íntegra con la migración 4 pendiente: se comprueba la integridad y la migración se aplica', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    const initial = snapshot(file);
    const before = ledger(file);
    startProcess();
    const outcome = await openOutcome();
    const sql = executed();
    await lifecycle.closeSmartFinDatabase();
    const final = snapshot(file);
    writeEvidence('escenario-a.json', { initial, sql, writes: sql.filter(isWrite), outcome, final });
    expect(outcome).toEqual({ ok: true });
    expect(initial.migrations).toEqual([1, 2, 3, 5]);
    expect(final.migrations).toEqual([1, 2, 3, 4, 5]);
    expect(final.sharedLossTable).toBe(true);
    expect(final.integrity).toEqual(['ok']);
    expect(ledger(file)).toEqual(before);
    expect(writesBefore(sql, INTEGRITY)).toEqual([]); // the integrity check precedes every schema/migration write
  });

  test('B. base con páginas de datos dañadas y la migración 4 pendiente: ninguna escritura de esquema ni de migración', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    corruptIndexEntry(file);
    expectDamagedButReachable(file);
    const initial = snapshot(file);
    startProcess();
    const outcome = await openOutcome();
    const sql = executed();
    const final = snapshot(file);
    writeEvidence('escenario-b.json', { initial, sql, writes: sql.filter(isWrite), outcome: outcome.ok ? outcome : { ok: false,
      error: String((outcome.error as Error)?.message ?? outcome.error) }, final });
    expect(outcome.ok).toBe(false);
    expect(sql.filter(isWrite)).toEqual([]);
    expect(final.sha256).toBe(initial.sha256);
    expect(final.migrations).toEqual([1, 2, 3, 5]);
    expect(final.sharedLossTable).toBe(false);
  });
});

// ─── Regressions ─────────────────────────────────────────────────────────────────────────────────────────────
describe('regresiones: integridad antes de migraciones', () => {
  test('instalación nueva autorizada: la comprobación precede a la creación y las cinco migraciones se registran', async () => {
    startProcess();
    await lifecycle.openSmartFinDatabase();
    const sql = executed();
    await lifecycle.closeSmartFinDatabase();
    expect(writesBefore(sql, INTEGRITY)).toEqual([]);
    expect(sql.filter(s => s.startsWith(INTEGRITY))).toHaveLength(2); // before the schema and after the migrations
    expect(native.confirmFreshInstall).toHaveBeenCalledTimes(1);
    expect(versions(path.join(directory, LEGACY))).toEqual([1, 2, 3, 4, 5]);
  });

  test('base existente íntegra y actualizada: se abre sin cambiar un byte; reapertura estable', async () => {
    const file = await registeredBase();
    const before = sha256(file);
    for (let round = 0; round < 2; round += 1) {
      startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    }
    expect(sha256(file)).toBe(before);
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
  });

  test('reapertura después de migrar correctamente: no repite la migración ni cambia el archivo', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    const migrated = sha256(file);
    connections.length = 0;
    startProcess(); await lifecycle.openSmartFinDatabase();
    const sql = executed();
    await lifecycle.closeSmartFinDatabase();
    expect(sql.some(s => s.startsWith('INSERT INTO schema_migrations'))).toBe(false);
    expect(sha256(file)).toBe(migrated);
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
  });

  test.each([
    ['página de índice dañada', corruptIndexEntry],
    ['página de datos de tabla dañada', corruptTablePage],
  ] as const)('%s sin migraciones pendientes: rechazo sin escrituras y archivo intacto', async (_name, corrupt) => {
    const file = await registeredBase();
    corrupt(file);
    expectDamagedButReachable(file);
    const before = sha256(file);
    startProcess();
    const outcome = await openOutcome();
    expect(outcome.ok).toBe(false);
    expect(executed().filter(isWrite)).toEqual([]);
    expect(sha256(file)).toBe(before);
    expect(native.confirmFreshInstall).not.toHaveBeenCalled();
  });

  test('página de datos de tabla dañada con migración pendiente: rechazo sin escrituras; el error queda retenido', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    corruptTablePage(file);
    expectDamagedButReachable(file);
    const before = sha256(file);
    startProcess();
    const first = await openOutcome();
    const second = await openOutcome(); // restart-required latch: no new open, no new SQL
    expect(first.ok).toBe(false);
    expect(second).toEqual(first);
    expect((first as { error: Error }).error.message).toBe('SQLite recovery state/integrity check failed');
    expect(executed().filter(isWrite)).toEqual([]);
    expect(sha256(file)).toBe(before);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
    expect(native.releaseDatabaseBinding).toHaveBeenCalled(); // the binding is released, the file is not touched
  });

  test('journal caliente real de una migración interrumpida: SQLite revierte antes de la comprobación y la migración se aplica una vez', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    const committed = ledger(file);
    // A process dies in the middle of a migration-like transaction: new table, version row, ledger changes, spilled pages.
    const statements = [...SHARED_LOSS_SCHEMA, "INSERT INTO schema_migrations VALUES (4, '2026-11-22T00:00:00.000Z');",
      'UPDATE accounts SET balance_amount = balance_amount + 1000000;', 'CREATE TABLE spill(x);',
      "INSERT INTO spill SELECT hex(randomblob(400)) FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<400) SELECT i FROM n);"];
    const statementsFile = path.join(directory, 'statements.json');
    fs.writeFileSync(statementsFile, JSON.stringify(statements));
    const marker = path.join(directory, 'marker');
    const beforeWriter = sha256(file);
    const child = childProcess.spawn(processInfo.execPath, [CHILD, file, marker, statementsFile], { stdio: 'ignore' });
    children.push(child);
    for (let waited = 0; !fs.existsSync(marker); waited += 20) { if (waited > 20000) throw new Error('writer not ready'); await sleep(20); }
    const exited = new Promise<void>(resolve => child.once('exit', resolve));
    child.kill(); await exited;
    expect(sha256(file)).not.toBe(beforeWriter); // uncommitted pages really reached the database file
    expect(hasHotJournal(file)).toBe(true);
    expect(inspectFile(LEGACY)).toBe('HOT_JOURNAL');
    startProcess();
    await lifecycle.openSmartFinDatabase();
    const sql = executed();
    await lifecycle.closeSmartFinDatabase();
    expect(sqlLog).toEqual(['[native] hot journal rollback']); // recovered by the exclusive JS owner before the driver open
    expect(writesBefore(sql, INTEGRITY)).toEqual([]);
    expect(sql.filter(s => s.startsWith("INSERT INTO schema_migrations VALUES (4"))).toHaveLength(1);
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
    expect(hasTable(file, 'spill')).toBe(false);
    expect(ledger(file)).toEqual(committed);
    expect(integrity(file)).toEqual(['ok']);
  }, 60000);

  test('modo WAL: base íntegra con migración pendiente se migra; dañada se rechaza sin escrituras', async () => {
    const file = await registeredBase('WAL');
    makeMigration4Pending(file);
    startProcess(); await lifecycle.openSmartFinDatabase();
    expect(writesBefore(executed(), INTEGRITY)).toEqual([]);
    await lifecycle.closeSmartFinDatabase();
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
    expect(readOnly(file, db => db.prepare('PRAGMA journal_mode').get()!.journal_mode)).toBe('wal');

    makeMigration4Pending(file);
    corruptIndexEntry(file);
    expectDamagedButReachable(file);
    const before = fileState(file);
    connections.length = 0;
    startProcess();
    const outcome = await openOutcome();
    expect(outcome.ok).toBe(false);
    expect(executed().filter(isWrite)).toEqual([]);
    expect(fileState(file)).toEqual(before);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
  }, 30000);

  test('base registrada inexistente: DATABASE_LOST sin abrir, comprobar ni crear', async () => {
    const file = await registeredBase();
    fs.rmSync(file, { recursive: false, force: true });
    startProcess();
    const outcome = await openOutcome();
    expect(outcome).toMatchObject({ ok: false, error: { code: 'DATABASE_LOST', recoveryRequired: true } });
    expect(executed()).toEqual([]);
    expect(fs.existsSync(file)).toBe(false);
  });

  test.each(['fallo inyectado (InjectedSQLiteFailure)', 'bloqueo exclusivo real de otra conexión'])('%s en la comprobación previa con migración pendiente: rechazo sin escrituras', async name => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    const before = sha256(file);
    let locker: InstanceType<Sqlite> | undefined;
    if (name.startsWith('bloqueo')) {
      // Right before the integrity check another connection takes an EXCLUSIVE lock: the check cannot read (SQLITE_BUSY).
      onConnect = f => {
        const barrier = f.pauseNextExecuteSql(INTEGRITY, 'before');
        void barrier.reached.then(() => { locker = new DatabaseSync(file); locker.exec('BEGIN EXCLUSIVE;'); barrier.release(); });
      };
    } else onConnect = f => f.injectFault({ phase: 'before', sql: INTEGRITY });
    startProcess();
    const outcome = await openOutcome();
    const sql = executed();
    try { locker?.exec('ROLLBACK'); } finally { locker?.close(); }
    expect(outcome.ok).toBe(false);
    if (name.startsWith('bloqueo')) expect(String((outcome as { error: { message?: string } }).error.message)).toMatch(/locked|busy/i);
    expect(sql.filter(s => s.startsWith(INTEGRITY))).toHaveLength(1); // the failure is the pre-migration check itself
    expect(sql.filter(isWrite)).toEqual([]);
    expect(sha256(file)).toBe(before);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
  });

  test('archivo de solo lectura con migración pendiente: la comprobación pasa, la migración no puede escribir y nada cambia', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    const before = sha256(file);
    fs.chmodSync(file, 0o444);
    try {
      startProcess();
      const outcome = await openOutcome();
      expect(outcome.ok).toBe(false);
    } finally { fs.chmodSync(file, 0o666); }
    const trace = connections.flatMap(f => f.trace);
    expect(trace.find(entry => entry.sql.startsWith(INTEGRITY))).toMatchObject({ executed: true, outcome: 'ok' }); // the check passed
    expect(trace.find(entry => entry.outcome !== 'ok')?.sql).toMatch(/^(CREATE|INSERT|BEGIN)/); // the first failure is a write
    expect(sha256(file)).toBe(before);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
  });

  test('aperturas concurrentes: una sola apertura, una comprobación previa y la migración una vez', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    startProcess();
    const [first, second] = await Promise.all([lifecycle.openSmartFinDatabase(), lifecycle.openSmartFinDatabase()]);
    const sql = executed();
    await lifecycle.closeSmartFinDatabase();
    expect(first).toBe(second);
    expect(connections).toHaveLength(1);
    expect(sql.filter(s => s.startsWith(INTEGRITY))).toHaveLength(2);
    expect(sql.filter(s => s.startsWith('INSERT INTO schema_migrations VALUES (4'))).toHaveLength(1);
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
  });

  test('aperturas concurrentes de una base dañada: ambas rechazadas, sin escrituras', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    corruptIndexEntry(file);
    const before = sha256(file);
    startProcess();
    const results = await Promise.allSettled([lifecycle.openSmartFinDatabase(), lifecycle.openSmartFinDatabase()]);
    expect(results.map(r => r.status)).toEqual(['rejected', 'rejected']);
    expect(executed().filter(isWrite)).toEqual([]);
    expect(sha256(file)).toBe(before);
  });

  test('identidad física distinta tras resolver: se rechaza antes de la comprobación y de cualquier escritura', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    afterResolve = () => { state.files.set(LEGACY, '9:999'); };
    startProcess();
    const outcome = await openOutcome();
    expect(outcome.ok).toBe(false);
    expect(executed().filter(s => s.startsWith(INTEGRITY) || isWrite(s))).toEqual([]);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
  });

  test('interrupción durante la migración (fallo inyectado): rollback completo; el reinicio migra una vez y conserva el libro', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    const committed = ledger(file);
    onConnect = f => f.injectFault({ phase: 'before', sql: 'INSERT INTO schema_migrations VALUES (4' });
    startProcess();
    expect((await openOutcome()).ok).toBe(false);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
    expect(hasTable(file, 'shared_loss_events')).toBe(false);
    onConnect = undefined; connections.length = 0;
    startProcess(); // a new process: the restart-required latch belongs to the previous one
    await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
    expect(ledger(file)).toEqual(committed);
    expect(integrity(file)).toEqual(['ok']);
  });

  test('base íntegra con la migración 5 pendiente y compras a cuotas: la comprobación precede y el historial se crea igual que antes', async () => {
    const file = await registeredBase();
    makeMigration5Pending(file);
    // Oracle: the production derivation migration 5 applies to legacy purchases (revision 0, source 'original').
    const expectedHistory = { allocations: { n: 0 }, revisions: readOnly(file, db => db.prepare('SELECT id, total_amount, monthly_amount, installment_count FROM installment_purchases ORDER BY id').all())
      .map(row => buildOriginalInstallmentRevision(row as never)).map(r => ({ installment_purchase_id: r.installmentPurchaseId, revision_number: 0,
        source: 'original', remaining_principal_cents: r.remainingPrincipalCents, installment_amount_cents: r.installmentAmountCents, basis_total_amount: r.basis.totalAmount })) };
    expect(expectedHistory.revisions.length).toBeGreaterThan(0);
    const before = ledger(file);
    expect(hasTable(file, 'installment_plan_revisions')).toBe(false);
    startProcess();
    await lifecycle.openSmartFinDatabase();
    const sql = executed();
    await lifecycle.closeSmartFinDatabase();
    expect(writesBefore(sql, INTEGRITY)).toEqual([]);
    expect(versions(file)).toEqual([1, 2, 3, 4, 5]);
    expect(ledger(file)).toEqual(before);
    expect(installmentHistory(file)).toEqual(expectedHistory);
    expect(integrity(file)).toEqual(['ok']);
  }, 30000);
});

// Coverage that moved: the existing tests that inject the FIRST integrity_check (sqliteRecoveryLifecycle 'integrity_check',
// 'missing state verification receipt') or the first failure of a fresh install (databaseResolverC3A 'inicialización
// interrumpida') now hit the pre-migration check. These cases keep the post-migration paths covered.
describe('cobertura de la verificación posterior a las migraciones', () => {
  test('instalación nueva: la comprobación previa pasa y la posterior falla; error retenido, sin confirmar, y el reinicio reanuda la misma generación', async () => {
    onConnect = f => f.injectFault({ phase: 'before', sql: INTEGRITY, occurrence: 2 });
    startProcess();
    const first = await openOutcome();
    const second = await openOutcome();
    expect(first.ok).toBe(false);
    expect(second).toEqual(first); // restart-required latch
    const sql = executed();
    expect(sql.filter(s => s.startsWith(INTEGRITY))).toHaveLength(2);
    expect(sql.some(s => s.startsWith('INSERT INTO schema_migrations VALUES (5'))).toBe(true); // schema and migrations were written
    expect(native.confirmFreshInstall).not.toHaveBeenCalled();
    expect(native.releaseDatabaseBinding).toHaveBeenCalled();
    const pending = JSON.parse(state.metadata!).activeGeneration;
    expect(pending.status).toBe('initializing');
    onConnect = undefined; connections.length = 0;
    startProcess();
    await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    expect(native.confirmFreshInstall).toHaveBeenCalledTimes(1);
    expect(JSON.parse(state.metadata!).activeGeneration).toMatchObject({ generationId: pending.generationId, status: 'active' });
    expect(versions(path.join(directory, LEGACY))).toEqual([1, 2, 3, 4, 5]);
  });

  test('recibo agotado dentro del bloque de esquema y migraciones: cuarentena, error retenido y ninguna sentencia posterior', async () => {
    const file = await registeredBase();
    makeMigration4Pending(file);
    let release!: () => void;
    onConnect = f => { const barrier = f.pauseNextExecuteSql('PRAGMA foreign_keys = ON', 'before'); release = barrier.release; };
    startProcess();
    const first = await openOutcome();
    expect(String((first as { error: Error }).error)).toContain('state verification receipt timed out');
    expect(native.quarantine).toHaveBeenCalled();
    const statementsAtTimeout = connections.flatMap(f => f.trace).length;
    release();
    await sleep(200);
    expect(connections.flatMap(f => f.trace).length).toBeLessThanOrEqual(statementsAtTimeout + 1); // at most the paused one
    expect(await openOutcome()).toEqual(first);
    expect(versions(file)).toEqual([1, 2, 3, 5]);
  }, 30000);
});
