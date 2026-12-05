// C3A r2: corrección de D-1 (apertura de bases incorrectas), D-2 (estado tras invalidar) y D-4 (formatVersion estricto).
// Escrita ANTES de corregir para reproducir los defectos. Mismo arnés que databaseResolverC3A.test.ts: código JS de
// producción real, SQLite real en archivos temporales y un sustituto Node del módulo nativo que delega en la
// especificación ejecutable de SmartFinDatabaseLocation.kt (helpers/c3a/locationModel.ts). El sustituto del driver
// reproduce el parche SmartFin del driver Android: con `smartfinOpenExisting` abre sin CREATE y rechaza un archivo ausente.
// Solo datos sintéticos. Nada de esto es evidencia de Android.
import { realSQLite } from './helpers/realSQLite';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { contentFingerprint } from './helpers/c2/contentFingerprint';
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';
// C3A r5 (D-5): the driver stand-in is now the faithful simulator (an open failure only yields 'Could not open database')
// and the native stand-in delegates to the Kotlin specification, attempts and bindings included.
import { createDriverSimulator } from './helpers/c3a/driverSimulator';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
type Fs = {
  mkdtempSync: (prefix: string) => string; rmSync: (target: string, options: { recursive: boolean; force: boolean }) => void;
  existsSync: (file: string) => boolean; readFileSync: (file: string) => Uint8Array; unlinkSync: (file: string) => void;
  writeFileSync: (file: string, data: string | Uint8Array) => void; copyFileSync: (a: string, b: string) => void;
  statSync: (file: string) => { size: number }; renameSync: (a: string, b: string) => void;
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array) => { digest: (e: 'hex') => string } } };
type Sqlite = new (f: string, o?: { readOnly: boolean }) => {
  prepare: (s: string) => { all: () => Record<string, unknown>[] }; exec: (s: string) => void; close: () => void };
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: Sqlite };
const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const LEGACY = 'smartfin.db';
const REQUIRED = ['accounts', 'categories', 'transactions'];

// Functions added by the fix are looked up dynamically so the reproduction runs against the code before the fix.
type Verify = (state: DeviceState, generationId: string) => void;
type ActiveFile = (state: DeviceState, expected: string | null) => string;
const modelVerifyOpened = () => Reflect.get(model, 'verifyOpened') as Verify | undefined;
const modelActiveFile = () => Reflect.get(model, 'activeFile') as ActiveFile | undefined;
const device = (changes: Partial<DeviceState> = {}): DeviceState =>
  ({ metadata: null, journal: false, files: new Map(), metadataWrites: 0, ...changes });
const metadataFor = (fileName: string, identity: string, format: unknown = 1) => JSON.stringify({ formatVersion: format,
  installationId: '00000000-0000-4000-8000-0000000000a1', datasetId: '00000000-0000-4000-8000-0000000000a2', locationEpoch: 1,
  activeGeneration: { generationId: '00000000-0000-4000-8000-0000000000a3', fileName, status: 'active', origin: 'legacyAdoption', fileIdentity: identity } });
const refusal = (operation: () => unknown) => { try { operation(); } catch (error) { return error as model.Unavailable; } throw new Error('expected refusal'); };

let directory: string;
let state: DeviceState;
let driverOpens: { name: string; openExisting: boolean }[];
let sqlLog: string[];
let connections: ReturnType<typeof realSQLite>[];
let inode: number;
/** Generation still bound on the native side (SmartFinDatabaseLocation.openJsBinding). */
const jsBound = () => model.openJsBinding(state);
let afterResolve: (() => void) | undefined;
let driverIgnoresOpenExisting: boolean;
let createdIdentity: string | undefined;
let native: Record<string, jest.Mock>;
let lifecycle: typeof import('../src/database/sqliteDatabase');
let location: typeof import('../src/database/databaseLocation');
let managedApi: typeof import('../src/database/managedSQLite');

/** Read-only content check of a real file, same rules as SmartFinDatabaseLocation.inspect (Kotlin). */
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

