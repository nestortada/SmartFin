// C3A r10: el constructor sintético de instalaciones heredadas (scripts/c3a/phaseC3ALegacyR4.ts) conserva android_metadata.
// Capa: Node con SQLite real (node:sqlite) y el simulador fiel del driver. La apertura del framework Android se SIMULA en
// esta prueba (hook connect): CREATE TABLE IF NOT EXISTS android_metadata y, si el locale guardado difiere, DELETE + INSERT,
// como SQLiteConnection.setLocaleFromConfiguration. No es evidencia de ningún dispositivo: solo Android puede mostrar qué
// hace su framework. La evidencia del defecto corregido es la ejecución r9 en API 35 (docs/validacion-resolvedor-c3a-r9).
import { realSQLite } from './helpers/realSQLite';
import { FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';
import { createDriverSimulator } from './helpers/c3a/driverSimulator';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

type Fs = {
  readFileSync: { (f: string, e: 'utf8'): string; (f: string): Uint8Array };
  writeFileSync: (f: string, d: Uint8Array) => void; existsSync: (f: string) => boolean;
  mkdtempSync: (p: string) => string; rmSync: (f: string, o: { recursive: boolean; force: boolean }) => void;
  statSync: (f: string) => { size: number };
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array | string) => { digest: (e: 'hex') => string } } };
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (path: string, options?: { readOnly?: boolean }) => {
    exec: (sql: string) => void; close: () => void;
    prepare: (sql: string) => { all: (...values: unknown[]) => Array<Record<string, unknown>>; get: (...values: unknown[]) => Record<string, unknown> | undefined; run: (...values: unknown[]) => unknown };
  };
};
const sha256 = (data: Uint8Array | string) => crypto.createHash('sha256').update(data).digest('hex');

type Row = Record<string, unknown>;
type Dump = Record<string, Row[]>;
interface Built {
  dump: Dump; closed: boolean; journalMode: unknown; history: unknown;
  summary: { tables: number; rowCounts: Record<string, number>; schemaMigrations: unknown[]; financialDataRevision: unknown[]; commandIds: unknown[];
    androidMetadata: AndroidMetadata };
  androidMetadata: AndroidMetadata;
}
interface AndroidMetadata {
  exists: boolean; rowsBeforeCleanup: Row[] | null; rowsAfterCleanup: Row[] | null; locale: unknown; preserved: boolean;
  processLocale: { android: string | null; intl: string | null };
}
interface LegacyModule {
  buildLegacyInstallation: (o: { name: string; walPending: boolean }) => Promise<Built>;
  assertAndroidMetadataPreserved: (before: Row[] | null, after: Row[] | null) => void;
  canonical: (value: unknown) => string;
}
const rules = require('../scripts/c3a/phaseC3AAdoptionR8.js') as {
  classifyAdoption: (input: Record<string, unknown>) => { scenario: string };
  verifyAdoption: (a: unknown, b: unknown, options: { fileName: string; walRows?: string[] }) => { scenario: string };
};

const FILE = 'phase5b2_synthetic.db';
const SOURCE = 'scripts/c3a/phaseC3ALegacyR4.ts';
let directory: string;
let state: DeviceState;
let connections: ReturnType<typeof realSQLite>[];
let inode: number;
let legacy: LegacyModule;
/** Locale del framework simulado (null: sin framework Android, como en Node). */
let frameworkLocale: string | null;
/** Variante deliberadamente defectuosa: el constructor pierde su protección (simula una regresión del fixture). */
let dropPreservation: boolean;

/** SQLiteConnection.setLocaleFromConfiguration (conexión de lectura-escritura), simulado sobre el archivo real. */
function frameworkOpen(file: string, locale: string) {
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE IF NOT EXISTS android_metadata (locale TEXT)');
    const stored = db.prepare('SELECT locale FROM android_metadata UNION SELECT NULL ORDER BY locale DESC LIMIT 1').get()?.locale ?? null;
    if (stored !== locale) {
      db.exec('BEGIN');
      db.exec('DELETE FROM android_metadata');
      db.prepare('INSERT INTO android_metadata (locale) VALUES (?)').run(locale);
      db.exec('COMMIT');
    }
  } finally { db.close(); }
}

