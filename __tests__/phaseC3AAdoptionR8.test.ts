// C3A r8: reglas del veredicto de adopción en dos procesos (scripts/c3a/phaseC3AAdoptionR8.js), el mismo código que ejecuta
// el arnés dentro del APK sintético y el verificador del host. Capa: Node, con evidencia FABRICADA en esta prueba para
// ejercitar las reglas (incluidas variantes deliberadamente incorrectas). No es evidencia de ningún dispositivo y no
// demuestra qué difusión entrega Android 15: eso solo lo puede mostrar la traza leída en la ejecución Android.
type Fs = {
  readFileSync: (f: string, e: 'utf8') => string; mkdtempSync: (p: string) => string;
  writeFileSync: (f: string, d: string) => void; rmSync: (f: string, o: { recursive: boolean; force: boolean }) => void;
};
const fs = require('node:fs') as Fs;
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: string) => { digest: (e: 'hex') => string } } };
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
export {};

interface Meta {
  formatVersion: number; installationId: string; datasetId: string; locationEpoch: number; parseFailed?: boolean;
  activeGeneration: { generationId: string; fileName: string; status: string; origin: string; fileIdentity: string | null; recordedAt: string };
}
interface State {
  metadata: Meta | null; journal: boolean; jsBinding: string | null; identity: string; databaseSha256: string;
  files: string[]; fileSizes: Record<string, number>;
}
interface Proc { nonce: string; applicationCreatedAtMs: number; processStartElapsedRealtime: number; bootCount: number; pid: number }
type Dump = Record<string, Array<Record<string, unknown>>>;
interface Summary { tables: number; rowCounts: Record<string, number>; schemaMigrations: unknown[]; financialDataRevision: unknown[]; commandIds: unknown[] }
interface StageA { process: Proc; native: State; walPending: boolean; dump: Dump; summary: Summary }
interface Entry { at: number; message: string }
interface Trace { component: string; detail: string; outcome: string | null; startedAt: number; finishedAt: number; recordedAt: number; generationId: string }
interface StageB {
  process: Proc; hostStageASha256: string; stageANonce: string; walPending: boolean; scenario: string; trace: Trace | null;
  window: { startedAt: number; adoptedAt: number | null }; before: State; observe: Entry[]; observeAfter: Entry[];
  nativeEvents: Array<{ event: string }>; adoption: null | { before: string; after: string; generationId: string; metadata: Meta };
  jsAdoptionCalls: number; filesAfterAdoption: string[] | null; metadataAfterJsOpen: Meta;
  binding: { managed: boolean; generationId: string; fileName: string }; dump: Dump; summary: Summary;
  closedAfterJs: { databaseSha256: string; identity: string; jsBinding: string | null };
}
interface Decision { scenario: string; trace: Trace | null }
const rules = require('../scripts/c3a/phaseC3AAdoptionR8.js') as {
  RECOVERY_ACTIONS: string[]; EXPECTED_TABLES: number;
  parseObserveLog: (text: unknown) => Entry[];
  recoveryRuns: (entries: Entry[]) => Array<{ component: string; detail: string; startedAt: number; finishedAt: number | null; outcome: string | null }>;
  classifyAdoption: (input: Record<string, unknown>) => Decision;
  verifyAdoption: (a: StageA, b: StageB, options: { fileName: string; walRows?: string[] }) => { scenario: string; generationId: string };
};
const hostVerifier = require('../scripts/c3a/verify-twostage-r8.cjs') as {
  verdict: (...a: string[]) => { approved: boolean; failures: string[]; adoption: null | { scenario: string; tables: number; financialFingerprintSha256: string } };
};

const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const FILE = 'phase5b2_synthetic.db';
const IDENTITY = '64512:115428';
const HASH = 'a'.repeat(64);
const WAL_ROWS = ['c3a-wal-1', 'c3a-wal-2'];
const GENERATION = '11111111-2222-4333-8444-555555555555';
const T_A = 1794000000000; // etapa A (reloj fabricado)
const T_B = 1794000009000; // Application.onCreate de la etapa B
const BOOT = 'android.intent.action.BOOT_COMPLETED';
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Filas de una tabla del volcado fabricado (la tabla existe siempre en estas pruebas). */
const tableRows = (value: Dump, table: string) => value[table]!;
const first = <T,>(list: T[]): T => list[0]!;
const second = <T,>(list: T[]): T => list[1]!;