function startProcess() {
  jest.resetModules();
  const { NativeModules, Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  state.inspect = inspectFile;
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
      const verify = modelVerifyOpened();
      if (!verify) throw new Error('verifyOpened not implemented');
      try { verify(state, generationId); return JSON.stringify({ status: 'verified' }); }
      catch (error) {
        if (!(error instanceof model.Unavailable)) throw error;
        return JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });
      }
    }),
  };
  NativeModules.SmartFinDatabaseLifecycle = native;
  state.jsBindings = new Map(); state.attempts = new Map(); // process memory of SmartFinDatabaseLocation
  const simulator = createDriverSimulator({
    directory,
    connect: (_name, file) => {
      const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: file }); connections.push(f);
      return { database: f.database, close: () => f.native.close() };
    },
    onCreate: name => { state.files.set(name, createdIdentity ?? '1:' + ++inode); }, // CREATE_IF_NECESSARY
    ignoreOpenExisting: () => driverIgnoresOpenExisting,
    onSql: sql => { sqlLog.push(sql.trim().split(/s+/).slice(0, 3).join(' ')); },
  });
  driverOpens = simulator.control.opens;
  const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
  driver.openDatabase.mockImplementation(simulator.openDatabase);
  lifecycle = require('../src/database/sqliteDatabase');
  location = require('../src/database/databaseLocation');
  managedApi = require('../src/database/managedSQLite');
}

beforeEach(() => {
  directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r2-'));
  state = device(); driverOpens = []; sqlLog = []; connections = []; inode = 100;
  afterResolve = undefined; driverIgnoresOpenExisting = false; createdIdentity = undefined;
});
afterEach(() => {
  for (const f of connections) { try { f.native.close(); } catch { /* closed by production code */ } }
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* Windows locks */ }
  const { Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});

// Test 11 builds two file-backed SmartFin bases (schema, migrations and a 3-installment purchase each) and opens them
// three times: 2,1–2,5 s alone on Windows (2026-12-05), and it exceeded Jest's 5 s default once in a full `--runInBand`
// run (fase 1b, etapa 1b.3). 20 s keeps an ~8x margin without hiding a hang. Only this test gets it.
const SLOW_TWO_BASES_TIMEOUT_MS = 20_000;

/** Synthetic SmartFin database (real schema, real financial fixture) at `name`, registered with a new identity. */
async function smartfinBase(name = LEGACY) {
  const file = join(directory, name);
  const f = await financialIntegrityFixture({ managed: true, syntheticPath: file });
  await f.save({ accountId: 'card', operationType: 'Crédito', installmentCountInput: '3', amount: 300000, merchantName: 'Compra C3A r2' });
  f.native.close();
  state.files.set(name, `1:${++inode}`);
  return file;
}
function foreignSqlite(file: string) {
  const db = new DatabaseSync(file); db.exec('CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes(body) VALUES (\'x\');'); db.close();
}
const appTables = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => String(r.name)); }
  finally { db.close(); }
};
const schemaStatements = () => sqlLog.filter(sql => /^(CREATE|INSERT|UPDATE|DELETE|ALTER|DROP)\b/i.test(sql));
async function openError() {
  startProcess();
  return lifecycle.openSmartFinDatabase().then(() => { throw new Error('open accepted'); }, (reason: unknown) => reason as { code?: string; recoveryRequired?: boolean });
}