function startProcess() {
  jest.resetModules();
  const { NativeModules, Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  state.jsBindings = new Map(); state.attempts = new Map();
  NativeModules.SmartFinDatabaseLifecycle = {
    acquire: jest.fn(async () => 'owner-token'), checkOwner: jest.fn(async () => undefined), release: jest.fn(async () => undefined),
    quarantine: jest.fn(async () => undefined), capture: jest.fn(), discard: jest.fn(async () => undefined),
    resolveDatabase: jest.fn(async () => model.resolveForJs(state)),
    confirmFreshInstall: jest.fn(async (_t: string, id: string) => { model.confirmFreshInstall(state, id); }),
    releaseDatabaseBinding: jest.fn(async (_t: string, id: string) => { model.releaseJsBinding(state, id); }),
    classifyOpenFailure: jest.fn(), verifyOpenedDatabase: jest.fn(),
  };
  const simulator = createDriverSimulator({
    directory,
    connect: (_name, file) => {
      if (frameworkLocale !== null) frameworkOpen(file, frameworkLocale); // lo que hace Android al abrir, antes del driver
      const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: file }); connections.push(f);
      const database = dropPreservation
        ? Object.assign(Object.create(f.database) as object, {
          executeSql: (sql: string, ...rest: unknown[]) =>
            (/^CREATE TEMP TRIGGER|^DROP TRIGGER temp\./.test(sql) ? f.database.executeSql('SELECT 1') : (f.database.executeSql as (...a: unknown[]) => unknown)(sql, ...rest)),
        }) as typeof f.database
        : f.database;
      return { database, close: () => f.native.close() };
    },
    onCreate: name => { state.files.set(name, '1:' + ++inode); },
  });
  const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
  driver.openDatabase.mockImplementation(simulator.openDatabase);
  legacy = require('../scripts/c3a/phaseC3ALegacyR4') as LegacyModule;
}
beforeEach(() => {
  directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r10-'));
  state = { metadata: null, journal: false, files: new Map(), metadataWrites: 0 };
  connections = []; inode = 100; frameworkLocale = 'es_CO'; dropPreservation = false;
});
afterEach(() => {
  for (const f of connections) { try { f.native.close(); } catch { /* cerrada por el código */ } }
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* bloqueos de Windows */ }
  const { Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});
const path = () => join(directory, FILE);
const fileSha = () => sha256(fs.readFileSync(path()));
/** Lectura de solo lectura sobre una COPIA (nunca abre el archivo medido). */
function inspect(file = path()) {
  const copy = join(directory, 'inspect-' + Math.random().toString(16).slice(2) + '.db');
  fs.writeFileSync(copy, fs.readFileSync(file));
  const db = new DatabaseSync(copy, { readOnly: true });
  try {
    return {
      master: db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name <> 'android_metadata' ORDER BY type, name").all(),
      triggers: db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'c3a_%'").all(),
      metadata: db.prepare("SELECT name FROM sqlite_master WHERE name = 'android_metadata'").get()
        ? db.prepare('SELECT rowid AS rowid, * FROM android_metadata ORDER BY rowid').all() : null,
      sequence: db.prepare("SELECT name FROM sqlite_master WHERE name = 'sqlite_sequence'").get()
        ? db.prepare('SELECT * FROM sqlite_sequence ORDER BY name').all() : null,
      userVersion: db.prepare('PRAGMA user_version').get(),
    };
  } finally { db.close(); }
}
async function build(walPending = false) {
  startProcess();
  return legacy.buildLegacyInstallation({ name: FILE, walPending });
}

