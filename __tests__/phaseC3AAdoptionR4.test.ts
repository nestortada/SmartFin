// C3A r4: adoption of a pre-C3A installation in two processes, and the r3 single-process scenario as a negative test.
// Same harness as databaseResolverC3AR2: REAL production JS (openSmartFinDatabase, managedSQLite, databaseLocation),
// real SQLite files and a Node stand-in of the native module that delegates to the Kotlin specification. LIMIT: a "new
// process" here is jest.resetModules plus fresh native stand-ins; it is NOT evidence of a real Android process restart
// (that is the job of the two-stage Android campaigns and their host verdict, also tested below).
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { realSQLite } from './helpers/realSQLite';
import { FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
type Fs = {
  mkdtempSync: (prefix: string) => string; rmSync: (target: string, options: { recursive: boolean; force: boolean }) => void;
  existsSync: (file: string) => boolean; readFileSync: (file: string, encoding?: 'utf8') => Uint8Array & string;
  writeFileSync: (file: string, data: string) => void; copyFileSync: (a: string, b: string) => void;
  statSync: (file: string) => { size: number }; mkdirSync: (dir: string, options: { recursive: boolean }) => void;
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array | string) => { digest: (e: 'hex') => string } } };
const sha256 = (data: Uint8Array | string) => crypto.createHash('sha256').update(data).digest('hex');
const LEGACY = 'smartfin.db';

let directory: string;
let state: DeviceState;
let connections: ReturnType<typeof realSQLite>[];
let inode: number;
let jsBinding: string | null;
let native: Record<string, jest.Mock>;
let lifecycle: typeof import('../src/database/sqliteDatabase');
let legacy: typeof import('../scripts/c3a/phaseC3ALegacyR4');

/** One "process": fresh JS modules and fresh native stand-ins over the same files and the same resolver metadata. */
function startProcess() {
  jest.resetModules();
  const { NativeModules, Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  jsBinding = null;
  const answer = (run: () => string) => {
    try { return run(); } catch (error) {
      if (!(error instanceof model.Unavailable)) throw error;
      return JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });
    }
  };
  native = {
    acquire: jest.fn(async () => 'owner-token'), checkOwner: jest.fn(async () => undefined), release: jest.fn(async () => undefined),
    quarantine: jest.fn(async () => undefined), capture: jest.fn(), discard: jest.fn(async () => undefined),
    resolveDatabase: jest.fn(async () => answer(() => {
      const active = model.resolve(state, 'RECOVERY_OWNER');
      jsBinding = active.generationId;
      return JSON.stringify({ status: active.freshInstall ? 'create' : 'open', ...active, freshInstall: undefined });
    })),
    confirmFreshInstall: jest.fn(async (_t: string, id: string) => { model.confirmFreshInstall(state, id); }),
    releaseDatabaseBinding: jest.fn(async (_t: string, id: string) => { if (jsBinding === id) jsBinding = null; }),
    verifyOpenedDatabase: jest.fn(async (_t: string, id: string) => answer(() => { model.verifyOpened(state, id); return JSON.stringify({ status: 'verified' }); })),
  };
  NativeModules.SmartFinDatabaseLifecycle = native;
  const driver = require('react-native-sqlite-storage') as { openDatabase: jest.Mock };
  driver.openDatabase.mockImplementation((params: { name: string; smartfinOpenExisting?: boolean },
    success: (db: SmartFinSQLiteDatabase) => void, failure: (error: Error) => void) => {
    const file = join(directory, params.name);
    const existed = fs.existsSync(file);
    if (params.smartfinOpenExisting === true && !existed) {
      const error = new Error('SmartFin: registered database missing; not created'); failure(error); return Promise.reject(error);
    }
    const f = realSQLite({ fixedSqlDate: FINANCIAL_TEST_DATE, syntheticPath: file }); connections.push(f);
    if (!existed) state.files.set(params.name, `1:${++inode}`);
    success(f.database as unknown as SmartFinSQLiteDatabase); return Promise.resolve(f.database);
  });
  lifecycle = require('../src/database/sqliteDatabase');
  legacy = require('../scripts/c3a/phaseC3ALegacyR4');
}
beforeEach(() => {
  directory = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r4-'));
  state = { metadata: null, journal: false, files: new Map(), metadataWrites: 0 };
  connections = []; inode = 100; jsBinding = null;
});
afterEach(() => {
  for (const f of connections) { try { f.native.close(); } catch { /* closed by production code */ } }
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* Windows locks */ }
  const { Platform } = require('react-native') as typeof import('react-native');
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});
const fileSha = (name = LEGACY) => sha256(fs.readFileSync(join(directory, name)));
async function dumpThroughApp() {
  const db = await lifecycle.openSmartFinDatabase();
  return legacy.financialDump(db);
}