function dump(wal: boolean): Dump {
  const tables: Dump = {
    accounts: [{ id: 'bank', balance_amount: 1000000 }, ...(wal ? WAL_ROWS.map(id => ({ id, balance_amount: 1 })) : [])],
    transactions: [{ id: 't1', amount: 3000 }, { id: 't2', amount: 100000 }],
    installment_purchases: [{ id: 'p1', total_cents: 300000 }],
    installment_allocations: [{ id: 'al1', command_id: 'cmd-1', amount_cents: 100000 }],
    installment_plan_revisions: [{ id: 'r1', revision: 1 }],
    schema_migrations: [{ version: 1 }, { version: 2 }],
    financial_data_revision: [{ id: 1, revision: 7 }],
  };
  for (let i = Object.keys(tables).length; i < rules.EXPECTED_TABLES; i++) tables['table_' + String(i).padStart(2, '0')] = [];
  return tables;
}
const summary = (value: Dump): Summary => ({
  tables: Object.keys(value).length, rowCounts: Object.fromEntries(Object.entries(value).map(([table, rows]) => [table, rows.length])),
  schemaMigrations: tableRows(value, 'schema_migrations'), financialDataRevision: tableRows(value, 'financial_data_revision'),
  commandIds: tableRows(value, 'installment_allocations').map(row => row.command_id ?? null),
});
const files = (wal: boolean) => (wal ? [FILE, FILE + '-shm', FILE + '-wal'] : [FILE, FILE + '-journal']);
const sizes = (wal: boolean): Record<string, number> => (wal ? { [FILE]: 651264, [FILE + '-shm']: 32768, [FILE + '-wal']: 24752 } : { [FILE]: 651264, [FILE + '-journal']: 0 });
const metadata = (recordedAtMs: number): Meta => ({
  formatVersion: 1, installationId: '22222222-2222-4222-8222-222222222222', datasetId: '33333333-3333-4333-8333-333333333333', locationEpoch: 1,
  activeGeneration: { generationId: GENERATION, fileName: FILE, status: 'active', origin: 'legacyAdoption', fileIdentity: IDENTITY,
    recordedAt: new Date(recordedAtMs).toISOString() },
});
function stageA(wal = false): StageA {
  const value = dump(wal);
  return {
    process: { nonce: 'nonce-a', applicationCreatedAtMs: T_A, processStartElapsedRealtime: 100, bootCount: 14, pid: 4000 },
    native: { metadata: null, journal: false, jsBinding: null, identity: IDENTITY, databaseSha256: HASH, files: files(wal), fileSizes: sizes(wal) },
    walPending: wal, dump: value, summary: summary(value),
  };
}
/** Escenario A: nadie resolvió antes de JS; JS dispara la adopción. */
function stageBJs(a: StageA): StageB {
  const meta = metadata(T_B + 520);
  return {
    process: { nonce: 'nonce-b', applicationCreatedAtMs: T_B, processStartElapsedRealtime: 900, bootCount: 14, pid: 4100 },
    hostStageASha256: 'b'.repeat(64), stageANonce: a.process.nonce, walPending: a.walPending, scenario: 'js', trace: null,
    window: { startedAt: T_B + 500, adoptedAt: T_B + 530 },
    before: { ...clone(a.native) }, observe: [], observeAfter: [], nativeEvents: [],
    adoption: { before: HASH, after: HASH, generationId: GENERATION, metadata: meta }, jsAdoptionCalls: 1, filesAfterAdoption: files(a.walPending),
    metadataAfterJsOpen: clone(meta), binding: { managed: true, generationId: GENERATION, fileName: FILE },
    dump: clone(a.dump), summary: summary(a.dump), closedAfterJs: { databaseSha256: 'c'.repeat(64), identity: IDENTITY, jsBinding: null },
  };
}
/** Escenario B: un abridor nativo (aquí, el receptor de recuperación) adoptó en este proceso antes de la comprobación JS. */
function stageBNative(a: StageA): StageB {
  const meta = metadata(T_B + 70);
  const observe = [{ at: T_B + 50, message: 'receiver.start:' + BOOT }, { at: T_B + 90, message: 'receiver.recover:none' }];
  const b = stageBJs(a);
  // Con WAL pendiente el abridor nativo recupera/consolida el WAL: los bytes cambian legítimamente y el -wal desaparece.
  const before: State = a.walPending
    ? { ...clone(a.native), metadata: meta, databaseSha256: 'd'.repeat(64), files: [FILE, FILE + '-journal'], fileSizes: sizes(false) }
    : { ...clone(a.native), metadata: meta };
  return {
    ...b, scenario: 'native-early', before, observe, observeAfter: clone(observe), adoption: null, jsAdoptionCalls: 0, filesAfterAdoption: null,
    window: { startedAt: T_B + 500, adoptedAt: null }, metadataAfterJsOpen: clone(meta),
    nativeEvents: [{ event: 'cleanup.acquired' }, { event: 'participant.independent' }, { event: 'connection:{"journal":"truncate"}' }],
    trace: { component: 'receiver', detail: BOOT, outcome: 'none', startedAt: T_B + 50, finishedAt: T_B + 90, recordedAt: T_B + 70, generationId: GENERATION },
  };
}
const verify = (a: StageA, b: StageB) => rules.verifyAdoption(a, b, { fileName: FILE, walRows: WAL_ROWS });
/** Aplica una variante incorrecta a evidencia válida y devuelve el mensaje con el que el veredicto la rechaza. */
function rejected(build: (a: StageA) => StageB, mutate: (b: StageB, a: StageA) => void, wal = false): string {
  const a = stageA(wal);
  const b = build(a);
  expect(() => verify(a, b)).not.toThrow(); // la base es válida: lo que falla es la variante
  mutate(b, a);
  try { verify(a, b); } catch (error) { return (error as Error).message; }
  return 'ACCEPTED';
}

