// C3A r11: SQLite engine evidence for the hot-journal recovery of SmartFinDatabaseLocation.kt, with REAL rollback journals
// (a child process killed while it holds an open transaction whose pages already spilled to the database file). The
// inspection and recovery below port the Kotlin algorithm (inspect / hasHotJournal / sqliteFailure / recoverHotJournal)
// onto node:sqlite; the Kotlin itself is checked on Android (PhaseC3AProbe r11). Synthetic financial data only.
// Layer: Node + real SQLite (node:sqlite), not Android SQLite 3.9.2.
export {};
type Statement = { get: (...values: unknown[]) => Record<string, unknown> | undefined; all: (...values: unknown[]) => Record<string, unknown>[];
  run: (...values: unknown[]) => unknown };
type Database = { exec: (sql: string) => void; prepare: (sql: string) => Statement; close: () => void };
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string, options?: { readOnly?: boolean }) => Database };
type Stat = { ino: bigint; dev: bigint; size: bigint };
const fs = require('node:fs') as {
  mkdtempSync: (prefix: string) => string; existsSync: (path: string) => boolean; readFileSync: (path: string) => Uint8Array;
  writeFileSync: (path: string, data: Uint8Array | string) => void; statSync: (path: string, options: { bigint: true }) => Stat;
  readdirSync: (path: string) => string[]; rmSync: (path: string, options: { recursive: boolean; force: boolean }) => void;
  chmodSync: (path: string, mode: number) => void; accessSync: (path: string, mode: number) => void; constants: { W_OK: number };
};
const path = require('node:path') as { join: (...parts: string[]) => string; sep: string };
const os = require('node:os') as { tmpdir: () => string };
type Child = { kill: (signal: string) => boolean; exitCode: number | null; once: (event: 'exit', listener: () => void) => void };
const childProcess = require('node:child_process') as { spawn: (command: string, args: string[], options: { stdio: string }) => Child };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array | string) => { digest: (e: 'hex') => string } } };
const processInfo = require('node:process') as { execPath: string };

// Jest runs from the repository root (like the other suites that read repository paths).
const CHILD = path.join('__tests__', 'helpers', 'c3a', 'hotJournalChild.cjs');
const MAGIC = [0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7];
const shaBytes = (bytes: Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex');
const sha = (file: string) => shaBytes(fs.readFileSync(file));
const identity = (file: string) => { const s = fs.statSync(file, { bigint: true }); return `${s.dev}:${s.ino}`; };
const uri = (file: string) => 'file:' + file.split(path.sep).join('/') + '?mode=rw';
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const directories: string[] = [];
afterAll(() => { for (const dir of directories) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows locks */ } } });

// ─── Port of the Kotlin inspection ───────────────────────────────────────────────────────────────────────────
function hasHotJournal(file: string): boolean {
  const journal = file + '-journal';
  if (!fs.existsSync(journal)) return false;
  const bytes = fs.readFileSync(journal);
  if (bytes.length < MAGIC.length || !MAGIC.every((value, index) => bytes[index] === value)) return false;
  const database = fs.readFileSync(file);
  return database.length > 19 && database[18] === 1 && database[19] === 1;
}
/** Kotlin sqliteFailure, by SQLite primary result code (Android maps the same codes to these exception classes). */
function sqliteFailure(file: string, errcode: number): string {
  switch (errcode % 256) { // primary result code (extended codes keep it in the low byte)
    case 11: case 26: return 'DATABASE_INVALID'; // SQLiteDatabaseCorruptException (CORRUPT, NOTADB)
    case 8: return hasHotJournal(file) ? 'HOT_JOURNAL' : 'DATABASE_OPEN_FAILED'; // SQLiteReadOnlyDatabaseException
    case 5: case 6: return 'DATABASE_BUSY'; // SQLiteDatabaseLockedException (BUSY, LOCKED)
    case 3: return 'DATABASE_ACCESS_DENIED'; // SQLiteAccessPermException
    case 14: return 'DATABASE_IO_ERROR'; // SQLiteCantOpenDatabaseException on a readable file
    case 10: case 13: return 'DATABASE_IO_ERROR'; // SQLiteDiskIOException, SQLiteFullException
    default: return 'DATABASE_OPEN_FAILED';
  }
}
const HEADER = 'SQLite format 3\u0000';
function inspect(file: string): string | null {
  if (!fs.existsSync(file)) return 'DATABASE_LOST';
  const bytes = fs.readFileSync(file);
  if (bytes.length === 0) return 'DATABASE_EMPTY';
  if (bytes.length < 16 || String.fromCharCode(...bytes.subarray(0, 16)) !== HEADER) return 'DATABASE_INVALID';
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const found = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('accounts','categories','transactions')").get();
      return found?.n === 3 ? null : 'SCHEMA_UNRECOGNIZED';
    } finally { db.close(); }
  } catch (error) { return sqliteFailure(file, (error as { errcode: number }).errcode); }
}
const pendingIfHot = (code: string) => code === 'HOT_JOURNAL' ? 'DATABASE_RECOVERY_PENDING' : code;
/** Kotlin recoverHotJournal (owner path): rollback by SQLite, then same identity and the full read-only check. */
function recover(file: string): string | null {
  const before = identity(file);
  try {
    const db = new DatabaseSync(uri(file)); // read-write WITHOUT create
    try { db.exec('PRAGMA journal_mode=PERSIST'); db.prepare('SELECT count(*) AS n FROM sqlite_master').get(); } finally { db.close(); }
  } catch (error) { return pendingIfHot(sqliteFailure(file, (error as { errcode: number }).errcode)); }
  if (!fs.existsSync(file)) return 'DATABASE_LOST';
  if (identity(file) !== before) return 'FILE_IDENTITY_MISMATCH';
  const content = inspect(file);
  return content === null ? null : pendingIfHot(content);
}
/** Kotlin requireContent for the JavaScript owner. */
function resolveContent(file: string): string | null {
  const content = inspect(file);
  if (content === null) return null;
  return content === 'HOT_JOURNAL' ? recover(file) : content;
}