describe('C3A r4 — instalación heredada preparada sin el resolvedor', () => {
  test('la etapa A crea la base con esquema vigente e historia 1a.4B sin llamar al resolvedor ni escribir metadatos', async () => {
    startProcess();
    const built = await legacy.buildLegacyInstallation({ name: LEGACY, walPending: false });
    expect(native.resolveDatabase).not.toHaveBeenCalled();
    expect(native.verifyOpenedDatabase).not.toHaveBeenCalled();
    expect(state.metadata).toBeNull();
    expect(built.closed).toBe(true);
    expect(built.summary.transactions).toBeGreaterThan(0);
    expect(built.summary.allocations).toBeGreaterThan(0);
    expect(built.summary.revisions).toBeGreaterThan(0);
    expect(built.summary.schemaMigrations.length).toBeGreaterThan(0);
    expect(built.summary.financialDataRevision).toHaveLength(1);
    expect(built.summary.commandIds.some(id => typeof id === 'string')).toBe(true);
  });

  test('la fuente del constructor no usa el resolvedor', () => {
    const source = String(fs.readFileSync('scripts/c3a/phaseC3ALegacyR4.ts', 'utf8')).replace(/^\/\/.*$/gm, '');
    expect(source).not.toMatch(/resolveSmartFinDatabase|openSmartFinDatabase|SmartFinDatabaseLocation|databaseLocation/);
    expect(source).toContain('openConfirmedSQLiteConnection({ name: options.name, location: \'default\' })');
  });
});

describe('C3A r4 — adopción en un proceso nuevo', () => {
  test('etapa B: adopta sin cambiar un byte ni una fila; schema_migrations y financial_data_revision idénticos', async () => {
    startProcess();
    const built = await legacy.buildLegacyInstallation({ name: LEGACY, walPending: false });
    state.files.set(LEGACY, `1:${++inode}`); // the legacy file now exists with this identity
    const shaA = fileSha();
    const evidenceA = JSON.stringify({ dump: built.dump, summary: built.summary, sha: shaA });
    const hostCopy = sha256(evidenceA); // the runner hashes the stage A evidence before stage B
    startProcess(); // new "process": no JS state survives
    expect(state.metadata).toBeNull();
    const writesBefore = state.metadataWrites;
    const dump = await dumpThroughApp();
    const adopted = JSON.parse(state.metadata!).activeGeneration;
    expect(adopted).toMatchObject({ origin: 'legacyAdoption', status: 'active', fileName: LEGACY, fileIdentity: state.files.get(LEGACY) });
    expect(state.metadataWrites).toBe(writesBefore + 1); // only the resolver metadata (outside SQLite)
    expect(legacy.canonical(dump)).toBe(legacy.canonical(built.dump));
    expect(legacy.legacySummary(dump).schemaMigrations).toEqual(built.summary.schemaMigrations);
    expect(legacy.legacySummary(dump).financialDataRevision).toEqual(built.summary.financialDataRevision);
    await lifecycle.closeSmartFinDatabase();
    expect(fileSha()).toBe(shaA);
    expect(sha256(evidenceA)).toBe(hostCopy);
  });

  test('variante con WAL pendiente: la imagen tras un cierre abrupto conserva las filas del -wal al adoptar', async () => {
    startProcess();
    const built = await legacy.buildLegacyInstallation({ name: LEGACY, walPending: true });
    expect(String(built.journalMode).toLowerCase()).toBe('wal');
    expect(fs.statSync(join(directory, LEGACY + '-wal')).size).toBeGreaterThan(0);
    // Crash image: the files as an abruptly terminated process leaves them (copied while the connection is still open).
    const crashed = join(directory, 'crash'); fs.mkdirSync(crashed, { recursive: true });
    for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(join(directory, LEGACY + suffix))) fs.copyFileSync(join(directory, LEGACY + suffix), join(crashed, LEGACY + suffix));
    directory = crashed; state.files = new Map([[LEGACY, '1:500']]);
    startProcess();
    const dump = await dumpThroughApp();
    for (const id of legacy.WAL_PENDING_ROWS) expect((dump.accounts ?? []).some(row => row.id === id)).toBe(true);
    expect(legacy.canonical(dump)).toBe(legacy.canonical(built.dump));
    expect(JSON.parse(state.metadata!).activeGeneration.origin).toBe('legacyAdoption');
    await lifecycle.closeSmartFinDatabase();
  });
});

describe('C3A r4 — escenario r3 en el mismo proceso (prueba negativa) y después de reiniciar', () => {
  test('sin reiniciar módulos: rechazo por generación obsoleta, B persistida, sin escrituras en la base; tras reiniciar se acepta B', async () => {
    startProcess();
    await lifecycle.openSmartFinDatabase(); // fresh installation: generation A, activated in this process
    const generationA = JSON.parse(state.metadata!).activeGeneration.generationId;
    const seeded = await dumpThroughApp();
    await lifecycle.closeSmartFinDatabase();
    const shaClosed = fileSha();
    state.metadata = null; // forget-metadata (synthetic), same process
    const error = await lifecycle.openSmartFinDatabase().then(() => null, (reason: unknown) => reason as Error);
    expect(String(error)).toContain('obsolete database generation');
    const metadataB = JSON.parse(state.metadata!);
    expect(metadataB.activeGeneration.generationId).not.toBe(generationA); // B was persisted by the resolver
    expect(metadataB.activeGeneration.origin).toBe('legacyAdoption');
    expect(fileSha()).toBe(shaClosed); // no write to the financial database, schema_migrations or the revision counter
    expect(jsBinding).toBeNull();
    const second = await lifecycle.openSmartFinDatabase().then(() => null, (reason: unknown) => reason as Error);
    expect(second).not.toBeNull(); // the failure stays latched until the process restarts
    startProcess(); // real restart equivalent: B is accepted, rows unchanged
    const after = await dumpThroughApp();
    expect(JSON.parse(state.metadata!).activeGeneration.generationId).toBe(metadataB.activeGeneration.generationId);
    expect(legacy.canonical(after)).toBe(legacy.canonical(seeded));
    await lifecycle.closeSmartFinDatabase();
  });
});