// ─── D-1: instalaciones registradas y heredadas ──────────────────────────────
describe('C3A r2 — D-1: nunca abrir ni inicializar una base incorrecta', () => {
  test('1. instalación nueva legítima: crea con CREATE, verifica la base abierta y confirma después del esquema', async () => {
    startProcess();
    await lifecycle.openSmartFinDatabase();
    expect(driverOpens).toEqual([{ name: LEGACY, openExisting: false }]);
    expect(native.verifyOpenedDatabase).toHaveBeenCalledTimes(1);
    expect(native.confirmFreshInstall).toHaveBeenCalledTimes(1);
    expect(JSON.parse(state.metadata!).activeGeneration).toMatchObject({ status: 'active', fileIdentity: '1:101' });
  });

  test('2. instalación registrada válida: se abre sin CREATE y se verifica antes de cualquier sentencia de esquema', async () => {
    const file = await smartfinBase();
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase(); // adopción
    const before = { sha: sha256(file), fingerprint: contentFingerprint(file).digest };
    sqlLog = []; driverOpens.length = 0;
    startProcess(); await lifecycle.openSmartFinDatabase();
    expect(driverOpens).toEqual([{ name: LEGACY, openExisting: true }]);
    expect(native.verifyOpenedDatabase).toHaveBeenCalledTimes(1);
    expect(sqlLog[0]).toMatch(/^SELECT/); // the structure check precedes every CREATE / migration
    await lifecycle.closeSmartFinDatabase();
    expect(contentFingerprint(file).digest).toBe(before.fingerprint);
    expect(sha256(file)).toBe(before.sha);
  });

  test('3. instalación registrada con base desaparecida: DATABASE_LOST sin invocar el driver ni crear archivo', async () => {
    state.metadata = metadataFor(LEGACY, '1:1');
    const error = await openError();
    expect(error).toMatchObject({ code: 'DATABASE_LOST', recoveryRequired: true });
    expect(driverOpens).toEqual([]);
    expect(fs.existsSync(join(directory, LEGACY))).toBe(false);
  });

  test('4. instalación registrada con archivo de cero bytes: DATABASE_EMPTY; el archivo se conserva intacto', async () => {
    fs.writeFileSync(join(directory, LEGACY), ''); state.files.set(LEGACY, '1:7'); state.metadata = metadataFor(LEGACY, '1:7');
    const error = await openError();
    expect(error).toMatchObject({ code: 'DATABASE_EMPTY', recoveryRequired: true });
    expect(driverOpens).toEqual([]);
    expect(fs.statSync(join(directory, LEGACY)).size).toBe(0);
  });

  test('5. base heredada válida sin metadatos: adopción sin alterar bytes ni historial', async () => {
    const file = await smartfinBase();
    const before = sha256(file);
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    expect(JSON.parse(state.metadata!).activeGeneration).toMatchObject({ origin: 'legacyAdoption', status: 'active' });
    expect(sha256(file)).toBe(before);
  });

  test('6. base heredada vacía sin metadatos: no se asume instalación nueva; bloquea y conserva el archivo', async () => {
    fs.writeFileSync(join(directory, LEGACY), ''); state.files.set(LEGACY, '1:8');
    const error = await openError();
    expect(error).toMatchObject({ code: 'DATABASE_EMPTY', recoveryRequired: true });
    expect(state.metadata).toBeNull();
    expect(state.metadataWrites).toBe(0);
    expect(driverOpens).toEqual([]);
    expect(fs.statSync(join(directory, LEGACY)).size).toBe(0);
  });

  test('6b. base heredada que no es SQLite o con esquema ajeno: bloquea sin metadatos y sin modificarla', async () => {
    fs.writeFileSync(join(directory, LEGACY), 'not a database at all, just text'); state.files.set(LEGACY, '1:9');
    const invalid = sha256(join(directory, LEGACY));
    expect(await openError()).toMatchObject({ code: 'DATABASE_INVALID' });
    expect(sha256(join(directory, LEGACY))).toBe(invalid);
    fs.unlinkSync(join(directory, LEGACY)); foreignSqlite(join(directory, LEGACY));
    const foreign = sha256(join(directory, LEGACY));
    expect(await openError()).toMatchObject({ code: 'SCHEMA_UNRECOGNIZED' });
    expect(sha256(join(directory, LEGACY))).toBe(foreign);
    expect(state.metadata).toBeNull();
    expect(driverOpens).toEqual([]);
  });

  test('7. archivo sustituido entre resolución y apertura: FILE_IDENTITY_MISMATCH sin ejecutar esquema ni migraciones', async () => {
    const file = await smartfinBase();
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    const other = await smartfinBase('replacement.db');
    afterResolve = () => { fs.renameSync(other, file); state.files.delete('replacement.db'); state.files.set(LEGACY, `1:${++inode}`); };
    sqlLog = [];
    const error = await openError();
    expect(error).toMatchObject({ code: 'FILE_IDENTITY_MISMATCH', recoveryRequired: true });
    expect(schemaStatements()).toEqual([]);
    expect(native.releaseDatabaseBinding).toHaveBeenCalled();
    expect(jsBound()).toBeNull();
  });

  test('8. archivo eliminado entre resolución y apertura: el driver no lo crea; DATABASE_LOST tipado', async () => {
    const file = await smartfinBase();
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    afterResolve = () => { fs.unlinkSync(file); state.files.delete(LEGACY); };
    const error = await openError();
    expect(error).toMatchObject({ code: 'DATABASE_LOST', recoveryRequired: true });
    expect(fs.existsSync(file)).toBe(false);
    expect(driverOpens.at(-1)).toEqual({ name: LEGACY, openExisting: true });
    expect(jsBound()).toBeNull();
  });

  test.each([
    ['con identidad nueva', false],
    ['reutilizando el inodo registrado', true],
  ])('8b. aunque un driver sin parche creara la base en la carrera (%s), no se ejecuta ninguna migración sobre ella', async (_label, reuse) => {
    const file = await smartfinBase();
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    driverIgnoresOpenExisting = true;
    if (reuse) createdIdentity = state.files.get(LEGACY);
    afterResolve = () => { fs.unlinkSync(file); state.files.delete(LEGACY); };
    sqlLog = [];
    const error = await openError();
    expect(['FILE_IDENTITY_MISMATCH', 'DATABASE_EMPTY', 'SCHEMA_UNRECOGNIZED']).toContain(error.code);
    if (reuse) expect(error.code).not.toBe('FILE_IDENTITY_MISMATCH');
    expect(schemaStatements()).toEqual([]);
    expect(fs.existsSync(file) ? appTables(file) : []).toEqual([]); // the accidental file never receives the financial schema
    expect(jsBound()).toBeNull();
  });

  test('9. archivo registrado con esquema incorrecto: SCHEMA_UNRECOGNIZED sin abrir para escribir', async () => {
    foreignSqlite(join(directory, LEGACY)); state.files.set(LEGACY, '1:21'); state.metadata = metadataFor(LEGACY, '1:21');
    const before = sha256(join(directory, LEGACY));
    expect(await openError()).toMatchObject({ code: 'SCHEMA_UNRECOGNIZED', recoveryRequired: true });
    expect(driverOpens).toEqual([]);
    expect(sha256(join(directory, LEGACY))).toBe(before);
  });

  test('10. archivo nuevo que reutiliza el nombre (otra identidad): FILE_IDENTITY_MISMATCH antes del driver', async () => {
    await smartfinBase();
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    fs.unlinkSync(join(directory, LEGACY)); state.files.delete(LEGACY);
    await smartfinBase(); // same name, new identity
    driverOpens.length = 0;
    expect(await openError()).toMatchObject({ code: 'FILE_IDENTITY_MISMATCH' });
    expect(driverOpens).toEqual([]);
  });

  test('11. reutilización de inodo: un archivo vacío con la identidad registrada se rechaza; otra base SmartFin válida con la misma identidad NO es distinguible (límite documentado)', async () => {
    await smartfinBase();
    startProcess(); await lifecycle.openSmartFinDatabase(); await lifecycle.closeSmartFinDatabase();
    const registered = state.files.get(LEGACY)!;
    fs.unlinkSync(join(directory, LEGACY));
    fs.writeFileSync(join(directory, LEGACY), ''); state.files.set(LEGACY, registered);
    expect(await openError()).toMatchObject({ code: 'DATABASE_EMPTY' });
    fs.unlinkSync(join(directory, LEGACY));
    await smartfinBase(); state.files.set(LEGACY, registered);
    startProcess();
    // Límite: sin identidad persistente de dataset dentro de la base, esta sustitución con reutilización de inodo se acepta.
    await expect(lifecycle.openSmartFinDatabase()).resolves.toBeDefined();
    await lifecycle.closeSmartFinDatabase();
  }, SLOW_TWO_BASES_TIMEOUT_MS);

  test('12-13. escritura legítima, cierre y reapertura: misma generación e identidad, sin falsos bloqueos', async () => {
    await smartfinBase();
    startProcess();
    const db = await lifecycle.openSmartFinDatabase();
    const generation = managedApi.sqliteConnectionState(db)!.binding!.generationId;
    await db.executeSql(`UPDATE accounts SET name = name WHERE id = 'bank'`);
    await lifecycle.closeSmartFinDatabase();
    for (let i = 0; i < 2; i++) {
      startProcess();
      const again = await lifecycle.openSmartFinDatabase();
      expect(managedApi.sqliteConnectionState(again)!.binding!.generationId).toBe(generation);
      await lifecycle.closeSmartFinDatabase();
    }
    expect(state.metadataWrites).toBe(1);
  });
});