describe('C3A r8 — los dos escenarios legítimos de la etapa B', () => {
  test.each([false, true])('1. adopción únicamente desde JS (WAL=%s): aprobada como escenario js', wal => {
    const a = stageA(wal);
    expect(verify(a, stageBJs(a))).toMatchObject({ scenario: 'js', generationId: GENERATION });
  });
  test.each([false, true])('2. adopción nativa anticipada válida (WAL=%s): aprobada como native-early, sin segunda adopción', wal => {
    const a = stageA(wal);
    const b = stageBNative(a);
    expect(b.jsAdoptionCalls).toBe(0);
    expect(verify(a, b)).toMatchObject({ scenario: 'native-early', generationId: GENERATION, trace: { component: 'receiver', detail: BOOT } });
  });
  test('la adopción anticipada por el Worker también es una ruta autorizada y trazada', () => {
    const a = stageA();
    const b = stageBNative(a);
    b.observe = [{ at: T_B + 40, message: 'worker.start:legacy' }, { at: T_B + 95, message: 'worker.result:Success' }];
    b.observeAfter = clone(b.observe);
    b.trace = { component: 'worker', detail: 'legacy', outcome: 'Success', startedAt: T_B + 40, finishedAt: T_B + 95, recordedAt: T_B + 70, generationId: GENERATION };
    expect(verify(a, b).scenario).toBe('native-early');
  });
  test('las cuatro acciones registradas del receptor son las del manifiesto de producción', () => {
    const manifest = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
    const receiver = manifest.slice(manifest.indexOf('SmartFinSubscriptionRecoveryReceiver'), manifest.indexOf('</receiver>'));
    expect([...receiver.matchAll(/<action android:name="([^"]+)"/g)].map(m => m[1])).toEqual(rules.RECOVERY_ACTIONS);
  });
});

describe('C3A r8 — variantes incorrectas: el veredicto sigue detectando fallos reales', () => {
  test('3. metadatos aparecidos antes de terminar la etapa A', () => {
    expect(rejected(stageBNative, (_b, a) => { a.native.metadata = metadata(T_A + 10); })).toBe('Resolver metadata appeared before stage A finished');
    // …o entre etapas: registrados antes de que naciera el proceso de la etapa B.
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.recordedAt = new Date(T_B - 1).toISOString(); }))
      .toBe('Resolver metadata predates the stage B process (it appeared before or between the stages)');
  });
  test('4. metadatos que apuntan a otro archivo', () => {
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.fileName = 'smartfin.db'; })).toBe('Early adoption metadata points to another file: smartfin.db');
    expect(rejected(stageBJs, b => { b.adoption!.metadata.activeGeneration.fileName = 'smartfin.db'; })).toBe('JS adoption metadata points to another file: smartfin.db');
  });
  test('5. identidad física incorrecta', () => {
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.fileIdentity = '64512:999'; }))
      .toBe('Early adoption physical identity mismatch: 64512:999, expected ' + IDENTITY);
    expect(rejected(stageBNative, b => { b.before.identity = '64512:999'; })).toBe(`Database file replaced between stages: ${IDENTITY} -> 64512:999`);
    expect(rejected(stageBJs, b => { b.closedAfterJs.identity = '64512:999'; })).toBe('Identity or JS binding wrong after the JS close');
  });
  test('6. metadatos corruptos', () => {
    const corrupt = { diagnostic: 'metadataParseFailed', parseFailed: true, parseError: 'x', unparsedText: '{' } as unknown as Meta;
    expect(rejected(stageBNative, b => { b.before.metadata = corrupt; })).toBe('Early adoption metadata corrupt or not format 1');
    expect(rejected(stageBNative, b => { b.before.metadata!.formatVersion = 2; })).toBe('Early adoption metadata corrupt or not format 1');
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.status = 'initializing'; }))
      .toBe('Early adoption is not an active legacy adoption: initializing/legacyAdoption');
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.origin = 'freshInstall'; }))
      .toBe('Early adoption is not an active legacy adoption: active/freshInstall');
  });
  test('7. dos adopciones incompatibles', () => {
    const other = '99999999-2222-4333-8444-555555555555';
    expect(rejected(stageBNative, b => { b.metadataAfterJsOpen.activeGeneration.generationId = other; }))
      .toBe('The resolver metadata changed after the adoption (second or incompatible adoption)');
    expect(rejected(stageBNative, b => { b.binding.generationId = other; })).toBe('JS opened another generation');
    expect(rejected(stageBNative, (b, a) => { b.jsAdoptionCalls = 1; b.adoption = stageBJs(a).adoption; })).toBe('JS executed a second adoption after the native one');
    expect(rejected(stageBJs, b => { b.adoption!.generationId = other; })).toBe('Adoption result and metadata disagree');
  });
  test('8. migración o escritura inesperada', () => {
    expect(rejected(stageBNative, b => { tableRows(b.dump, 'schema_migrations').push({ version: 3 }); b.summary = summary(b.dump); }))
      .toBe('Financial rows differ from the host stage A evidence: schema_migrations');
    expect(rejected(stageBNative, b => { b.before.databaseSha256 = 'e'.repeat(64); })).toBe('The early native opener changed the database bytes');
    expect(rejected(stageBJs, b => { b.before.databaseSha256 = 'e'.repeat(64); })).toBe('Database bytes changed between stages');
    expect(rejected(stageBJs, b => { b.adoption!.after = 'e'.repeat(64); })).toBe('Adoption modified the database bytes');
    expect(rejected(stageBJs, b => { b.filesAfterAdoption = [FILE]; })).toBe('Adoption created or removed database files');
    expect(rejected(stageBJs, b => { b.before.fileSizes[FILE + '-wal'] = 0; }, true)).toBe('Pending WAL frames lost before adoption');
  });
  test('9. restauración pendiente ignorada', () => {
    expect(rejected(stageBNative, b => { b.before.journal = true; })).toBe('A restore journal is pending: no opener may adopt or open');
    expect(rejected(stageBJs, b => { b.before.journal = true; })).toBe('A restore journal is pending: no opener may adopt or open');
    expect(rejected(stageBJs, (_b, a) => { a.native.journal = true; })).toBe('A restore journal existed when stage A finished');
  });
  test('10. Worker u otro abridor sin permiso del coordinador', () => {
    const worker = (b: StageB) => {
      b.observe = [{ at: T_B + 40, message: 'worker.start:legacy' }, { at: T_B + 95, message: 'worker.result:Success' }];
      b.observeAfter = clone(b.observe);
    };
    expect(rejected(stageBNative, b => { worker(b); b.nativeEvents = [{ event: 'cleanup.acquired' }, { event: 'connection:{}' }]; }))
      .toBe('The early native opener shows no coordinator participant permit');
    expect(rejected(stageBNative, b => { b.nativeEvents = [{ event: 'owner.acquired' }, { event: 'participant.borrowed' }, { event: 'connection:{}' }]; }))
      .toBe('The early native opener shows no coordinator participant permit');
    expect(rejected(stageBNative, b => { b.nativeEvents = [{ event: 'participant.independent' }]; })).toBe('The early native opener shows no database connection');
    expect(rejected(stageBNative, b => { worker(b); second(b.observe).message = 'worker.result:Failure'; b.observeAfter = clone(b.observe); }))
      .toBe('The Worker that brackets the adoption reported a failure');
    expect(rejected(stageBNative, b => { first(b.observe).message = 'receiver.start:android.intent.action.USER_PRESENT'; }))
      .toBe('Recovery receiver started by an unregistered action: android.intent.action.USER_PRESENT');
  });
  test('11. mismo proceso utilizado entre etapas', () => {
    expect(rejected(stageBNative, (b, a) => { b.process.nonce = a.process.nonce; })).toBe('Same Application.onCreate nonce: not a new process');
    expect(rejected(stageBJs, (b, a) => { b.process.applicationCreatedAtMs = a.process.applicationCreatedAtMs; })).toBe('Process not created after stage A');
    expect(rejected(stageBJs, (b, a) => { b.process.processStartElapsedRealtime = a.process.processStartElapsedRealtime; })).toBe('Same process start time');
    expect(rejected(stageBJs, b => { b.stageANonce = 'another'; })).toBe('App data cleared or replaced between stages');
  });
  test('12. evidencia incompleta', () => {
    for (const field of ['process', 'before', 'observe', 'observeAfter', 'nativeEvents', 'binding', 'dump', 'summary', 'closedAfterJs', 'metadataAfterJsOpen', 'window'] as const)
      expect(rejected(stageBNative, b => { delete (b as Partial<StageB>)[field]; })).toBe('Stage B evidence incomplete: ' + field);
    expect(rejected(stageBJs, (_b, a) => { delete (a as Partial<StageA>).dump; })).toBe('Stage A evidence incomplete');
    expect(rejected(stageBJs, (_b, a) => { delete a.dump.table_40; })).toBe('Stage A dump does not cover the 43 tables');
    expect(rejected(stageBJs, b => { delete b.dump.table_40; })).toBe('Stage B dump does not cover the 43 tables of stage A');
    expect(rejected(stageBJs, b => { b.adoption = null; })).toBe('Scenario js without its adoption evidence');
    expect(rejected(stageBJs, b => { b.window.adoptedAt = null; })).toBe('Adoption window missing');
    expect(rejected(stageBNative, b => { b.scenario = 'js'; })).toBe('Stage B reported scenario js, the evidence shows native-early');
  });
  test('13. huella financiera diferente', () => {
    expect(rejected(stageBNative, b => { first(tableRows(b.dump, 'transactions')).amount = 3001; })).toBe('Financial rows differ from the host stage A evidence: transactions');
    expect(rejected(stageBJs, b => { first(tableRows(b.dump, 'accounts')).balance_amount = 1; })).toBe('Financial rows differ from the host stage A evidence: accounts');
    expect(rejected(stageBJs, b => { first(tableRows(b.dump, 'installment_allocations')).command_id = 'cmd-2'; })).toBe('Financial rows differ from the host stage A evidence: installment_allocations');
    expect(rejected(stageBJs, b => { first(tableRows(b.dump, 'financial_data_revision')).revision = 8; })).toBe('Financial rows differ from the host stage A evidence: financial_data_revision');
    expect(rejected(stageBJs, b => { b.summary.commandIds = ['cmd-2']; })).toBe('command_id values changed');
    expect(rejected(stageBNative, b => { b.dump.accounts = tableRows(b.dump, 'accounts').filter(row => row.id !== WAL_ROWS[1]); }, true))
      .toBe('Financial rows differ from the host stage A evidence: accounts');
  });
  test('14. ausencia de trazabilidad de la adopción anticipada', () => {
    expect(rejected(stageBNative, b => { b.observe = []; })).toBe('No trace of the native opener that adopted before JavaScript');
    // Proximidad temporal no basta: un receptor que terminó ANTES de que se registraran los metadatos no los explica.
    expect(rejected(stageBNative, b => { second(b.observe).at = T_B + 60; })).toBe('No trace of the native opener that adopted before JavaScript');
    expect(rejected(stageBNative, b => { b.observe = [first(b.observe)]; })).toBe('A native recovery is still running when the JS check starts');
    expect(rejected(stageBNative, b => { b.trace!.detail = 'android.intent.action.TIME_SET'; })).toBe('Stage B trace differs from its own evidence');
    // En el escenario js, una recuperación nativa que se solapa con la ventana de adopción impide atribuirla.
    expect(rejected(stageBJs, b => { b.observeAfter = [{ at: T_B + 510, message: 'receiver.start:' + BOOT }, { at: T_B + 540, message: 'receiver.recover:none' }]; }))
      .toBe('A native recovery overlapped the JS adoption window: the adoption cannot be attributed');
    expect(rejected(stageBJs, b => { b.observeAfter = [{ at: T_B + 510, message: 'receiver.start:' + BOOT }]; }))
      .toBe('A native recovery overlapped the JS adoption window: the adoption cannot be attributed');
  });
  test('una recuperación nativa terminada antes de la ventana no impide el escenario js (instalación sin base en ese momento)', () => {
    const a = stageA();
    const b = stageBJs(a);
    b.observe = [{ at: T_B + 50, message: 'receiver.start:' + BOOT }, { at: T_B + 90, message: 'receiver.recover:none' }];
    b.observeAfter = clone(b.observe);
    expect(verify(a, b).scenario).toBe('js');
  });
});