// ─── Synthetic financial database and fingerprint ───────────────────────────────────────────────────────────
function createDatabase(dir: string, journalMode = 'DELETE'): string {
  const file = path.join(dir, 'smartfin.db');
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=${journalMode}; PRAGMA foreign_keys=ON; PRAGMA user_version=5;
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, balance REAL NOT NULL);
    CREATE TABLE categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL);
    CREATE TABLE transactions(id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
      category_id INTEGER NOT NULL REFERENCES categories(id), amount REAL NOT NULL, occurred_on TEXT NOT NULL, note TEXT);
    CREATE INDEX transactions_account ON transactions(account_id, occurred_on);
    CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY);
    CREATE TABLE financial_data_revision(id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL);
    INSERT INTO schema_migrations VALUES (1),(2),(3),(4),(5); INSERT INTO financial_data_revision VALUES (1, 4182);`);
  db.exec('BEGIN');
  const account = db.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?)');
  for (let id = 1; id <= 40; id += 1) account.run(id, `Cuenta sintética ${id}`, id % 5 === 0 ? 'creditCard' : 'bank', id * 1234.25);
  const category = db.prepare('INSERT INTO categories VALUES (?, ?, ?)');
  for (let id = 1; id <= 12; id += 1) category.run(id, `Categoría ${id}`, id % 2 ? 'expense' : 'income');
  const movement = db.prepare('INSERT INTO transactions(account_id, category_id, amount, occurred_on, note) VALUES (?, ?, ?, ?, ?)');
  for (let id = 1; id <= 4000; id += 1) {
    const day = new Date(Date.UTC(2021, 0, 1) + id * 43_200_000).toISOString().slice(0, 10);
    movement.run((id % 40) + 1, (id % 12) + 1, ((id * 7919) % 500000) / 100, day, 'sintético '.repeat(6));
  }
  db.exec('COMMIT');
  db.close();
  return file;
}
type Fingerprint = Record<string, unknown>;
function fingerprint(file: string): Fingerprint {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return {
      integrity: db.prepare('PRAGMA integrity_check').all(),
      foreignKeys: db.prepare('PRAGMA foreign_key_check').all(),
      userVersion: db.prepare('PRAGMA user_version').get(),
      schema: db.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all(),
      accounts: db.prepare('SELECT * FROM accounts ORDER BY id').all(),
      categories: db.prepare('SELECT * FROM categories ORDER BY id').all(),
      transactions: db.prepare('SELECT count(*) AS n, total(amount) AS total, min(id) AS first, max(id) AS last FROM transactions').get(),
      transactionRows: crypto.createHash('sha256').update(JSON.stringify(db.prepare('SELECT * FROM transactions ORDER BY id').all())).digest('hex'),
      balances: db.prepare('SELECT type, count(*) AS n, total(balance) AS total FROM accounts GROUP BY type ORDER BY type').all(),
      perAccount: db.prepare('SELECT account_id, count(*) AS n, total(amount) AS total FROM transactions GROUP BY account_id ORDER BY account_id').all(),
      migrations: db.prepare('SELECT version FROM schema_migrations ORDER BY version').all(),
      revision: db.prepare('SELECT revision FROM financial_data_revision WHERE id = 1').get(),
    };
  } finally { db.close(); }
}

async function waitFor(file: string, timeoutMs = 30_000) {
  const start = Date.now();
  while (!fs.existsSync(file)) { if (Date.now() - start > timeoutMs) throw new Error('child did not signal ' + file); await sleep(20); }
}
async function kill(child: Child) {
  if (child.exitCode !== null) return;
  const exited = new Promise<void>(resolve => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
}
/** A real hot journal: the writer is killed while its transaction (with spilled pages) is open. */
async function crashedWriter(journalMode = 'DELETE') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartfin-c3a-r11-'));
  directories.push(dir);
  const file = createDatabase(dir, journalMode);
  const committed = fingerprint(file);
  const committedSha = sha(file);
  const marker = path.join(dir, 'writer.ready');
  const child = childProcess.spawn(processInfo.execPath, [CHILD, journalMode === 'WAL' ? 'wal' : 'write', file, marker, journalMode], { stdio: 'ignore' });
  await waitFor(marker);
  await kill(child);
  return { dir, file, committed, committedSha, identity: identity(file) };
}
const filesIn = (dir: string) => fs.readdirSync(dir).filter(name => !name.startsWith('writer.') && !name.startsWith('recover')).sort();

describe('C3A r11 — journal caliente real (proceso interrumpido antes de COMMIT)', () => {
  test('2/3/12. la inspección de solo lectura lo detecta como journal caliente; SQLite lo revierte al estado confirmado', async () => {
    const { dir, file, committed, committedSha, identity: before } = await crashedWriter('DELETE');
    // Real journal written by SQLite: magic, not empty, and the database file already holds uncommitted pages.
    const journal = fs.readFileSync(file + '-journal');
    expect(journal.length).toBeGreaterThan(4096);
    expect(MAGIC.every((value, index) => journal[index] === value)).toBe(true);
    expect(sha(file)).not.toBe(committedSha);
    // The defect: the read-only open fails (SQLITE_READONLY_ROLLBACK) and the old code called that DATABASE_INVALID.
    let readOnlyError = 0;
    try { new DatabaseSync(file, { readOnly: true }).prepare('SELECT count(*) FROM sqlite_master').get(); } catch (error) { readOnlyError = (error as { errcode: number }).errcode; }
    expect(readOnlyError).toBe(776);
    expect(inspect(file)).toBe('HOT_JOURNAL');
    // Inspection is read only: database and journal untouched.
    expect(sha(file + '-journal')).toBe(shaBytes(journal));
    // Recovery by the owner: SQLite rolls back; same file (identity), committed financial state.
    expect(resolveContent(file)).toBeNull();
    expect(identity(file)).toBe(before);
    expect(fingerprint(file)).toEqual(committed);
    expect((fingerprint(file).integrity as unknown[])).toEqual([{ integrity_check: 'ok' }]);
    // 12. Afterwards a normal read-only check and opens work; nothing new was created besides SQLite's journal state.
    expect(inspect(file)).toBeNull();
    expect(hasHotJournal(file)).toBe(false);
    expect(filesIn(dir).filter(name => name !== 'smartfin.db-journal')).toEqual(['smartfin.db']);
  });

  test.each(['PERSIST', 'TRUNCATE'])('2. journal caliente en modo %s: mismo resultado', async mode => {
    const { file, committed } = await crashedWriter(mode);
    expect(inspect(file)).toBe('HOT_JOURNAL');
    expect(resolveContent(file)).toBeNull();
    expect(fingerprint(file)).toEqual(committed);
  });

  test('1/6. base válida sin journal y journal confirmado (cabecera a cero): sin recuperación', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartfin-c3a-r11-')); directories.push(dir);
    const file = createDatabase(dir, 'PERSIST');
    expect(fs.existsSync(file + '-journal')).toBe(true); // PERSIST keeps it, zeroed by the COMMIT
    expect(hasHotJournal(file)).toBe(false);
    expect(inspect(file)).toBeNull();
    const plain = createDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'smartfin-c3a-r11-')), 'DELETE');
    expect(fs.existsSync(plain + '-journal')).toBe(false);
    expect(inspect(plain)).toBeNull();
  });

  test('7. journal presente pero no recuperable (sin la firma de SQLite): rechazo indeterminado, nada se toca', async () => {
    const { file } = await crashedWriter('DELETE');
    const garbage = new Uint8Array(fs.readFileSync(file + '-journal').length).fill(0x5a);
    fs.writeFileSync(file + '-journal', garbage);
    const databaseBefore = sha(file);
    expect(hasHotJournal(file)).toBe(false);
    expect(inspect(file)).toBe('DATABASE_OPEN_FAILED');
    expect(resolveContent(file)).toBe('DATABASE_OPEN_FAILED'); // no read-write open: SQLite never discards it
    expect(sha(file)).toBe(databaseBefore);
    expect(sha(file + '-journal')).toBe(shaBytes(garbage));
  });

  test('4/18. base inexistente: la apertura de recuperación (sin CREATE) falla y no crea nada', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartfin-c3a-r11-')); directories.push(dir);
    const missing = path.join(dir, 'smartfin.db');
    expect(inspect(missing)).toBe('DATABASE_LOST');
    let errcode = 0;
    try { const opened = new DatabaseSync(uri(missing)); opened.close(); } catch (error) { errcode = (error as { errcode: number }).errcode; }
    expect(errcode).toBe(14);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  test('5. base realmente corrupta o que no es SQLite: inválida, nunca journal caliente ni recuperación', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartfin-c3a-r11-')); directories.push(dir);
    const file = createDatabase(dir);
    const bytes = new Uint8Array(fs.readFileSync(file)); bytes.fill(0x77, 100, bytes.length);
    fs.writeFileSync(file, bytes);
    expect(inspect(file)).toBe('DATABASE_INVALID');
    expect(resolveContent(file)).toBe('DATABASE_INVALID');
    expect(sha(file)).toBe(shaBytes(bytes));
    const text = path.join(dir, 'text.db'); fs.writeFileSync(text, 'plain text, not a SQLite database at all, padded to more than 100 bytes .........................');
    expect(inspect(text)).toBe('DATABASE_INVALID');
  });

  test('8. sin permiso de escritura: la recuperación no puede revertir y queda pendiente; base y journal intactos', async () => {
    const { file, committed } = await crashedWriter('DELETE');
    fs.chmodSync(file, 0o444);
    let writable = true;
    try { fs.accessSync(file, fs.constants.W_OK); } catch { writable = false; }
    try {
      if (writable) return; // running as a user that ignores file modes (root): nothing to prove here
      const databaseBefore = sha(file), journalBefore = sha(file + '-journal');
      expect(resolveContent(file)).toBe('DATABASE_RECOVERY_PENDING');
      expect(sha(file)).toBe(databaseBefore);
      expect(sha(file + '-journal')).toBe(journalBefore);
    } finally { fs.chmodSync(file, 0o666); }
    expect(resolveContent(file)).toBeNull();
    expect(fingerprint(file)).toEqual(committed);
  });

  test('10. recuperaciones concurrentes de dos procesos: ninguna corrupción ni pérdida; estado confirmado', async () => {
    const { dir, file, committed } = await crashedWriter('DELETE');
    const markers = [path.join(dir, 'recover-a'), path.join(dir, 'recover-b')];
    const children = markers.map(marker => childProcess.spawn(processInfo.execPath, [CHILD, 'recover', file, marker], { stdio: 'ignore' }));
    await Promise.all(markers.map(marker => waitFor(marker)));
    await Promise.all(children.map(child => child.exitCode === null ? new Promise<void>(resolve => child.once('exit', resolve)) : undefined));
    const outcomes = markers.map(marker => JSON.parse(String(fs.readFileSync(marker))) as { result: string; errcode?: number });
    // Each one either rolled back / read the recovered file, or met the other's lock (BUSY, retryable).
    for (const outcome of outcomes) expect(outcome.result === 'recovered' || outcome.errcode! % 256 === 5).toBe(true);
    expect(outcomes.some(outcome => outcome.result === 'recovered')).toBe(true);
    expect(resolveContent(file)).toBeNull();
    expect(fingerprint(file)).toEqual(committed);
  });

  test('11. interrupción durante la recuperación: el journal sigue caliente o ya se aplicó; reintentar da el estado confirmado', async () => {
    for (const delay of [0, 5, 15, 40]) {
      const { dir, file, committed } = await crashedWriter('DELETE');
      const marker = path.join(dir, 'recover');
      const child = childProcess.spawn(processInfo.execPath, [CHILD, 'recover', file, marker], { stdio: 'ignore' });
      await waitFor(marker + '.started');
      await sleep(delay);
      await kill(child);
      const state = inspect(file);
      expect([null, 'HOT_JOURNAL']).toContain(state);
      expect(resolveContent(file)).toBeNull();
      expect(fingerprint(file)).toEqual(committed);
    }
  });

  test('13. base en modo WAL: nunca se trata como journal caliente de rollback; las transacciones no confirmadas no aparecen', async () => {
    const { file, committed } = await crashedWriter('WAL');
    expect(fs.existsSync(file + '-wal')).toBe(true);
    expect(hasHotJournal(file)).toBe(false);
    expect(inspect(file)).not.toBe('HOT_JOURNAL');
    expect(inspect(file)).not.toBe('DATABASE_INVALID');
    const db = new DatabaseSync(uri(file));
    try { expect(db.prepare('SELECT total(balance) AS total FROM accounts').get()).toEqual({ total: (committed.balances as { total: number }[]).reduce((sum, row) => sum + row.total, 0) }); }
    finally { db.close(); }
  });
});
