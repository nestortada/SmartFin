// C3A r7 §6: the r6 observation "the driver created and opened the file of a new generation before JS refused the change".
// Same harness as the D-5 tests (databaseOpenFailureC3AR5): real production JS (sqliteDatabase, databaseLocation,
// managedSQLite), real SQLite files, the FAITHFUL driver simulator and the executable spec of SmartFinDatabaseLocation.kt.
// Capa: Node. Synthetic data only. It characterizes the behavior (no production change); it is not Android evidence: the
// Android framework writes its own android_metadata table on open, which this simulator does not model.
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { realSQLite } from './helpers/realSQLite';
import { FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';
import { createDriverSimulator } from './helpers/c3a/driverSimulator';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
type Fs = {
  mkdtempSync: (prefix: string) => string; rmSync: (target: string, options: { recursive: boolean; force: boolean }) => void;
  existsSync: (file: string) => boolean; readFileSync: (file: string) => Uint8Array; unlinkSync: (file: string) => void;
  readdirSync: (dir: string) => string[]; statSync: (file: string) => { size: number };
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
type Sqlite = new (f: string, o?: { readOnly: boolean }) => { prepare: (s: string) => { all: () => Record<string, unknown>[] }; close: () => void };
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: Sqlite };
const FRESH = 'smartfin.db'; // LEGACY_FILE of the model (phase5b2_synthetic.db in the synthetic APK)
const OBSOLETE = 'SQLite connection belongs to an obsolete database generation';

let directory: string;
let state: DeviceState;
let sqlLog: string[];
let connections: { close: () => void }[];
let inode: number;
let native: Record<string, jest.Mock>;
let simulator: ReturnType<typeof createDriverSimulator>;
let lifecycle: typeof import('../src/database/sqliteDatabase');
let location: typeof import('../src/database/databaseLocation');

function inspectFile(name: string): string | null {
  const file = join(directory, name);
  if (!fs.existsSync(file)) return 'DATABASE_LOST';
  if (fs.readFileSync(file).length === 0) return 'DATABASE_EMPTY';
  return null;
}
const refused = (error: model.Unavailable) =>
  JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });

/** A new Android process: new JS module registry and new Kotlin process memory (disk and metadata persist). */
function startProcess() {
  jest.resetModules();
  const { NativeModules, Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  state.inspect = inspectFile;
  state.jsBindings = new Map(); state.attempts = new Map();
  native = {
    acquire: jest.fn(async () => 'owner-token'),
    checkOwner: jest.fn(async () => undefined),
    release: jest.fn(async () => undefined),
    quarantine: jest.fn(async () => undefined),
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
    onSql: sql => { sqlLog.push(sql.trim().split(/\s+/).slice(0, 3).join(' ')); },
  });
  const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
  driver.openDatabase.mockImplementation((params: Parameters<typeof simulator.openDatabase>[0],
    success: (db: SmartFinSQLiteDatabase) => void, failure: (error: unknown) => void) => simulator.openDatabase(params, success, failure));
  lifecycle = require('../src/database/sqliteDatabase');
  location = require('../src/database/databaseLocation');
}

/** PhaseC3AProbe arrange('reset'): deletes the synthetic files and the resolver metadata (an artificial test arrangement). */
function arrangeReset() {
  for (const name of fs.readdirSync(directory)) fs.rmSync(join(directory, name), { recursive: true, force: true });
  state.files.clear();
  state.metadata = null;
}
const generation = () => (state.metadata ? JSON.parse(state.metadata).activeGeneration : null) as
  { generationId: string; status: string; origin: string; fileName: string } | null;
const tables = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row => String(row.name)); }
  finally { db.close(); }
};
const writes = () => sqlLog.filter(sql => /^(CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA user_version)\b/i.test(sql));
const tick = () => new Promise<void>(resolve => setImmediate(() => resolve()));

beforeEach(() => {
  directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r7-'));
  state = { metadata: null, journal: false, files: new Map(), metadataWrites: 0 };
  sqlLog = []; connections = []; inode = 100;
});
afterEach(() => {
  for (const c of connections) { try { c.close(); } catch { /* closed by production code */ } }
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* Windows locks */ }
  const { Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});