describe('C3A r8 — log de observación', () => {
  test('líneas "<ms> <mensaje>"; una línea mal formada es un error, no se omite', () => {
    expect(rules.parseObserveLog(`${T_B} receiver.start:${BOOT}\n${T_B + 5} receiver.recover:none\n`)).toEqual([
      { at: T_B, message: 'receiver.start:' + BOOT }, { at: T_B + 5, message: 'receiver.recover:none' }]);
    expect(rules.parseObserveLog('')).toEqual([]);
    expect(() => rules.parseObserveLog('garbage')).toThrow('Observation log line malformed');
    expect(() => rules.parseObserveLog(undefined)).toThrow('Observation log unavailable');
  });
  test('empareja cada inicio con su final, por componente y en orden; un final sin inicio es un error', () => {
    const runs = rules.recoveryRuns([{ at: 1, message: 'receiver.start:A' }, { at: 2, message: 'worker.start:legacy' }, { at: 3, message: 'js:note' },
      { at: 4, message: 'receiver.recover:none' }, { at: 5, message: 'receiver.start:B' }, { at: 6, message: 'worker.result:Retry' }]);
    expect(runs).toEqual([
      { component: 'receiver', detail: 'A', startedAt: 1, finishedAt: 4, outcome: 'none' },
      { component: 'worker', detail: 'legacy', startedAt: 2, finishedAt: 6, outcome: 'Retry' },
      { component: 'receiver', detail: 'B', startedAt: 5, finishedAt: null, outcome: null }]);
    expect(() => rules.recoveryRuns([{ at: 1, message: 'receiver.recover:none' }])).toThrow('Recovery completion without its start');
  });
});

