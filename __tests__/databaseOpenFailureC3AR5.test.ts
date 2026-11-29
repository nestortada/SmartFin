// C3A r5 (D-5): error tipado y liberación del estado cuando falla la apertura del driver de una generación registrada.
// Escrita ANTES de corregir. Arnés: código JS de producción real, SQLite real en archivos temporales, el simulador FIEL del
// driver (helpers/c3a/driverSimulator.ts: en un fallo de apertura JS solo recibe Error('Could not open database'), igual
// que lib/sqlite.core.js) y un sustituto Node del módulo nativo que delega en la especificación ejecutable de
// SmartFinDatabaseLocation.kt (helpers/c3a/locationModel.ts). Capa: Node. Solo datos sintéticos; no es evidencia Android.
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { realSQLite } from './helpers/realSQLite';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';
import { createDriverSimulator } from './helpers/c3a/driverSimulator';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
type Fs = {
  mkdtempSync: (prefix: string) => string; rmSync: (target: string, options: { recursive: boolean; force: boolean }) => void;
  existsSync: (file: string) => boolean; readFileSync: (file: string) => Uint8Array; unlinkSync: (file: string) => void;
  writeFileSync: (file: string, data: string | Uint8Array) => void; readdirSync: (dir: string) => string[];
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array) => { digest: (e: 'hex') => string } } };
type Sqlite = new (f: string, o?: { readOnly: boolean }) => { prepare: (s: string) => { all: () => Record<string, unknown>[] }; close: () => void };
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: Sqlite };
const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const LEGACY = 'smartfin.db';
const REQUIRED = ['accounts', 'categories', 'transactions'];

let directory: string;
let state: DeviceState;
let sqlLog: string[];
let connections: { close: () => void }[];
let inode: number;
let native: Record<string, jest.Mock>;
let simulator: ReturnType<typeof createDriverSimulator>;
let driverErrors: unknown[];
let beforeNativeOpen: ((name: string) => void) | undefined;
let nativeFailure: ((name: string) => string | null) | undefined;
let stallNativeOpen: boolean;
let quarantined: boolean;
let quarantineFails: boolean;
let lifecycle: typeof import('../src/database/sqliteDatabase');
let location: typeof import('../src/database/databaseLocation');
let managedApi: typeof import('../src/database/managedSQLite');