// ─── Evidencia de las dos etapas para las reglas r8 (mismo módulo que en el APK y el host), con bytes REALES ──────────
const GENERATION = '11111111-2222-4333-8444-555555555555';
const T_A = 1794000000000, T_B = 1794000009000;
const BOOT = 'android.intent.action.BOOT_COMPLETED';
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function stageA(built: Built, wal: boolean) {
  const sizes: Record<string, number> = { [FILE]: fs.statSync(path()).size };
  for (const suffix of ['-wal', '-shm', '-journal']) if (fs.existsSync(path() + suffix)) sizes[FILE + suffix] = fs.statSync(path() + suffix).size;
  return {
    process: { nonce: 'nonce-a', applicationCreatedAtMs: T_A, processStartElapsedRealtime: 100, bootCount: 14, pid: 4000 },
    native: { metadata: null, journal: false, jsBinding: null, identity: '64512:' + inode, databaseSha256: fileSha(), files: Object.keys(sizes), fileSizes: sizes },
    walPending: wal, dump: built.dump, summary: built.summary,
  };
}
type StageA = ReturnType<typeof stageA>;
const metadata = (identity: string, recordedAtMs: number) => ({
  formatVersion: 1, installationId: '22222222-2222-4222-8222-222222222222', datasetId: '33333333-3333-4333-8333-333333333333', locationEpoch: 1,
  activeGeneration: { generationId: GENERATION, fileName: FILE, status: 'active', origin: 'legacyAdoption', fileIdentity: identity,
    recordedAt: new Date(recordedAtMs).toISOString() },
});
/** Etapa B tras la reapertura de `reopenedSha`: escenario 'js' (nadie adoptó) o 'native-early' (el receptor adoptó). */
function stageB(a: StageA, scenario: 'js' | 'native-early', reopenedSha: string) {
  const meta = metadata(a.native.identity, scenario === 'js' ? T_B + 520 : T_B + 70);
  const before = { ...clone(a.native), databaseSha256: reopenedSha, metadata: scenario === 'js' ? null : meta };
  const observe = scenario === 'js' ? [] : [{ at: T_B + 50, message: 'receiver.start:' + BOOT }, { at: T_B + 90, message: 'receiver.recover:none' }];
  return {
    process: { nonce: 'nonce-b', applicationCreatedAtMs: T_B, processStartElapsedRealtime: 900, bootCount: 14, pid: 4100 },
    hostStageASha256: 'b'.repeat(64), stageANonce: a.process.nonce, walPending: a.walPending, scenario,
    trace: scenario === 'js' ? null : { component: 'receiver', detail: BOOT, outcome: 'none', startedAt: T_B + 50, finishedAt: T_B + 90, recordedAt: T_B + 70, generationId: GENERATION },
    window: { startedAt: T_B + 500, adoptedAt: scenario === 'js' ? T_B + 530 : null }, before, observe, observeAfter: clone(observe),
    nativeEvents: scenario === 'js' ? [] : [{ event: 'participant.independent' }, { event: 'connection:{"journal":"truncate"}' }],
    adoption: scenario === 'js' ? { before: reopenedSha, after: reopenedSha, generationId: GENERATION, metadata: meta } : null,
    jsAdoptionCalls: scenario === 'js' ? 1 : 0, filesAfterAdoption: scenario === 'js' ? clone(a.native.files) : null,
    metadataAfterJsOpen: clone(meta), binding: { managed: true, generationId: GENERATION, fileName: FILE },
    dump: clone(a.dump), summary: clone(a.summary), closedAfterJs: { databaseSha256: reopenedSha, identity: a.native.identity, jsBinding: null },
  };
}
const verify = (a: StageA, b: ReturnType<typeof stageB>) => rules.verifyAdoption(a, b, { fileName: FILE, walRows: ['c3a-wal-1', 'c3a-wal-2'] });
const message = (run: () => unknown) => { try { run(); } catch (error) { return (error as Error).message; } return 'ACCEPTED'; };