describe('C3A r8 — veredicto conjunto del host (verify-twostage-r8.cjs)', () => {
  let dir = '';
  beforeAll(() => { dir = fs.mkdtempSync(join(tmpdir(), 'c3a-r8-')); });
  afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const write = (name: string, value: unknown) => { const file = join(dir, name); fs.writeFileSync(file, JSON.stringify(value)); return file; };
  function pair(label: string, wal: boolean, build: (a: StageA) => StageB, mutate: (b: StageB) => void = () => undefined) {
    const a = stageA(wal);
    const stageAText = JSON.stringify({ campaign: wal ? 'phasec3a-js-adopt-wal-stage' : 'phasec3a-js-adopt-stage', passed: true,
      cases: [{ name: 'legacy-installation-stage', passed: true, evidence: a }] });
    const stageAFile = join(dir, label + '-a.json');
    fs.writeFileSync(stageAFile, stageAText);
    const b = build(a);
    b.hostStageASha256 = sha(stageAText);
    mutate(b);
    const stageBFile = write(label + '-b.json', { campaign: wal ? 'phasec3a-js-adopt-wal-verify' : 'phasec3a-js-adopt-verify', passed: true,
      cases: [{ name: 'legacy-installation-adopted-in-new-process', passed: true, evidence: b }] });
    const manifest = write(label + '-m.json', { stageASha256: sha(stageAText), hostStageAMd5: 'm', pushedMd5: 'm', pidBeforeForceStop: '4000', pidAfterForceStop: '', dataCleared: false });
    return hostVerifier.verdict(wal ? 'adopt-wal' : 'adopt', stageAFile, stageBFile, manifest);
  }
  test('ambos escenarios aprobados, con escenario, 43 tablas y huella financiera canónica en el veredicto', () => {
    const js = pair('js', false, stageBJs), native = pair('native', false, stageBNative), nativeWal = pair('native-wal', true, stageBNative);
    expect(js).toMatchObject({ approved: true, failures: [], adoption: { scenario: 'js', tables: 43 } });
    expect(native).toMatchObject({ approved: true, failures: [], adoption: { scenario: 'native-early', tables: 43 } });
    expect(nativeWal).toMatchObject({ approved: true, adoption: { scenario: 'native-early' } });
    expect(native.adoption!.financialFingerprintSha256).toBe(js.adoption!.financialFingerprintSha256);
    expect(native.adoption!.financialFingerprintSha256).toMatch(/^[0-9a-f]{64}$/);
  });
  test('una etapa B aprobada por el dispositivo pero que incumple las reglas no la aprueba el host', () => {
    const tampered = pair('tampered', false, stageBNative, b => { first(tableRows(b.dump, 'transactions')).amount = 1; });
    expect(tampered.approved).toBe(false);
    expect(tampered.failures).toEqual(['Adoption rules (r8): Financial rows differ from the host stage A evidence: transactions']);
    const untraced = pair('untraced', false, stageBNative, b => { b.observe = []; });
    expect(untraced.failures).toEqual(['Adoption rules (r8): No trace of the native opener that adopted before JavaScript']);
    const wrongPair = pair('wrong-pair', true, stageBNative, b => { b.walPending = false; });
    expect(wrongPair.approved).toBe(false);
  });
  test('sin etapa B o con evidencia r7 (sin los campos r8) no hay aprobación', () => {
    const a = stageA();
    const stageAFile = write('only-a.json', { campaign: 'phasec3a-js-adopt-stage', passed: true, cases: [{ name: 'legacy-installation-stage', passed: true, evidence: a }] });
    const missing = hostVerifier.verdict('adopt', stageAFile, join(dir, 'missing.json'), join(dir, 'missing-manifest.json'));
    expect(missing.approved).toBe(false);
    expect(missing.failures).toEqual(expect.arrayContaining(['Stage B evidence missing', 'Adoption evidence missing: the r8 rules cannot be evaluated']));
    const r7Shape = pair('r7-shape', false, stageBJs, b => { delete (b as Partial<StageB>).dump; delete (b as Partial<StageB>).observe; });
    expect(r7Shape.failures).toEqual(['Adoption rules (r8): Stage B evidence incomplete: observe']);
  });
  test('el par same-process conserva el veredicto r4 sin reglas de adopción', () => {
    expect(hostVerifier.verdict('same-process', join(dir, 'x.json'), join(dir, 'y.json'), join(dir, 'z.json'))).toMatchObject({ approved: false, adoption: null });
  });
});

