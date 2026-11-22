// C3A r5 (D-5) §3: contract between the REAL react-native-sqlite-storage 6.0.1 and the Node simulator. Fails when a driver
// file changes without re-auditing helpers/c3a/driverFidelity.json, when a route's anchor in the real code disappears,
// or when the simulator stops reproducing a route (or transmits something the real driver does not). Capa: Node.
import { realSQLite } from './helpers/realSQLite';
import { FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { createDriverSimulator } from './helpers/c3a/driverSimulator';
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { INSTALLED_DRIVER_JAVA, readInstalledDriverJava, verifyInstalledDriverJava } from './helpers/c3a/installedDriverJava';

type Fs = { readFileSync: (f: string, e?: string) => string & Uint8Array; mkdtempSync: (p: string) => string;
  writeFileSync: (f: string, d: string) => void; existsSync: (f: string) => boolean;
  rmSync: (f: string, o: { recursive: boolean; force: boolean }) => void };
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...p: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array | string) => { digest: (e: 'hex') => string } } };
const sha = (data: Uint8Array | string) => crypto.createHash('sha256').update(data).digest('hex');
const table = require('./helpers/c3a/driverFidelity.json') as {
  version: string; files: Record<string, string>; patchedSQLitePluginJava: string; routes: { id: string }[] };
const root = join('node_modules', 'react-native-sqlite-storage');
const read = (file: string) => fs.readFileSync(join(root, file), 'utf8');
const { patchSQLiteOpenExisting } = require('../scripts/sqliteAndroidOpenExistingPatch') as { patchSQLiteOpenExisting: (s: string) => string };
// `npm ci` runs the postinstall, so the installed SQLitePlugin.java is the PATCHED file. Its `files` pin is the audited
// recovery-only state, which only exists before the open-existing patch: it is checked on the state reconstructed in
// memory from the installed bytes (helpers/c3a/installedDriverJava.ts), never by re-patching or rewriting the file.
const JAVA = 'platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
const unpatchedPins = Object.entries(table.files).filter(([file]) => file !== JAVA);

describe('C3A r5 — tabla de fidelidad: hashes fijados del driver real', () => {
  test.each(unpatchedPins)('%s conserva el SHA-256 auditado', (file, hash) => {
    expect(sha(fs.readFileSync(join(root, file)))).toBe(hash);
  });
  test('SQLitePlugin.java: el estado solo con recuperación reconstruido conserva el SHA-256 auditado', () => {
    expect(table.files[JAVA]).toBeDefined();
    expect(join(root, JAVA).split('\\').join('/')).toBe(INSTALLED_DRIVER_JAVA);
    const states = verifyInstalledDriverJava(readInstalledDriverJava(), table.version, table.files[JAVA]!, table.patchedSQLitePluginJava);
    expect(sha(states.recoveryOnly)).toBe(table.files[JAVA]);
  });
  test('versión del driver y SQLitePlugin.java con el parche C3A (el que compila el APK sintético)', () => {
    expect(JSON.parse(read('package.json')).version).toBe(table.version);
    expect(sha(fs.readFileSync(join(root, JAVA)))).toBe(table.patchedSQLitePluginJava);
    expect(patchSQLiteOpenExisting(read(JAVA))).toBe(read(JAVA));
  });
});