function inspectFile(name: string): string | null {
  const file = join(directory, name);
  if (!fs.existsSync(file)) return 'DATABASE_LOST';
  const bytes = fs.readFileSync(file);
  if (bytes.length === 0) return 'DATABASE_EMPTY';
  if (bytes.length < 16 || String.fromCharCode(...Array.from(bytes.subarray(0, 16))) !== 'SQLite format 3\u0000') return 'DATABASE_INVALID';
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN ('accounts','categories','transactions')`).all();
      return rows.length === REQUIRED.length ? null : 'SCHEMA_UNRECOGNIZED';
    } finally { db.close(); }
  } catch { return 'DATABASE_INVALID'; }
}
const refused = (error: model.Unavailable) =>
  JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });

function startProcess() {
  jest.resetModules();
  const { NativeModules, Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  state.inspect = inspectFile;
  // Process memory of SmartFinDatabaseLocation does not survive a restart.
  state.jsBindings = new Map(); state.attempts = new Map();
  native = {
    acquire: jest.fn(async () => 'owner-token'),
    checkOwner: jest.fn(async () => undefined),
    release: jest.fn(async () => undefined),
    quarantine: jest.fn(async () => {
      if (quarantineFails) throw new Error('Injected quarantine failure');
      quarantined = true; // SmartFinDatabaseCoordinator.quarantine revokes the owner token
    }),
    capture: jest.fn(async () => { throw new Error('not used'); }),
    discard: jest.fn(async () => undefined),
    resolveDatabase: jest.fn(async () => model.resolveForJs(state)),
    confirmFreshInstall: jest.fn(async (_token: string, generationId: string) => { model.confirmFreshInstall(state, generationId); }),
    releaseDatabaseBinding: jest.fn(async (_token: string, generationId: string) => { model.releaseJsBinding(state, generationId); }),
    verifyOpenedDatabase: jest.fn(async (_token: string, generationId: string) => {
      try { model.verifyOpened(state, generationId); return JSON.stringify({ status: 'verified' }); }
      catch (error) { if (!(error instanceof model.Unavailable)) throw error; return refused(error); }
    }),
    classifyOpenFailure: jest.fn(async (_token: string, attemptId: string) => refused(model.classifyOpenFailure(state, attemptId))),
  };
  // After a quarantine every call carrying the owner token is refused, as SmartFinDatabaseCoordinator.participate does.
  for (const method of ['checkOwner', 'resolveDatabase', 'confirmFreshInstall', 'releaseDatabaseBinding', 'verifyOpenedDatabase', 'classifyOpenFailure']) {
    const real = native[method]!.getMockImplementation()!;
    native[method]!.mockImplementation(async (...args: unknown[]) => {
      if (quarantined) throw new Error('Native quarantine: owner revoked');
      return real(...args);
    });
  }
  NativeModules.SmartFinDatabaseLifecycle = native;
  simulator = createDriverSimulator({
    directory,
    connect: (_name, file) => {
      const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: file });
      const connection = { database: f.database, close: () => f.native.close() };
      connections.push(connection);
      return connection;
    },
    onCreate: name => { state.files.set(name, `1:${++inode}`); },
    beforeNativeOpen: name => beforeNativeOpen?.(name),
    nativeFailure: name => nativeFailure?.(name) ?? null,
    stallNativeOpen: () => stallNativeOpen,
    onSql: sql => { sqlLog.push(sql.trim().split(/\s+/).slice(0, 3).join(' ')); },
  });
  const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
  driver.openDatabase.mockImplementation((params: Parameters<typeof simulator.openDatabase>[0],
    success: (db: SmartFinSQLiteDatabase) => void, failure: (error: unknown) => void) =>
    simulator.openDatabase(params, success, error => { driverErrors.push(error); failure(error); }));
  lifecycle = require('../src/database/sqliteDatabase');
  location = require('../src/database/databaseLocation');
  managedApi = require('../src/database/managedSQLite');
}

beforeEach(() => {
  directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r5-'));
  state = { metadata: null, journal: false, files: new Map(), metadataWrites: 0 };
  sqlLog = []; connections = []; inode = 100; driverErrors = [];
  beforeNativeOpen = undefined; nativeFailure = undefined; stallNativeOpen = false; quarantined = false; quarantineFails = false;
});
afterEach(() => {
  for (const c of connections) { try { c.close(); } catch { /* closed by production code */ } }
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* Windows locks */ }
  const { Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});

/** Synthetic SmartFin database (real schema and financial fixture) adopted by the resolver in a first process. */
async function adoptedBase() {
  const file = join(directory, LEGACY);
  const f = await financialIntegrityFixture({ managed: true, syntheticPath: file });
  await f.save({ accountId: 'card', operationType: 'Crédito', installmentCountInput: '3', amount: 300000, merchantName: 'Compra C3A r5' });
  f.native.close();
  state.files.set(LEGACY, `1:${++inode}`);
  startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
  sqlLog = []; simulator.control.opens.length = 0;
  return file;
}
const schemaStatements = () => sqlLog.filter(sql => /^(CREATE|INSERT|UPDATE|DELETE|ALTER|DROP)\b/i.test(sql));
const settle = async <T>(promise: Promise<T>, ms = 2000) => Promise.race([
  promise.then(value => ({ value }), (error: unknown) => ({ error })),
  new Promise<{ blocked: true }>(resolve => setTimeout(() => resolve({ blocked: true }), ms)),
]);
async function openRefusal() {
  const outcome = await settle(lifecycle.openSmartFinDatabase());
  if (!('error' in outcome)) throw new Error('open was not refused: ' + JSON.stringify(Object.keys(outcome)));
  return outcome.error as { code?: string; recoveryRequired?: boolean; message?: string };
}
const tick = () => new Promise<void>(resolve => setImmediate(() => resolve()));
/** Driver JS state (openDBs + native runner), resolver latch (a new call re-resolves) and Kotlin process memory. */
async function threeLayers() {
  await tick(); await tick();
  return {
    driverOpenState: Object.keys(simulator.control.openDBs).length,
    driverRunners: simulator.control.runners.size,
    kotlinBindings: state.jsBindings!.size,
    kotlinAttempts: state.attempts!.size,
  };
}
const RELEASED = { driverOpenState: 0, driverRunners: 0, kotlinBindings: 0, kotlinAttempts: 0 };

describe('C3A r5 — D-5: reproducción con el driver real simulado fielmente', () => {
  test('1-7. base registrada que desaparece entre resolución y apertura: DATABASE_LOST, estado liberado, sin creación ni migraciones; el segundo intento se rechaza sin bloqueo', async () => {
    const file = await adoptedBase();
    startProcess();
    beforeNativeOpen = () => { fs.unlinkSync(file); state.files.delete(LEGACY); };
    const error = await openRefusal();
    // 2. lo que el driver real entrega a JavaScript: solo el texto genérico; el mensaje nativo queda en logcat.
    expect(driverErrors).toHaveLength(1);
    expect(driverErrors[0]).toBeInstanceOf(Error);
    expect(driverErrors[0]).toMatchObject({ message: 'Could not open database', code: 0 });
    expect(simulator.control.nativeLog.at(-1)).toContain('SmartFin: registered database missing; not created');
    // 3. conversión tipada, sin depender del texto del driver.
    expect(error).toMatchObject({ name: 'DatabaseResolutionError', code: 'DATABASE_LOST', recoveryRequired: true });
    expect(native.classifyOpenFailure).toHaveBeenCalledTimes(1);
    // 4. liberación en las tres capas.
    expect(await threeLayers()).toEqual(RELEASED);
    // 6-7. nada creado, nada migrado; los metadatos no cambian.
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.readdirSync(directory)).toEqual([]);
    expect(schemaStatements()).toEqual([]);
    expect(state.metadataWrites).toBe(1);
    // 5. segundo intento con el archivo ausente: nueva resolución explícita, rechazo tipado, sin bloqueo ni driver.
    const opens = simulator.control.opens.length;
    const second = await openRefusal();
    expect(second).toMatchObject({ code: 'DATABASE_LOST', recoveryRequired: true });
    expect(native.resolveDatabase).toHaveBeenCalledTimes(2);
    expect(simulator.control.opens.length).toBe(opens);
    expect(await threeLayers()).toEqual(RELEASED);
    expect(fs.readdirSync(directory)).toEqual([]);
    // No se interpreta como instalación nueva: los metadatos siguen describiendo la generación registrada.
    expect(JSON.parse(state.metadata!).activeGeneration).toMatchObject({ status: 'active', fileName: LEGACY });
  });

  test('2b. el texto genérico del driver nunca se convierte por sí solo en DATABASE_LOST', () => {
    const source = String(fs.readFileSync('src/database/sqliteDatabase.ts'));
    expect(source).not.toMatch(/registered database missing/);
    expect(source).not.toMatch(/Could not open database/);
  });
});

describe('C3A r5 — D-5: clasificación de otras causas (nunca DATABASE_LOST sin evidencia)', () => {
  test('8. archivo corrupto (sobrescrito en el sitio, misma identidad): DATABASE_INVALID; el archivo se conserva', async () => {
    const file = await adoptedBase();
    startProcess();
    beforeNativeOpen = () => { fs.writeFileSync(file, 'not a SQLite database, overwritten in place'); };
    const error = await openRefusal();
    expect(error).toMatchObject({ code: 'DATABASE_INVALID', recoveryRequired: true });
    expect(String(fs.readFileSync(file))).toBe('not a SQLite database, overwritten in place');
    expect(await threeLayers()).toEqual(RELEASED);
    expect(schemaStatements()).toEqual([]);
  });

  test.each([
    ['permisos (stat EACCES)', { statError: () => 'EACCES' as const }, 'DATABASE_ACCESS_DENIED'],
    ['permisos (sin lectura/escritura)', { accessible: () => false }, 'DATABASE_ACCESS_DENIED'],
    ['E/S (stat EIO)', { statError: () => 'EIO' as const }, 'DATABASE_IO_ERROR'],
    ['E/S (lectura de cabecera)', { readFails: () => true }, 'DATABASE_IO_ERROR'],
    ['causa desconocida (archivo intacto)', {}, 'DATABASE_OPEN_FAILED'],
  ])('9-11. %s ⇒ %s', async (_label, injected, code) => {
    const file = await adoptedBase();
    const before = sha256(file);
    startProcess();
    nativeFailure = () => 'android.database.sqlite.SQLiteException: injected native failure';
    Object.assign(state, injected);
    const error = await openRefusal();
    expect(error).toMatchObject({ code, recoveryRequired: true });
    expect(error.code).not.toBe('DATABASE_LOST');
    expect(await threeLayers()).toEqual(RELEASED);
    expect(sha256(file)).toBe(before);
    expect(schemaStatements()).toEqual([]);
  });

  test('18. instalación nueva: un fallo del driver al crear es DATABASE_OPEN_FAILED; la siguiente apertura reanuda la misma generación', async () => {
    startProcess();
    nativeFailure = () => 'android.database.sqlite.SQLiteCantOpenDatabaseException: injected';
    const error = await openRefusal();
    expect(error).toMatchObject({ code: 'DATABASE_OPEN_FAILED' });
    expect(await threeLayers()).toEqual(RELEASED);
    const generation = JSON.parse(state.metadata!).activeGeneration;
    expect(generation.status).toBe('initializing');
    nativeFailure = undefined;
    const db = await lifecycle.openSmartFinDatabase();
    expect(managedApi.sqliteConnectionState(db)!.binding!.generationId).toBe(generation.generationId);
    expect(JSON.parse(state.metadata!).activeGeneration).toMatchObject({ status: 'active', generationId: generation.generationId });
    await lifecycle.closeSmartFinDatabase();
    expect(state.jsBindings!.size).toBe(0);
  });
});

describe('C3A r5 — D-5: correlación con la tentativa y limpieza', () => {
  test('12. dos tentativas concurrentes con resultados distintos: la primera falla (clasificada), la segunda abre; ninguna afecta a la otra', async () => {
    await adoptedBase();
    startProcess();
    let failures = 1;
    nativeFailure = () => (failures-- > 0 ? 'android.database.sqlite.SQLiteDatabaseLockedException: injected once' : null);
    const [first, second] = await Promise.allSettled([lifecycle.openSmartFinDatabase(), lifecycle.openSmartFinDatabase()]);
    expect(first).toMatchObject({ status: 'rejected', reason: { code: 'DATABASE_OPEN_FAILED' } });
    expect(second.status).toBe('fulfilled');
    const db = (second as PromiseFulfilledResult<SmartFinSQLiteDatabase>).value;
    const [rows] = await db.executeSql('SELECT count(*) AS n FROM accounts');
    expect(rows.rows.item(0).n).toBeGreaterThan(0);
    expect(state.jsBindings!.size).toBe(1); // only the successful attempt stays bound
    await lifecycle.closeSmartFinDatabase();
    expect(state.jsBindings!.size).toBe(0);
  });

  test('12c. carrera del driver (ruta O4): un reintento inmediato que encuentra el hilo nativo moribundo termina en un fallo controlado, sin SQL ni espera ilimitada', async () => {
    const file = await adoptedBase();
    const before = sha256(file);
    startProcess();
    let failures = 1;
    nativeFailure = () => (failures-- > 0 ? 'android.database.sqlite.SQLiteDatabaseLockedException: injected once' : null);
    simulator.control.runnerLingers = true;
    expect(await openRefusal()).toMatchObject({ code: 'DATABASE_OPEN_FAILED' });
    const started = Date.now();
    const outcome = await settle(lifecycle.openSmartFinDatabase(), 30000);
    expect(outcome).toMatchObject({ error: { message: 'SQLite structure verification receipt timed out' } });
    expect(Date.now() - started).toBeLessThan(25000);
    expect(native.quarantine).toHaveBeenCalled();
    expect(sqlLog).toEqual([]); // the dead runner never executed anything
    expect(schemaStatements()).toEqual([]);
    expect(sha256(file)).toBe(before);
    // Restart required: the quarantine revoked the owner (Kotlin refuses it) and the JS latch keeps the timeout.
    const opens = simulator.control.opens.length;
    const resolutions = native.resolveDatabase!.mock.calls.length;
    await expect(lifecycle.openSmartFinDatabase()).rejects.toThrow(/owner revoked|structure verification receipt timed out/);
    expect(simulator.control.opens.length).toBe(opens);
    expect(native.resolveDatabase).toHaveBeenCalledTimes(resolutions);
    // The quarantine revoked the owner: like Kotlin, the binding stays recorded (fail-closed until the process restarts).
    expect(state.jsBindings!.size).toBe(1);
  }, 40000);

  test.each([
    ['la cuarentena funciona', false, 'SQLite opening receipt timed out'],
    ['la cuarentena también falla', true, 'Injected quarantine failure'],
  ])('12d. apertura sin respuesta del driver (%s): no se clasifica, el vínculo sigue registrado y la apertura queda bloqueada hasta reiniciar', async (_label, failQuarantine, message) => {
    await adoptedBase();
    startProcess();
    stallNativeOpen = true; quarantineFails = failQuarantine;
    const outcome = await settle(lifecycle.openSmartFinDatabase(), 20000);
    expect(outcome).toMatchObject({ error: { message } });
    expect(native.classifyOpenFailure).not.toHaveBeenCalled();
    expect(native.quarantine).toHaveBeenCalled();
    expect(state.jsBindings!.size).toBe(1); // the native open may still finish: never reported as released
    // Restart required: a working quarantine revoked the owner; a failed one leaves the JS latch with its error.
    await expect(lifecycle.openSmartFinDatabase()).rejects.toThrow(failQuarantine ? message : /owner revoked/);
    expect(native.resolveDatabase).toHaveBeenCalledTimes(1);
    expect(simulator.control.opens).toHaveLength(1);
  }, 40000);

  test('12e. un error síncrono del driver (no notificado por su callback de error) no se clasifica y queda bloqueado', async () => {
    await adoptedBase();
    startProcess();
    const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
    driver.openDatabase.mockImplementationOnce(() => { throw new Error('Injected synchronous driver failure'); });
    await expect(lifecycle.openSmartFinDatabase()).rejects.toThrow('Injected synchronous driver failure');
    expect(native.classifyOpenFailure).not.toHaveBeenCalled();
    await expect(lifecycle.openSmartFinDatabase()).rejects.toThrow('Injected synchronous driver failure');
    expect(native.resolveDatabase).toHaveBeenCalledTimes(1);
  });

  test('12b. especificación Kotlin: la clasificación de una tentativa no toca el vínculo ni el registro de otra', () => {
    const local: DeviceState = { metadata: null, journal: false, files: new Map([[LEGACY, '1:7']]), metadataWrites: 0, inspect: () => null };
    const a = JSON.parse(model.resolveForJs(local)).attemptId as string; // adoption
    const b = JSON.parse(model.resolveForJs(local)).attemptId as string;
    expect(a).not.toBe(b);
    expect(model.classifyOpenFailure(local, a)).toMatchObject({ code: 'DATABASE_OPEN_FAILED' });
    expect([...local.jsBindings!.keys()]).toEqual([b]);
    expect([...local.attempts!.keys()]).toEqual([b]);
    local.files.delete(LEGACY);
    expect(model.classifyOpenFailure(local, b)).toMatchObject({ code: 'DATABASE_LOST' });
    expect(model.openJsBinding(local)).toBeNull();
  });

  test('13. limpieza repetida: la clasificación se consume, el mapa no crece y una tentativa desalojada nunca es DATABASE_LOST', async () => {
    const file = await adoptedBase();
    startProcess();
    nativeFailure = () => 'android.database.sqlite.SQLiteException: injected';
    for (let i = 0; i < 12; i++) expect(await openRefusal()).toMatchObject({ code: 'DATABASE_OPEN_FAILED' });
    expect(await threeLayers()).toEqual(RELEASED);
    // The same attempt classified twice: the second read finds nothing (consumed).
    const local: DeviceState = { metadata: state.metadata, journal: false, files: new Map(state.files), metadataWrites: 0, inspect: () => null };
    const id = JSON.parse(model.resolveForJs(local)).attemptId as string;
    expect(model.classifyOpenFailure(local, id).code).toBe('DATABASE_OPEN_FAILED');
    expect(model.classifyOpenFailure(local, id).code).toBe('OPEN_ATTEMPT_UNKNOWN');
    // Bounded: attempts beyond MAX_OPEN_ATTEMPTS evict the eldest, whose later failure is unknown, never a loss.
    const ids = Array.from({ length: model.MAX_OPEN_ATTEMPTS + 1 }, () => JSON.parse(model.resolveForJs(local)).attemptId as string);
    expect(local.attempts!.size).toBe(model.MAX_OPEN_ATTEMPTS);
    local.files.delete(LEGACY);
    expect(model.classifyOpenFailure(local, ids[0]!).code).toBe('OPEN_ATTEMPT_UNKNOWN');
    expect(model.classifyOpenFailure(local, ids[1]!).code).toBe('DATABASE_LOST');
    expect(fs.existsSync(file)).toBe(true);
  });

  test('14. una conexión válida (otra base del driver) no se ve afectada por el fallo de apertura', async () => {
    const file = await adoptedBase();
    startProcess();
    const other = await new Promise<SmartFinSQLiteDatabase>((resolve, reject) => {
      void simulator.openDatabase({ name: 'c3a-other.db', location: 'default' }, resolve, reject);
    });
    await other.executeSql('CREATE TABLE t(id INTEGER)');
    await other.executeSql('INSERT INTO t VALUES (1)');
    beforeNativeOpen = name => { if (name === LEGACY) { fs.unlinkSync(file); state.files.delete(LEGACY); } };
    expect(await openRefusal()).toMatchObject({ code: 'DATABASE_LOST' });
    const [rows] = await other.executeSql('SELECT count(*) AS n FROM t');
    expect(rows.rows.item(0).n).toBe(1);
    expect(simulator.control.openDBs).toEqual({ 'c3a-other.db': 'OPEN' });
    await other.close();
  });
});

describe('C3A r5 — D-5 no debilita D-2 ni la recuperación pendiente', () => {
  test('15. una generación invalidada sigue bloqueada después de liberar una apertura fallida', async () => {
    const file = await adoptedBase();
    const bytes = fs.readFileSync(file);
    const registered = state.files.get(LEGACY)!;
    startProcess();
    const generationId = JSON.parse(state.metadata!).activeGeneration.generationId as string;
    beforeNativeOpen = () => { location.invalidateDatabaseGeneration(generationId); fs.unlinkSync(file); state.files.delete(LEGACY); };
    expect(await openRefusal()).toMatchObject({ code: 'DATABASE_LOST' });
    expect(await threeLayers()).toEqual(RELEASED);
    // The same file comes back (same identity): resolution accepts it, but the invalidated generation is never reopened.
    beforeNativeOpen = undefined;
    fs.writeFileSync(file, bytes); state.files.set(LEGACY, registered);
    const opens = simulator.control.opens.length;
    for (let i = 0; i < 2; i++) expect(await openRefusal()).toMatchObject({ code: 'GENERATION_INVALIDATED' });
    expect(simulator.control.opens.length).toBe(opens);
    expect(state.jsBindings!.size).toBe(0);
  });

  test('16-17. recuperación pendiente: la clasificación es RESTORE_PENDING (no pérdida), sin estado nuevo; Worker y receptor siguen sin abrir', async () => {
    const file = await adoptedBase();
    startProcess();
    beforeNativeOpen = () => { state.journal = true; fs.unlinkSync(file); state.files.delete(LEGACY); };
    const writes = state.metadataWrites;
    expect(await openRefusal()).toMatchObject({ code: 'RESTORE_PENDING', retryable: true, recoveryRequired: true });
    expect(state.metadataWrites).toBe(writes);
    expect(await threeLayers()).toEqual(RELEASED);
    const worker = (() => { try { model.withDatabaseFile(state); } catch (error) { return error as model.Unavailable; } return undefined; })();
    expect(worker).toMatchObject({ code: 'RESTORE_PENDING' });
    expect(model.workerResult(worker!)).toBe('retry');
  });

  test('D-1. sin cambios: una base registrada vacía o ajena se sigue rechazando antes del driver', async () => {
    const file = await adoptedBase();
    fs.writeFileSync(file, '');
    startProcess();
    expect(await openRefusal()).toMatchObject({ code: 'DATABASE_EMPTY' });
    expect(simulator.control.opens).toEqual([]);
    expect(native.classifyOpenFailure).not.toHaveBeenCalled();
  });
});