// Cada regla tiene al menos una variante que solo ella detecta (ejecución de mutaciones: docs/validacion-resolvedor-c3a-r8/node).
describe('C3A r8 — comprobaciones defensivas de forma y coherencia', () => {
  const unsafe = <T,>(value: unknown) => value as T;
  test('evidencia de la etapa A: par, vínculo JS, identidad, hash y tablas con filas', () => {
    expect(rejected(stageBJs, (_b, a) => { a.walPending = true; })).toBe('Stage A evidence belongs to the other pair');
    expect(rejected(stageBJs, (_b, a) => { a.native.jsBinding = GENERATION; })).toBe('A JS binding existed when stage A finished');
    expect(rejected(stageBJs, (b, a) => { a.native.identity = 'inode'; b.before.identity = 'inode'; })).toBe('Stage A physical identity missing');
    expect(rejected(stageBJs, (b, a) => { a.native.databaseSha256 = 'short'; b.before.databaseSha256 = 'short'; })).toBe('Stage A database hash missing');
    expect(rejected(stageBJs, (b, a) => { a.dump.transactions = []; b.dump.transactions = []; a.summary = summary(a.dump); b.summary = summary(b.dump); }))
      .toBe('Stage A dump lacks rows of transactions');
  });
  test('identidad de proceso y estado de la etapa B', () => {
    expect(rejected(stageBJs, b => { b.process = unsafe<Proc>('pid 1'); })).toBe('Process identity missing');
    expect(rejected(stageBJs, b => { b.before.jsBinding = GENERATION; })).toBe('A JS connection binding survived the previous process');
    expect(rejected(stageBJs, b => { b.before.files = ['smartfin.db']; })).toBe('Stage B file listing incomplete');
    expect(rejected(stageBJs, b => { b.nativeEvents = unsafe<StageB['nativeEvents']>('none'); })).toBe('Stage B evidence incomplete');
    expect(rejected(stageBJs, b => { b.hostStageASha256 = 'not-a-hash'; })).toBe('Stage B evidence incomplete');
    expect(rejected(stageBJs, b => { b.binding.managed = false; })).toBe('JS binding is not the managed legacy file');
    expect(rejected(stageBJs, b => { b.binding.fileName = 'smartfin.db'; })).toBe('JS binding is not the managed legacy file');
  });
  test('metadatos de adopción ausentes o sin generación válida', () => {
    expect(rejected(stageBJs, b => { b.adoption!.metadata = unsafe<Meta>(null); })).toBe('JS adoption metadata missing');
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.generationId = 'not-a-uuid'; })).toBe('Early adoption metadata corrupt or not format 1');
    expect(rejected(stageBNative, b => { b.before.metadata!.activeGeneration.recordedAt = 'yesterday'; })).toBe('Early adoption metadata corrupt or not format 1');
  });
  test('el resumen debe coincidir aunque el volcado coincida (migraciones, revisión, recuentos)', () => {
    expect(rejected(stageBJs, b => { b.summary.schemaMigrations = []; })).toBe('schema_migrations changed');
    expect(rejected(stageBJs, b => { b.summary.financialDataRevision = []; })).toBe('financial_data_revision changed');
    expect(rejected(stageBJs, b => { b.summary.rowCounts = { ...b.summary.rowCounts, transactions: 99 }; })).toBe('Row counts changed');
  });
  test('con WAL pendiente las filas confirmadas en el WAL deben estar: no basta con que ambas etapas coincidan', () => {
    const withoutWalRow = (value: Dump) => { value.accounts = tableRows(value, 'accounts').filter(row => row.id !== WAL_ROWS[1]); };
    expect(rejected(stageBNative, (b, a) => { withoutWalRow(a.dump); withoutWalRow(b.dump); a.summary = summary(a.dump); b.summary = summary(b.dump); }, true))
      .toBe('WAL row lost: ' + WAL_ROWS[1]);
  });
  test('log de observación: entradas y pares mal formados son errores', () => {
    expect(() => rules.recoveryRuns(unsafe<Entry[]>('log'))).toThrow('Observation entries missing');
    expect(() => rules.recoveryRuns([unsafe<Entry>({ at: 'now', message: 'receiver.start:x' })])).toThrow('Observation entry malformed');
    expect(() => rules.recoveryRuns([{ at: 1, message: 'receiver.start:x' }, { at: 2, message: 'receiver.result:x' }])).toThrow('Observation line of another component');
    expect(() => rules.recoveryRuns([{ at: 5, message: 'worker.start:legacy' }, { at: 4, message: 'worker.result:Retry' }])).toThrow('Recovery completion before its start');
    expect(() => rules.classifyAdoption(unsafe<Record<string, unknown>>(null))).toThrow('Adoption evidence missing');
    expect(() => rules.verifyAdoption(stageA(), unsafe<StageB>(null), { fileName: FILE })).toThrow('Stage B evidence incomplete');
  });
});