describe('C3A r4 — veredicto conjunto de dos etapas (host)', () => {
  const { verdict } = require('../scripts/c3a/verify-twostage-r4.cjs') as {
    verdict: (pair: string, a: string, b: string, manifest: string) => { approved: boolean; failures: string[] } };
  function pair(changes: { aNonce?: string; bNonce?: string; tamper?: boolean; pidAfter?: string; bMissing?: boolean; bPassed?: boolean } = {}) {
    const dir = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r4-verdict-'));
    const a = JSON.stringify({ campaign: 'phasec3a-js-adopt-stage', passed: true, cases: [{ name: 'legacy-installation-stage', passed: true,
      evidence: { process: { nonce: changes.aNonce ?? 'n-a', applicationCreatedAtMs: 1000, processStartElapsedRealtime: 50, bootCount: 1, pid: 11 } } }] });
    fs.writeFileSync(join(dir, 'a.json'), a);
    const shaA = sha256(a);
    const b = JSON.stringify({ campaign: 'phasec3a-js-adopt-verify', passed: changes.bPassed ?? true, cases: [{ name: 'legacy-installation-adopted-in-new-process',
      passed: changes.bPassed ?? true, evidence: { hostStageASha256: shaA, stageANonce: changes.aNonce ?? 'n-a',
        process: { nonce: changes.bNonce ?? 'n-b', applicationCreatedAtMs: 2000, processStartElapsedRealtime: 90, bootCount: 1, pid: 12 } } }] });
    if (!changes.bMissing) fs.writeFileSync(join(dir, 'b.json'), b);
    fs.writeFileSync(join(dir, 'm.json'), JSON.stringify({ stageASha256: shaA, hostStageAMd5: 'x', pushedMd5: 'x', pidBeforeForceStop: '11',
      pidAfterForceStop: changes.pidAfter ?? '', dataCleared: false }));
    if (changes.tamper) fs.writeFileSync(join(dir, 'a.json'), a.replace('n-a', 'n-z'));
    return verdict('adopt', join(dir, 'a.json'), join(dir, 'b.json'), join(dir, 'm.json'));
  }
  test('par completo y coherente: aprobado', () => { expect(pair()).toMatchObject({ approved: true, failures: [] }); });
  test.each([
    ['evidencia A alterada tras el hash del runner', { tamper: true }, 'changed after it was hashed'],
    ['mismo nonce (no es un proceso nuevo)', { bNonce: 'n-a' }, 'not a new process'],
    ['etapa B ausente', { bMissing: true }, 'Stage B evidence missing'],
    ['etapa B no aprobada', { bPassed: false }, 'did not pass'],
    ['proceso A vivo tras force-stop', { pidAfter: '11' }, 'still alive'],
  ])('%s: nunca aprobado', (_label, changes, message) => {
    const result = pair(changes);
    expect(result.approved).toBe(false);
    expect(result.failures.join(' | ')).toContain(message);
  });
});

describe('C3A r4 — arnés y runner (fuente)', () => {
  const harness = String(fs.readFileSync('scripts/c3a/phaseC3AHarness.js', 'utf8'));
  const runner = String(fs.readFileSync('scripts/c3a/run-c3a-twostage-r4.ps1', 'utf8')).replace(/^#.*$/gm, '');
  test('la etapa B compara contra la copia del host y exige un proceso nuevo y datos no borrados', () => {
    expect(harness).toContain("const host = await hostStageA(stage, 'legacy-installation-stage');");
    expect(harness).toContain('assertNewProcess(proc, a.process);');
    expect(harness).toContain("check(marker.nonce === a.process.nonce, 'App data cleared or replaced between stages');");
    expect(harness).toContain("check(adoption.before === before.databaseSha256 && adoption.after === before.databaseSha256, 'Adoption modified the database bytes');");
  });
  test('el runner termina solo el paquete sintético con force-stop verificado por pidof y nunca limpia datos entre etapas', () => {
    expect(runner).toContain('& adb -s $Serial shell am force-stop $package');
    expect(runner).toContain('pidof $package');
    expect(runner).not.toMatch(/pm clear|uninstall|Start-Sleep -Seconds/);
    expect(runner).toContain('-PreserveData');
    expect(runner.indexOf('$stageASha=')).toBeLessThan(runner.indexOf('-Campaign $stageBCampaign'));
  });
});