// ─── D-2: conexión invalidada ────────────────────────────────────────────────
describe('C3A r2 — D-2: estado coherente tras GENERATION_INVALIDATED', () => {
  test('14-16. lectura y escritura rechazadas; reapertura rechazada sin dejar vínculo nativo; reintentos coherentes', async () => {
    const file = await smartfinBase();
    startProcess();
    const old = await lifecycle.openSmartFinDatabase();
    const generationId = managedApi.sqliteConnectionState(old)!.binding!.generationId;
    const before = sha256(file);
    location.invalidateDatabaseGeneration(generationId);
    await expect((async () => old.executeSql('SELECT 1'))()).rejects.toThrow('obsolete database generation');
    await expect((async () => old.executeSql(`UPDATE accounts SET name = 'x' WHERE id = 'bank'`))()).rejects.toThrow('obsolete database generation');
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(lifecycle.openSmartFinDatabase()).rejects.toMatchObject({ code: 'GENERATION_INVALIDATED', recoveryRequired: true });
      expect(jsBound()).toBeNull(); // no misleading "open connection" left on the native side
      expect(managedApi.sqliteConnectionState(old)?.status).toBe('closed');
    }
    await expect((async () => old.executeSql('SELECT 1'))()).rejects.toThrow();
    expect(driverOpens.length).toBe(1);
    expect(sha256(file)).toBe(before);
  });
});