describe('C3A r10 — conservación de android_metadata en la etapa A', () => {
  test('1-2. android_metadata presente con locale: la limpieza sintética la conserva exactamente y queda registrada', async () => {
    const built = await build();
    expect(built.closed).toBe(true);
    expect(built.androidMetadata.exists).toBe(true);
    expect(built.androidMetadata.rowsBeforeCleanup).toEqual([{ rowid: 1, locale: 'es_CO' }]);
    expect(built.androidMetadata.rowsAfterCleanup).toEqual(built.androidMetadata.rowsBeforeCleanup);
    expect(built.androidMetadata.locale).toBe('es_CO');
    expect(built.androidMetadata.preserved).toBe(true);
    expect(built.androidMetadata.processLocale).toEqual(expect.objectContaining({ intl: expect.anything() }));
    expect(built.summary.androidMetadata).toEqual(built.androidMetadata); // viaja en la evidencia de la etapa A
    expect(inspect().metadata).toEqual([{ rowid: 1, locale: 'es_CO' }]); // en el archivo cerrado
  });

  test('3. ausencia legítima de android_metadata (Node, sin framework): el constructor no la crea y se comporta como en r8', async () => {
    frameworkLocale = null;
    const built = await build();
    expect(built.androidMetadata).toMatchObject({ exists: false, rowsBeforeCleanup: null, rowsAfterCleanup: null, locale: null });
    expect(inspect().metadata).toBeNull();
  });

  test.each(['en_US', 'de_DE', 'pt_BR', 'ar_EG', 'zh_CN'])('4. configuración regional distinta de es_CO (%s): se conserva la que dejó el framework', async locale => {
    frameworkLocale = locale;
    const built = await build();
    expect(built.androidMetadata.locale).toBe(locale);
    expect(inspect().metadata).toEqual([{ rowid: 1, locale }]);
  });

  test('5. fixture que elimina la fila por error: la etapa A falla antes de cualquier campaña de adopción', async () => {
    dropPreservation = true;
    await expect(build()).rejects.toThrow('android_metadata changed during the synthetic legacy build: [{"locale":"es_CO","rowid":1}] -> []');
  });

  test('6-7. limpieza financiera, esquema y tablas internas idénticos con y sin android_metadata', async () => {
    const withMetadata = await build();
    const sha1 = inspect();
    fs.rmSync(directory, { recursive: true, force: true });
    directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r10-'));
    frameworkLocale = null;
    const without = await build();
    const sha2 = inspect();
    expect(legacy.canonical(withMetadata.dump)).toBe(legacy.canonical(without.dump)); // todas las tablas financieras
    expect(legacy.canonical(withMetadata.history)).toBe(legacy.canonical(without.history)); // escrituras contadas idénticas
    expect(Object.keys(withMetadata.dump)).toHaveLength(43);
    expect(sha1.master).toEqual(sha2.master); // esquema de la aplicación
    expect(sha1.sequence).toEqual(sha2.sequence);
    expect(sha1.userVersion).toEqual(sha2.userVersion);
    expect(sha1.triggers).toEqual([]); // el trigger TEMP nunca llega al archivo
  });

  test('la fuente no inserta, no fija un locale, no crea la tabla y no cambia resetSyntheticData', () => {
    const source = fs.readFileSync(SOURCE, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(source).not.toMatch(/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+"?android_metadata/i);
    expect(source).not.toMatch(/UPDATE\s+"?android_metadata/i);
    expect(source).not.toMatch(/CREATE TABLE[^`'"]*android_metadata/i);
    expect(source).not.toMatch(/es_CO|en_US/);
    expect(source).toContain('CREATE TEMP TRIGGER ${PRESERVE_TRIGGER} BEFORE DELETE ON android_metadata BEGIN SELECT RAISE(IGNORE); END');
    expect(source).toContain('DROP TRIGGER temp.${PRESERVE_TRIGGER}');
    expect(source).toContain("openConfirmedSQLiteConnection({ name: options.name, location: 'default' })");
    expect(source).not.toMatch(/resolveSmartFinDatabase|openSmartFinDatabase|SmartFinDatabaseLocation/);
  });

  test('assertAndroidMetadataPreserved: perdida, cambiada, eliminada o aparecida es un error; conservada o ausente no', () => {
    startProcess();
    const rows = [{ rowid: 1, locale: 'es_CO' }];
    expect(() => legacy.assertAndroidMetadataPreserved(rows, clone(rows))).not.toThrow();
    expect(() => legacy.assertAndroidMetadataPreserved(null, null)).not.toThrow();
    expect(() => legacy.assertAndroidMetadataPreserved([], [])).not.toThrow();
    expect(() => legacy.assertAndroidMetadataPreserved(rows, [])).toThrow('android_metadata changed');
    expect(() => legacy.assertAndroidMetadataPreserved(rows, [{ rowid: 2, locale: 'es_CO' }])).toThrow('android_metadata changed');
    expect(() => legacy.assertAndroidMetadataPreserved(rows, [{ rowid: 1, locale: 'en_US' }])).toThrow('android_metadata changed');
    expect(() => legacy.assertAndroidMetadataPreserved(rows, null)).toThrow('android_metadata was dropped');
    expect(() => legacy.assertAndroidMetadataPreserved(null, rows)).toThrow('android_metadata appeared');
  });
});

describe('C3A r10 — etapa B con bytes reales: la aserción estricta de r8 sigue intacta', () => {
  test('8. adopción por JS: la base cerrada no cambia un byte al reabrirla en el mismo locale', async () => {
    const built = await build();
    const a = stageA(built, false);
    frameworkOpen(path(), 'es_CO'); // nuevo proceso Android: la apertura del framework ya no escribe
    expect(fileSha()).toBe(a.native.databaseSha256);
    expect(verify(a, stageB(a, 'js', fileSha())).scenario).toBe('js');
  });

  test('9. adopción nativa anticipada (receptor BOOT_COMPLETED): aceptada solo porque los bytes son idénticos', async () => {
    const built = await build();
    const a = stageA(built, false);
    frameworkOpen(path(), 'es_CO');
    expect(verify(a, stageB(a, 'native-early', fileSha())).scenario).toBe('native-early');
  });

  test('10. modificación física inesperada (el estado artificial de r9): se rechaza aunque las 43 tablas coincidan', async () => {
    const built = await build();
    const db = new DatabaseSync(path()); db.exec('DELETE FROM android_metadata'); db.close(); // la fila que r9 perdía
    const a = stageA(built, false);
    frameworkOpen(path(), 'es_CO'); // el framework reinserta: 16 bytes en r9
    expect(fileSha()).not.toBe(a.native.databaseSha256);
    expect(message(() => verify(a, stageB(a, 'native-early', fileSha())))).toBe('The early native opener changed the database bytes');
    expect(message(() => verify(a, stageB(a, 'js', fileSha())))).toBe('Database bytes changed between stages');
  });

  test('locale realmente distinto entre etapas: también cambia bytes y se rechaza; es otra circunstancia, no el defecto corregido', async () => {
    const built = await build();
    const a = stageA(built, false);
    expect(built.androidMetadata.locale).toBe('es_CO');
    frameworkOpen(path(), 'en_US');
    expect(message(() => verify(a, stageB(a, 'native-early', fileSha())))).toBe('The early native opener changed the database bytes');
    expect(inspect().metadata).toEqual([{ rowid: 1, locale: 'en_US' }]); // distinguible del vacío artificial de r9
  });

  test('11. diferencia en datos financieros: rechazada', async () => {
    const built = await build();
    const a = stageA(built, false);
    const b = stageB(a, 'native-early', a.native.databaseSha256);
    b.dump.transactions![0]!.amount = 1;
    expect(message(() => verify(a, b))).toBe('Financial rows differ from the host stage A evidence: transactions');
  });

  test('12. identidad física distinta: rechazada', async () => {
    const built = await build();
    const a = stageA(built, false);
    const b = stageB(a, 'native-early', a.native.databaseSha256);
    b.before.identity = '64512:999';
    expect(message(() => verify(a, b))).toContain('Database file replaced between stages');
  });

  test('13. WAL pendiente: android_metadata conservada y las filas del -wal exigidas', async () => {
    const built = await build(true);
    expect(String(built.journalMode).toLowerCase()).toBe('wal');
    expect(built.androidMetadata.rowsAfterCleanup).toEqual([{ rowid: 1, locale: 'es_CO' }]);
    const a = stageA(built, true);
    expect(a.native.fileSizes[FILE + '-wal']).toBeGreaterThan(0);
    const b = stageB(a, 'js', a.native.databaseSha256);
    expect(verify(a, b).scenario).toBe('js');
    b.dump.accounts = b.dump.accounts!.filter(row => row.id !== 'c3a-wal-1');
    expect(message(() => verify(a, b))).toMatch(/Financial rows differ|WAL row lost/);
  });

  test('14. base corrupta: no se puede reabrir ni aprobar', async () => {
    const built = await build();
    const a = stageA(built, false);
    const bytes = fs.readFileSync(path());
    bytes.fill(0x41, 0, 16); // cabecera "SQLite format 3" destruida
    fs.writeFileSync(path(), bytes);
    expect(() => frameworkOpen(path(), 'es_CO')).toThrow();
    expect(message(() => verify(a, stageB(a, 'native-early', fileSha())))).toBe('The early native opener changed the database bytes');
  });

  test('15. reutilización del mismo proceso: rechazada', async () => {
    const built = await build();
    const a = stageA(built, false);
    const b = stageB(a, 'js', a.native.databaseSha256);
    b.process = clone(a.process);
    expect(message(() => verify(a, b))).toBe('Same Application.onCreate nonce: not a new process');
  });

  test('16. ausencia de evidencias obligatorias: rechazada', async () => {
    const built = await build();
    const a = stageA(built, false);
    for (const field of ['before', 'dump', 'summary', 'closedAfterJs', 'metadataAfterJsOpen'] as const) {
      const b = stageB(a, 'js', a.native.databaseSha256) as Record<string, unknown>;
      delete b[field];
      expect(message(() => rules.verifyAdoption(a, b, { fileName: FILE }))).toBe('Stage B evidence incomplete: ' + field);
    }
    const incomplete = { ...a, summary: undefined };
    expect(message(() => rules.classifyAdoption({ wal: false, fileName: FILE, stageA: incomplete, process: stageB(a, 'js', '').process,
      markerNonce: 'nonce-a', before: a.native, observe: [], nativeEvents: [] }))).toBe('Stage A evidence incomplete');
  });
});

describe('C3A r10 — consumidores históricos de resetSyntheticData', () => {
  test('17. resetSyntheticData conserva su contrato global: sigue vaciando android_metadata fuera del constructor C3A', async () => {
    await build();
    const { resetSyntheticData } = require('../scripts/phase6b/probes') as { resetSyntheticData: (db: unknown) => Promise<void> };
    const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: path() }); connections.push(f);
    await resetSyntheticData(f.database);
    expect(f.native.prepare('SELECT COUNT(*) AS n FROM android_metadata').all()).toEqual([{ n: 0 }]); // el trigger TEMP murió con su conexión
    expect(f.native.prepare("SELECT COUNT(*) AS n FROM sqlite_temp_master WHERE type = 'trigger'").all()).toEqual([{ n: 0 }]);
  });

  test('17. la fuente de resetSyntheticData y de la siembra 1a.4B no cambia en r10', () => {
    // Contrato: el CONTENIDO fuente no cambia; los finales de línea dependen del checkout (CI y git: LF; Windows con
    // core.autocrlf: CRLF). Se compara la forma canónica LF (solo CRLF -> LF) con su hash de referencia verificado.
    expect(sourceLfSha('scripts/phase6b/probes.ts')).toBe(PHASE6B_PROBES_LF_SHA256);
    expect(sourceLfSha('scripts/phase1a4b/probes.ts')).toBe(PHASE1A4B_PROBES_SHA256);
    // La forma canónica de phase6b/probes.ts, escrita con CRLF, reproduce la huella de las atestaciones r9/r10.
    expect(sha256(canonicalLf(fs.readFileSync('scripts/phase6b/probes.ts', 'utf8')).replace(/\n/g, '\r\n'))).toBe(PHASE6B_PROBES_R10_CRLF_SHA256);
  });

  test('17. la comparación canónica LF solo tolera finales de línea: cualquier cambio de contenido falla', () => {
    const lf = canonicalLf(fs.readFileSync('scripts/phase6b/probes.ts', 'utf8'));
    const lfSha = (text: string) => sha256(canonicalLf(text));
    expect(lfSha(lf)).toBe(PHASE6B_PROBES_LF_SHA256);                                   // LF correcto
    expect(lfSha(lf.replace(/\n/g, '\r\n'))).toBe(PHASE6B_PROBES_LF_SHA256);            // mismo contenido con CRLF
    const lines = lf.split('\n');
    const code = lines.findIndex(line => /DELETE FROM/.test(line));
    expect(code).toBeGreaterThan(-1);
    const changed = [...lines]; changed[code] = changed[code]!.replace('DELETE FROM', 'DELETE  FROM');
    const removed = lines.filter((_, index) => index !== code);
    const constant = lf.replace(/\b(\d+)\b/, (_, n: string) => String(Number(n) + 1));
    expect(constant).not.toBe(lf);
    const loneCr = [...lines]; loneCr[code] = loneCr[code]!.replace('DELETE FROM', 'DELETE\rFROM');
    for (const mutated of [changed.join('\n'), removed.join('\n'), constant, lf + '\n// inesperado\n', loneCr.join('\n'), lf.replace('\n', '\r')])
      expect(lfSha(mutated)).not.toBe(PHASE6B_PROBES_LF_SHA256);                         // instrucción, borrado, constante, extra, CR aislado, un LF -> CR
    expect(() => sourceLfSha('scripts/phase6b/no-existe-probes.ts')).toThrow();        // archivo inexistente
  });
});

// Solo para la comprobación de FUENTE del test 17: CRLF -> LF y nada más (un CR suelto u otro byte siguen contando).
// No se usa para SQLite, evidencias, APK ni oráculos, cuya identidad es byte a byte.
function canonicalLf(text: string): string { return text.replace(/\r\n/g, '\n'); }
function sourceLfSha(file: string): string { return sha256(canonicalLf(fs.readFileSync(file, 'utf8'))); }
// Hashes LF de r8 (atestación C3A r8, originalHashes): r10 no modifica a ningún consumidor histórico.
// Huella de scripts/phase6b/probes.ts en las atestaciones r9/r10 (árbol fuente de r10 con 453 CRLF, sin LF ni CR sueltos).
const PHASE6B_PROBES_R10_CRLF_SHA256 = '3e48d28cbb0ebab5c1b2b3cef6e149eb4fa7d705e133d9bafcb2e76ab1430a2c';
// Su forma canónica LF: idéntica al blob de git de 5656f36 (2026-10-26, anterior a r10) y a la fuente r10 normalizada.
const PHASE6B_PROBES_LF_SHA256 = '1d1144b082790e3e2416a391e0c028336a1e7ed963c042d405b2dbc7293a85d6';
const PHASE1A4B_PROBES_SHA256 = '0a37f0c8424ea569ecea2e684945d2caf60715fff671154a0572ad121f4e7eb4';

describe('C3A r10 — veredicto del host (verify-twostage-r10.cjs): requisito de la etapa A sin relajar el veredicto r8', () => {
  const host = require('../scripts/c3a/verify-twostage-r10.cjs') as { assertStageAAndroidMetadata: (evidence: unknown) => { locale: string; rows: number } };
  const evidence = (androidMetadata: unknown) => ({ summary: { androidMetadata } });
  const valid = { exists: true, rowsBeforeCleanup: [{ rowid: 1, locale: 'es_CO' }], rowsAfterCleanup: [{ rowid: 1, locale: 'es_CO' }], locale: 'es_CO',
    preserved: true, processLocale: { android: 'es_CO', intl: 'es-CO' } };
  test('registro real de la etapa A construida con el framework simulado: aprobado', async () => {
    const built = await build();
    expect(host.assertStageAAndroidMetadata({ summary: built.summary })).toMatchObject({ locale: 'es_CO', rows: 1 });
  });
  test('evidencia r8 (sin registro), tabla ausente, vacía, cambiada, no confirmada o sin locale: rechazada', () => {
    expect(host.assertStageAAndroidMetadata(evidence(valid))).toMatchObject({ locale: 'es_CO', rows: 1 });
    expect(message(() => host.assertStageAAndroidMetadata({ summary: {} }))).toBe('Stage A evidence lacks the r10 android_metadata record');
    expect(message(() => host.assertStageAAndroidMetadata(evidence({ ...valid, exists: false })))).toContain('did not exist');
    expect(message(() => host.assertStageAAndroidMetadata(evidence({ ...valid, rowsBeforeCleanup: [], rowsAfterCleanup: [] })))).toContain('no row before');
    expect(message(() => host.assertStageAAndroidMetadata(evidence({ ...valid, rowsAfterCleanup: [] })))).toBe('android_metadata changed during the synthetic cleanup');
    expect(message(() => host.assertStageAAndroidMetadata(evidence({ ...valid, preserved: false })))).toContain('did not confirm');
    expect(message(() => host.assertStageAAndroidMetadata(evidence({ ...valid, locale: null })))).toBe('android_metadata holds no locale');
  });
});