describe('C3A r7 §6 — archivo creado antes del rechazo por generación obsoleta', () => {
  test('reproducción r6: metadatos borrados en el MISMO proceso ⇒ el driver crea el archivo nuevo, JS lo rechaza antes de esquema o migraciones y deja la apertura bloqueada', async () => {
    startProcess();
    await lifecycle.openSmartFinDatabase(); // generation G1, fresh installation, activated in this process
    const g1 = generation()!;
    expect(g1).toMatchObject({ status: 'active', origin: 'freshInstall' });
    expect(location.currentDatabaseBinding()?.generationId).toBe(g1.generationId);
    await lifecycle.closeSmartFinDatabase();
    arrangeReset(); // artificial: deletes files AND metadata while this process keeps G1 as its current generation
    sqlLog = [];
    const opensBefore = simulator.control.opens.length;

    await expect(lifecycle.openSmartFinDatabase()).rejects.toThrow(OBSOLETE);
    // 1. Secuencia: Kotlin resolvió una instalación nueva (G2, metadata "initializing") y el driver abrió con CREATE.
    const g2 = generation()!;
    expect(g2).toMatchObject({ status: 'initializing', origin: 'freshInstall', fileName: FRESH });
    expect(g2.generationId).not.toBe(g1.generationId);
    expect(simulator.control.opens.length).toBe(opensBefore + 1);
    // 2. El archivo existe pero SmartFin no escribió nada: ni esquema, ni migraciones, ni filas (validate actúa antes).
    expect(fs.existsSync(join(directory, FRESH))).toBe(true);
    expect(writes()).toEqual([]);
    expect(tables(join(directory, FRESH))).toEqual([]);
    // 5. Residuo: el archivo y la generación G2 "initializing" quedan; el vínculo nativo y la tentativa se liberan.
    await tick();
    expect(state.jsBindings!.size).toBe(0);
    expect(state.attempts!.size).toBe(0);
    expect(Object.keys(simulator.control.openDBs)).toEqual([]);
    // La apertura queda bloqueada en este proceso (reinicio necesario), sin volver a llamar al driver.
    await expect(lifecycle.openSmartFinDatabase()).rejects.toThrow(OBSOLETE);
    expect(simulator.control.opens.length).toBe(opensBefore + 1);
    // En un proceso nuevo el residuo es una inicialización pendiente de G2 que se reanuda (la ruta de init-resume): G2 pasa
    // a activa con su esquema; nunca se usa G1 ni otra generación.
    startProcess();
    await lifecycle.openSmartFinDatabase();
    expect(generation()).toMatchObject({ generationId: g2.generationId, status: 'active' });
    expect(location.currentDatabaseBinding()?.generationId).toBe(g2.generationId);
    expect(tables(join(directory, FRESH))).toEqual(expect.arrayContaining(['accounts', 'categories', 'transactions']));
    await lifecycle.closeSmartFinDatabase();
  });

  test('control (diseño r7): el mismo arreglo en un proceso NUEVO crea e inicializa G2 sin rechazo', async () => {
    startProcess();
    await lifecycle.openSmartFinDatabase();
    const g1 = generation()!;
    await lifecycle.closeSmartFinDatabase();
    arrangeReset();
    startProcess(); // phasec3a-driver-open-corrupt: own campaign process (runner force-stop + launch)
    await lifecycle.openSmartFinDatabase();
    const g2 = generation()!;
    expect(g2).toMatchObject({ status: 'active', origin: 'freshInstall' });
    expect(g2.generationId).not.toBe(g1.generationId);
    await lifecycle.closeSmartFinDatabase();
  });

  test('ruta ordinaria: si solo desaparece el archivo (metadatos intactos) no hay instalación nueva ni creación: DATABASE_LOST', async () => {
    startProcess();
    await lifecycle.openSmartFinDatabase();
    await lifecycle.closeSmartFinDatabase();
    const g1 = generation()!;
    fs.unlinkSync(join(directory, FRESH)); state.files.delete(FRESH);
    const opens = simulator.control.opens.length;
    await expect(lifecycle.openSmartFinDatabase()).rejects.toMatchObject({ code: 'DATABASE_LOST', recoveryRequired: true });
    expect(simulator.control.opens.length).toBe(opens); // refused by Kotlin before the driver
    expect(fs.readdirSync(directory)).toEqual([]);
    expect(generation()).toMatchObject({ generationId: g1.generationId, status: 'active' });
  });

  test('ruta ordinaria de cambio de generación (C3B): invalidar G1 libera la generación actual antes de abrir otra', () => {
    startProcess();
    const binding = { managed: true, generationId: 'g1', fileName: FRESH, locationEpoch: 1 } as Parameters<typeof location.activateDatabaseBinding>[0];
    location.activateDatabaseBinding(binding);
    location.invalidateDatabaseGeneration('g1');
    expect(location.currentDatabaseBinding()).toBeUndefined();
    expect(location.isDatabaseBindingCurrent({ ...binding, generationId: 'g2' })).toBe(true);
    expect(location.isDatabaseBindingCurrent(binding)).toBe(false);
  });
});