// ─── D-4 y componentes nativos (especificación) ──────────────────────────────
describe('C3A r2 — D-4 y componentes nativos (especificación ejecutable)', () => {
  test.each([
    ['cadena "1"', '"1"'], ['1.5', '1.5'], ['booleano', 'true'], ['null', 'null'], ['fuera de rango', '1e400'],
    ['entero enorme', '4294967297'], ['futura', '2'], ['negativa', '-1'], ['objeto', '{}'],
  ])('17. formatVersion %s ⇒ METADATA_UNSUPPORTED, sin escribir ni abrir', (_label, literal) => {
    const metadata = metadataFor(LEGACY, '1:1').replace('"formatVersion":1', `"formatVersion":${literal}`);
    for (const policy of ['RECOVERY_OWNER', 'NO_RECOVERY'] as const) {
      const local = device({ metadata, files: new Map([[LEGACY, '1:1']]) });
      expect(refusal(() => model.resolve(local, policy))).toMatchObject({ code: 'METADATA_UNSUPPORTED', recoveryRequired: true });
      expect(local.metadata).toBe(metadata);
    }
  });

  test('17b. Kotlin interpreta formatVersion sin conversión implícita (solo Int 1)', () => {
    const source = String(fs.readFileSync(join('android/app/src/main/java/com/smartfin/SmartFinDatabaseLocation.kt')));
    expect(source).not.toMatch(/optInt\("formatVersion"/);
    expect(source).toMatch(/val version = value\.opt\("formatVersion"\)/);
    expect(source).toMatch(/version !is Int \|\| version != FORMAT_VERSION/);
  });

  test('18. WorkManager antes de JS: nunca inicializa; base vacía, inválida o ajena ⇒ fallo permanente sin abrir', () => {
    expect(model.withDatabaseFile(device())).toBeNull();
    for (const [code, content] of [['DATABASE_EMPTY', 'empty'], ['DATABASE_INVALID', 'invalid'], ['SCHEMA_UNRECOGNIZED', 'foreign']] as const) {
      const local = device({ metadata: metadataFor(LEGACY, '1:1'), files: new Map([[LEGACY, '1:1']]), inspect: () => code });
      const error = refusal(() => model.withDatabaseFile(local));
      expect({ code: error.code, worker: model.workerResult(error), content }).toEqual({ code, worker: 'failure', content });
    }
  });

  test('19. receptor con recuperación pendiente: RESTORE_PENDING reintentable, sin abrir ni encolar trabajo distinto', () => {
    const local = device({ journal: true, metadata: metadataFor(LEGACY, '1:1'), files: new Map([[LEGACY, '1:1']]) });
    const error = refusal(() => model.withDatabaseFile(local));
    expect(error).toMatchObject({ code: 'RESTORE_PENDING', retryable: true });
    expect(model.workerResult(error)).toBe('retry');
  });

  test('20. el respaldo lee solo la generación activa descrita, y nunca una base vacía o ajena', () => {
    const activeFile = modelActiveFile();
    expect(activeFile).toBeDefined();
    const local = device({ metadata: metadataFor(LEGACY, '1:1'), files: new Map([[LEGACY, '1:1']]), inspect: () => null });
    expect(activeFile!(local, '00000000-0000-4000-8000-0000000000a3')).toBe(LEGACY);
    expect(() => activeFile!(local, '00000000-0000-4000-8000-0000000000ff')).toThrow('Active generation changed');
    local.inspect = () => 'DATABASE_EMPTY';
    expect(refusal(() => activeFile!(local, null))).toMatchObject({ code: 'DATABASE_EMPTY' });
    const snapshot = String(fs.readFileSync(join('android/app/src/main/java/com/smartfin/SmartFinLocalSnapshot.kt')));
    expect(snapshot).toMatch(/SmartFinDatabaseLocation\.activeFile\(context, expected\.optString\("generationId"\)/);
  });
});