describe('C3A r5 — tabla de fidelidad: anclas de cada ruta en el código real', () => {
  const core = read('lib/sqlite.core.js');
  const promise = read('sqlite.js');
  // The installed file itself (already proven to be the approved patched driver above).
  const java = read(JAVA);
  test('negativo: las anclas de la ruta de apertura rechazan un Java sin el parche o con la ruta alterada', () => {
    const anchors = (source: string) => {
      expect(source).toMatch(/openCbc\.error\("Can't open database\." \+ ex\);\s*\}\s*dbrmap\.remove\(dbname\);/);
      expect(source).toContain('throw new Exception("SmartFin: registered database missing; not created");');
    };
    expect(() => anchors(java)).not.toThrow();
    const recoveryOnly = verifyInstalledDriverJava(java, table.version, table.files[JAVA]!, table.patchedSQLitePluginJava).recoveryOnly;
    expect(() => anchors(recoveryOnly)).toThrow();
    // The route anchor exists in both open catch branches of the real driver; the route is gone only if both change.
    const altered = java.replace(/(openCbc\.error\("Can't open database\." \+ ex\);\s*\}\s*)dbrmap\.remove\(dbname\);/g, '$1dbrmap.clear();');
    expect(altered).not.toBe(java);
    expect(() => anchors(altered)).toThrow();
  });
  test('O3: openerrorcb descarta el mensaje nativo, borra openDBs y aborta las transacciones pendientes', () => {
    expect(core).toMatch(/openerrorcb = \(function\(_this\) \{\s*return function\(\) \{[\s\S]{0,200}error\(newSQLError\("Could not open database"\)\);\s*\}\s*delete _this\.openDBs\[_this\.dbname\];\s*_this\.abortAllPendingTransactions\(\);/);
    expect(java).toMatch(/openCbc\.error\("Can't open database\." \+ ex\);\s*\}\s*dbrmap\.remove\(dbname\);/);
    expect(java).toContain('throw new Exception("SmartFin: registered database missing; not created");');
  });
  test('O1/O5: la promesa provisional de openDatabase se resuelve con el objeto (returnValueExpected) y solo rechaza si el constructor lanza', () => {
    expect(promise).toContain('[true, "SQLiteFactory","openDatabase",false,false,true]');
    expect(promise).toMatch(/if \(returnValueExpected\)\{\s*return resolve\(retValue\);/);
    expect(core).toContain('throw newSQLError("Cannot create a SQLitePlugin db instance without a db name");');
  });
  test('O2/O4: nombre ya abierto sin llamada nativa; un DBRunner existente responde «database started» sin abrir', () => {
    expect(core).toContain('plugin.log("database already open: " + this.dbname);');
    expect(java).toMatch(/if \(r != null\) \{[\s\S]{0,300}cbc\.success\("database started"\);/);
  });
  test('S1/S2/S3: error SQL solo con message; lote sin DBRunner solo se registra; transacción sin callback de error queda atascada', () => {
    expect(java).toMatch(/er\.putString\("message", errorMessage\);\s*r\.putMap\("result", er\);/);
    expect(core).toMatch(/var myerror = function\(error\) \{\s*plugin\.log\("batch execution error: ",error\);/);
    expect(core).toContain('new transaction is [stuck] waiting until db is opened again!');
    expect(core).toContain('this.addTransaction(new SQLitePluginTransaction(this, myfn, null, null, false, false));');
  });
  test('C1-C4: cierre', () => {
    expect(core).toContain('var err = "cannot close: database is not open";');
    expect(core).toContain('error(newSQLError("database cannot be closed while a transaction is in progress"));');
    expect(core).toMatch(/let myerror = function\(t, e\) \{\s*if \(!!error\) \{\s*return error\(e\);/);
    expect(java).toMatch(/\} else \{\s*if \(cbc != null\) \{\s*cbc\.success\("database closed"\);/);
  });
});

describe('C3A r5 — el simulador reproduce cada ruta', () => {
  let directory: string;
  let sim: ReturnType<typeof createDriverSimulator>;
  let failure: string | null;
  const closers: (() => void)[] = [];
  beforeEach(() => {
    directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r5-driver-'));
    failure = null;
    sim = createDriverSimulator({ directory, nativeFailure: () => failure, connect: (_n, file) => {
      const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: file });
      closers.push(() => f.native.close());
      return { database: f.database, close: () => f.native.close() };
    } });
  });
  afterEach(() => {
    for (const close of closers.splice(0)) { try { close(); } catch { /* closed */ } }
    try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* Windows locks */ }
  });
  const open = (params: Parameters<typeof sim.openDatabase>[0]) => {
    const calls: { success?: SmartFinSQLiteDatabase; error?: unknown } = {};
    const provisional = sim.openDatabase(params, db => { calls.success = db; }, e => { calls.error = e; });
    return { provisional, calls };
  };
  const ticks = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise<void>(r => setImmediate(() => r())); };
  const pending = async (promise: Promise<unknown>) => {
    let settled = false; promise.then(() => { settled = true; }, () => { settled = true; });
    await ticks(6); return !settled;
  };

  test('O1 + C1 + O2', async () => {
    const a = open({ name: 'a.db' });
    await expect(a.provisional).resolves.toBeDefined();
    await ticks();
    expect(a.calls.success).toBeDefined();
    const again = open({ name: 'a.db' });
    await ticks();
    expect(again.calls.success).toBeDefined();
    expect(sim.control.opens).toHaveLength(1); // O2: no native call
    await expect(a.calls.success!.close()).resolves.toEqual([undefined]);
    expect(sim.control.openDBs).toEqual({});
  });

  test('O3: la promesa provisional se resuelve; JS solo recibe Error("Could not open database") con code 0; el mensaje nativo queda en logcat', async () => {
    const missing = open({ name: 'missing.db', smartfinOpenExisting: true });
    await expect(missing.provisional).resolves.toBeDefined();
    await ticks();
    expect(missing.calls.error).toBeInstanceOf(Error);
    expect(missing.calls.error).toMatchObject({ message: 'Could not open database', code: 0 });
    expect(Object.keys(missing.calls.error as object)).toEqual(['code']);
    expect(String(missing.calls.error)).not.toContain('SmartFin');
    expect(sim.control.nativeLog).toEqual(["Can't open database.java.lang.Exception: SmartFin: registered database missing; not created"]);
    expect(fs.existsSync(join(directory, 'missing.db'))).toBe(false);
    expect(sim.control.openDBs).toEqual({});
    expect(sim.control.runners.size).toBe(0);
    for (const injected of ['android.database.sqlite.SQLiteCantOpenDatabaseException: x', 'java.io.IOException: EIO']) {
      failure = injected;
      const other = open({ name: 'b.db' });
      await ticks();
      expect(other.calls.error).toMatchObject({ message: 'Could not open database', code: 0 });
    }
    failure = null;
    fs.writeFileSync(join(directory, 'text.db'), 'plain text, not SQLite');
    const corrupt = open({ name: 'text.db', smartfinOpenExisting: true });
    await ticks();
    expect(corrupt.calls.error).toMatchObject({ message: 'Could not open database', code: 0 });
    expect(String(fs.readFileSync(join(directory, 'text.db'), 'utf8'))).toBe('plain text, not SQLite');
  });

  test('O3 + S3: un executeSql encolado durante la apertura fallida nunca se resuelve', async () => {
    const missing = open({ name: 'missing.db', smartfinOpenExisting: true });
    const queued = (await missing.provisional).executeSql('SELECT 1');
    expect(await pending(queued)).toBe(true);
  });

  test('O4 + S2: con el DBRunner moribundo aún registrado, la reapertura «arranca» sin abrir y su SQL nunca responde', async () => {
    sim.control.runnerLingers = true;
    failure = 'android.database.sqlite.SQLiteDatabaseLockedException: x';
    const first = open({ name: 'c.db' });
    await ticks();
    expect(first.calls.error).toBeDefined();
    failure = null;
    const retry = open({ name: 'c.db' });
    await ticks(1);
    expect(retry.calls.success).toBeDefined();
    expect(await pending(retry.calls.success!.executeSql('SELECT 1'))).toBe(true);
    expect(await pending(retry.calls.success!.close())).toBe(false); // runner gone by now: 'database closed'
  });

  test('O5: sin nombre, la promesa provisional rechaza con Error', async () => {
    await expect(sim.openDatabase({} as never)).rejects.toMatchObject({ message: 'Cannot create a SQLitePlugin db instance without a db name', code: 0 });
    await expect(sim.openDatabase({ name: 7 } as never)).rejects.toMatchObject({ message: 'sqlite plugin database name must be a string' });
  });

  test('S1: un error SQL rechaza con un objeto plano {message, code: 0}, no con Error', async () => {
    const a = open({ name: 'a.db' });
    await ticks();
    const error = await a.calls.success!.executeSql('SELECT * FROM missing_table').catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(Error);
    expect(error).toEqual({ message: expect.stringContaining('no such table'), code: 0 });
  });

  test('S3 + C2 + C4 + C3', async () => {
    const a = open({ name: 'a.db' });
    await ticks();
    const db = a.calls.success!;
    sim.control.failNextNativeClose = true;
    await expect(db.close()).rejects.toBeUndefined(); // C4
    expect(await pending(db.executeSql('SELECT 1'))).toBe(true); // S3: closed handle
    await expect(db.close()).rejects.toBe('cannot close: database is not open'); // C2: a string
    const b = open({ name: 'b.db' });
    await ticks();
    sim.control.transactionInProgress.add('b.db');
    await expect(b.calls.success!.close()).rejects.toMatchObject({ message: 'database cannot be closed while a transaction is in progress', code: 0 }); // C3
  });

  test('negativo: las aserciones de la ruta de apertura fallida detectan un simulador que se aparta del driver real', async () => {
    const o3 = (error: unknown, created: boolean) => {
      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ message: 'Could not open database', code: 0 });
      expect(Object.keys(error as object)).toEqual(['code']);
      expect(created).toBe(false);
    };
    const real = open({ name: 'missing.db', smartfinOpenExisting: true });
    await ticks();
    expect(() => o3(real.calls.error, fs.existsSync(join(directory, 'missing.db')))).not.toThrow();
    // Divergences: the native message reaches JS, an extra field is transmitted, or the missing file is created.
    const leaked = Object.assign(new Error("Can't open database.java.lang.Exception: SmartFin: registered database missing; not created"), { code: 0 });
    expect(() => o3(leaked, false)).toThrow();
    expect(() => o3(Object.assign(new Error('Could not open database'), { code: 0, native: 'x' }), false)).toThrow();
    expect(() => o3({ message: 'Could not open database', code: 0 }, false)).toThrow();
    expect(() => o3(real.calls.error, true)).toThrow();
  });

  test('todas las rutas de la tabla tienen prueba en este archivo', () => {
    const source = String(fs.readFileSync(join('__tests__', 'driverSimulatorFidelityC3AR5.test.ts'), 'utf8'));
    for (const { id } of table.routes) if (id !== 'T1') expect(source).toMatch(new RegExp(`test\\('[^']*\\b${id}\\b`));
  });
});
