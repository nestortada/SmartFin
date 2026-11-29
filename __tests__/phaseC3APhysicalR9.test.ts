// C3A r9 (DIAGNÓSTICO): analizador del host de las capturas físicas (scripts/c3a/phaseC3APhysicalR9.cjs). Capa: Node, con
// imágenes SQLite REALES creadas aquí con node:sqlite y capturas FABRICADAS con el mismo formato que registra el APK
// sintético. Ejercita el análisis, incluidas variantes deliberadamente incorrectas; no es evidencia de ningún dispositivo
// ni simula Android 15.
/** Minimal view of a Node Buffer (the project compiles without @types/node). */
interface Bytes {
  length: number; [index: number]: number; readUInt32BE: (offset: number) => number; writeUInt32BE: (value: number, offset: number) => number;
  readUInt16BE: (offset: number) => number; subarray: (start: number, end?: number) => Bytes; toString: (encoding: string) => string;
}
type Buffer = Bytes;
const { Buffer } = require('node:buffer') as { Buffer: { from: (value: Bytes | string) => Bytes } };
type Fs = {
  mkdtempSync: (p: string) => string; readFileSync: (f: string) => Buffer; writeFileSync: (f: string, d: Buffer) => void;
  rmSync: (f: string, o: { recursive: boolean; force: boolean }) => void;
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
interface Statement { run: (...values: unknown[]) => unknown }
interface Database { exec: (sql: string) => void; prepare: (sql: string) => Statement; close: () => void }
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => Database };
export {};

interface Stat { identity: string; size: number; ctimeSec: number; mtimeSec: number; mtimeMs: number }
interface Capture {
  seq: number; label: string; nonce: string; pid: number; elapsedRealtimeNanos: number; wallMs: number; present: boolean;
  stable: boolean; statBefore: Stat; statAfter: Stat; size: number; sha256: string; pageSize: number; header: string; pages: string[];
  copy: string; sidecars: { journal: number | null; wal: number | null; shm: number | null }; stack: string[]; locale: string;
  connection: string; captureError?: string; skipped?: string;
}
interface Transition {
  from: string; to: string; classification: string; changed: boolean; reason?: string;
  diff?: { sizeChanged: boolean; bytesChanged: number; headerChanges: Array<{ field: string }>; changedPages: Array<{ page: number; ranges: number[][]; headerOnly: boolean }> };
  logical?: { differentTables: string[]; internalChanges: { androidMetadata: unknown; master: boolean; pragmas: Array<{ name: string }> } };
}
interface Analysis {
  errors: string[]; warnings: string[];
  conclusion: { verdict: string; firstNativeChange?: { to: string; classification: string; pages: number[] } | null;
    androidMetadataHypothesis?: { status: string }; financialChange?: boolean; experiments?: Record<string, { changed: boolean }> };
  transitions: Record<string, Transition[]>;
  nativeRuns: Array<{ phase: string; callers: string[]; trace: unknown }>;
}
interface Evidence { process: { nonce: string }; observe: Array<{ at: number; message: string }> }
const physical = require('../scripts/c3a/phaseC3APhysicalR9.cjs') as {
  describeBuffer: (b: Buffer) => { size: number; sha256: string; pageSize: number; header: string; pages: string[] };
  diffBuffers: (a: Buffer, b: Buffer) => { changedPages: Array<{ page: number; bytes: number; ranges: number[][] }>; headerChanges: Array<{ field: string; before: unknown; after: unknown }> };
  pageOwners: (b: Buffer, master: Array<{ type: string; name: string; tbl_name: string; rootpage: number }>) => Map<number, { kind: string; name?: string }>;
  logicalState: (b: Buffer) => { master: Array<{ type: string; name: string; tbl_name: string; rootpage: number }>; appTableCount: number; androidMetadata: { rows: unknown[] } | null };
  analyze: (input: { records: Capture[]; copy: (name: string) => Buffer | null; stageA: Evidence; stageB: Evidence }) => Analysis;
};

let dir = '';
beforeAll(() => { dir = fs.mkdtempSync(join(tmpdir(), 'c3a-r9-test-')); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });
let counter = 0;
/** Builds an image with node:sqlite: two application tables (one index), android_metadata, optional edits. */
function image(edit?: (db: Database) => void, from?: Buffer): Buffer {
  const file = join(dir, `image-${counter++}.db`);
  if (from) fs.writeFileSync(file, from);
  const db = new DatabaseSync(file);
  if (!from) {
    db.exec(`PRAGMA page_size=4096; CREATE TABLE android_metadata (locale TEXT); INSERT INTO android_metadata VALUES ('es_CO');
      CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT, balance_amount REAL);
      CREATE TABLE transactions (id TEXT PRIMARY KEY, account_id TEXT, amount REAL, note TEXT);
      CREATE INDEX transactions_account ON transactions(account_id);`);
    const account = db.prepare('INSERT INTO accounts VALUES (?, ?, ?)');
    for (let i = 0; i < 40; i++) account.run('a' + i, 'Synthetic ' + i, 1000 * i);
    const movement = db.prepare('INSERT INTO transactions VALUES (?, ?, ?, ?)');
    for (let i = 0; i < 400; i++) movement.run('t' + i, 'a' + (i % 40), i * 3, i === 7 ? 'x'.repeat(9000) : 'synthetic');
  }
  if (edit) edit(db);
  db.close();
  return fs.readFileSync(file);
}
const BASE = (() => { let cached: Buffer | null = null; return () => (cached = cached ?? image()); })();
const withLocale = (locale: string) => image(db => db.prepare('UPDATE android_metadata SET locale = ?').run(locale), BASE());
const NONCE_A = 'aaaaaaaa-0000-4000-8000-000000000001', NONCE_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const T_A = 1_794_535_352_988, T_B = 1_794_535_360_789;
const RECEIVER = ['com.smartfin.SmartFinSubscriptionRemindersModule$Companion.withDatabase', 'com.smartfin.SmartFinFinancialDeletion.read',
  'com.smartfin.SmartFinFinancialDeletion.recover', 'com.smartfin.SmartFinSubscriptionRecoveryReceiver.onReceive$lambda$1$lambda$0'];
const DIRECT = ['com.smartfin.SmartFinSubscriptionRemindersModule$Companion.withDatabase', 'com.smartfin.PhaseC3AControl.physicalDirect'];
const NATIVE = ['withDatabase.beforeResolve', 'withDatabase.afterResolve', 'withDatabase.afterOpen', 'withDatabase.afterConfigure', 'withDatabase.afterBlock', 'withDatabase.afterClose'];

interface Scenario { records: Capture[]; copies: Map<string, Buffer>; stageA: Evidence; stageB: Evidence }
/**
 * A valid evidence set. `native` is the image the receiver leaves from its open on (A unchanged = no change); the direct
 * opener, the JS open and the three experiments leave the file as they find it.
 */
function scenario(native: Buffer = BASE()): Scenario {
  const copies = new Map<string, Buffer>();
  const records: Capture[] = [];
  const seq: Record<string, number> = {};
  let clock = 1_000_000_000;
  const add = (nonce: string, label: string, buf: Buffer, extra: Partial<Capture> = {}) => {
    seq[nonce] = (seq[nonce] ?? 0) + 1;
    clock += 1_000_000;
    const described = physical.describeBuffer(buf);
    const copy = `${String(seq[nonce]).padStart(3, '0')}-${nonce.slice(0, 8)}-${label}.db`;
    copies.set(copy, buf);
    const stat = { identity: '65050:242444', size: buf.length, ctimeSec: 100, mtimeSec: 100, mtimeMs: 100_000 };
    records.push({ seq: seq[nonce]!, label, nonce, pid: nonce === NONCE_A ? 25125 : 25300, elapsedRealtimeNanos: clock,
      wallMs: (nonce === NONCE_A ? T_A : T_B) + seq[nonce]! * 10, present: true, stable: true, statBefore: stat, statAfter: { ...stat },
      ...described, copy, sidecars: { journal: 0, wal: null, shm: null }, stack: [], locale: 'es_CO', connection: 'none', ...extra });
  };
  for (const label of ['stageA.closed', 'stageA.selfcheck', 'stageA.afterCopies']) add(NONCE_A, label, BASE(), { stack: ['com.smartfin.PhaseC3AControl.physicalCapture'] });
  NATIVE.forEach((label, i) => add(NONCE_B, label, i < 2 ? BASE() : native, { stack: RECEIVER, connection: i >= 2 && i < 5 ? 'open:idle' : 'none' }));
  add(NONCE_B, 'stageB.beforeJsCheck', native);
  NATIVE.forEach(label => add(NONCE_B, label, native, { stack: DIRECT }));
  for (const label of ['stageB.afterDirect', 'stageB.afterJsVerify', 'stageB.afterJsClose']) add(NONCE_B, label, native);
  for (const mode of ['a', 'b', 'c']) for (const step of ['before', 'afterOpen', 'afterConfigure', 'afterRead', 'afterClose']) add(NONCE_B, `exp-${mode}.${step}`, BASE());
  // Receiver run of the observation log brackets the native captures (wallMs T_B+10 … T_B+60).
  const stageB: Evidence = { process: { nonce: NONCE_B }, observe: [{ at: T_B + 5, message: 'receiver.start:android.intent.action.BOOT_COMPLETED' }, { at: T_B + 65, message: 'receiver.recover:none' }] };
  return { records, copies, stageA: { process: { nonce: NONCE_A }, observe: [] }, stageB };
}
const run = (s: Scenario) => physical.analyze({ records: s.records, copy: name => s.copies.get(name) ?? null, stageA: s.stageA, stageB: s.stageB });
const find = (s: Scenario, label: string, nonce = NONCE_B) => s.records.find(item => item.label === label && item.nonce === nonce)!;
const nativeStep = (s: Scenario, label: string) => s.records.filter(item => item.label === label)[0]!; // the receiver run comes first
const replaceImage = (s: Scenario, record: Capture, buf: Buffer) => { s.copies.set(record.copy, buf); Object.assign(record, physical.describeBuffer(buf)); };
const firstNative = (a: Analysis) => a.transitions.nativeBeforeJs!.find(item => item.changed);

describe('C3A r9 — formato SQLite: páginas, cabecera y propietarios', () => {
  test('describeBuffer reproduce lo que registra el dispositivo: SHA-256, tamaño de página, cabecera y una huella por página', () => {
    const d = physical.describeBuffer(BASE());
    expect(d.pageSize).toBe(4096);
    expect(d.pages).toHaveLength(BASE().length / 4096);
    expect(d.header.slice(0, 32)).toBe(Buffer.from('SQLite format 3\0').toString('hex'));
  });
  test('cada página alcanzable tiene propietario (árboles B, desbordamiento) y la página 1 es el esquema', () => {
    const state = physical.logicalState(BASE());
    const owners = physical.pageOwners(BASE(), state.master);
    expect(owners.get(1)).toMatchObject({ kind: 'schema' });
    const kinds = new Set([...owners.values()].map(owner => owner.kind));
    expect(kinds).toEqual(new Set(['schema', 'table', 'index', 'overflow']));
    expect(owners.size).toBe(BASE().length / 4096);
    expect([...owners.values()].some(owner => owner.name === 'android_metadata')).toBe(true);
    expect(state.appTableCount).toBe(2);
  });
  test('diffBuffers da páginas, número de bytes, rangos de offsets y campos de cabecera', () => {
    const after = Buffer.from(BASE());
    after.writeUInt32BE(after.readUInt32BE(24) + 1, 24);
    const diff = physical.diffBuffers(BASE(), after);
    expect(diff.changedPages).toEqual([{ page: 1, bytes: 1, ranges: [[27, 28]], headerOnly: true }]);
    expect(diff.headerChanges.map(change => change.field)).toEqual(['fileChangeCounter']);
  });
});

describe('C3A r9 — análisis de una evidencia completa', () => {
  test('sin ningún cambio: veredicto completo, ninguna transición cambia y la hipótesis no aplica', () => {
    const result = run(scenario());
    expect(result.errors).toEqual([]);
    expect(result.conclusion).toMatchObject({ verdict: 'complete', firstNativeChange: null, financialChange: false, androidMetadataHypothesis: { status: 'not-applicable' } });
    expect(result.nativeRuns.map(item => item.phase)).toEqual(['before-js', 'direct']);
    expect(result.nativeRuns[0]!.trace).toMatchObject({ component: 'receiver', detail: 'android.intent.action.BOOT_COMPLETED' });
  });
  test('1-2. diferencia física con contenido lógico idéntico, solo en la cabecera: header-only con el campo exacto', () => {
    const after = Buffer.from(BASE());
    after.writeUInt32BE(after.readUInt32BE(24) + 1, 24);
    const result = run(scenario(after));
    expect(result.errors).toEqual([]);
    const change = firstNative(result)!;
    expect(change).toMatchObject({ to: 'withDatabase.afterOpen', classification: 'header-only' });
    expect(change.diff!.headerChanges.map(item => item.field)).toEqual(['fileChangeCounter']);
    expect(change.logical!.differentTables).toEqual([]);
    expect(result.conclusion.androidMetadataHypothesis).toMatchObject({ status: 'refuted' });
  });
  test('3. cambio de android_metadata al abrir: internal-only y la hipótesis se confirma por correspondencia de páginas', () => {
    const result = run(scenario(withLocale('en_US')));
    expect(result.errors).toEqual([]);
    expect(result.conclusion).toMatchObject({ verdict: 'complete', firstNativeChange: { to: 'withDatabase.afterOpen', classification: 'internal-only' },
      androidMetadataHypothesis: { status: 'confirmed' }, financialChange: false });
  });
  test('4. cambios solo en páginas internas (esquema y lista libre): internal-only; android_metadata no cambia ⇒ hipótesis refutada', () => {
    const after = image(db => db.exec("CREATE TABLE scratch (x); INSERT INTO scratch VALUES (zeroblob(20000)); DROP TABLE scratch;"), BASE());
    const result = run(scenario(after));
    expect(result.errors).toEqual([]);
    const change = firstNative(result)!;
    expect(change.classification).toBe('internal-only');
    expect(change.logical!.internalChanges.pragmas.map(item => item.name)).toEqual(expect.arrayContaining(['freelist_count']));
    expect(result.conclusion.androidMetadataHypothesis).toMatchObject({ status: 'refuted' });
  });
  test('5. modificación real de una tabla financiera: financial-change y veredicto bloqueante', () => {
    const result = run(scenario(image(db => db.exec("UPDATE accounts SET balance_amount = balance_amount + 1 WHERE id = 'a3'"), BASE())));
    expect(result.errors).toEqual([]);
    expect(firstNative(result)).toMatchObject({ classification: 'financial-change', logical: { differentTables: ['accounts'] } });
    expect(result.conclusion).toMatchObject({ verdict: 'blocking', financialChange: true });
  });
  test('8. cambio de tamaño: se informa y no se aprueba como cambio de cabecera', () => {
    const after = image(db => { const add = db.prepare('INSERT INTO android_metadata VALUES (?)'); for (let i = 0; i < 300; i++) add.run('x'.repeat(100)); }, BASE());
    const result = run(scenario(after));
    const change = firstNative(result)!;
    expect(change.diff!.sizeChanged).toBe(true);
    expect(change.classification).not.toBe('header-only');
  });
  test('9. cambio solo en el journal (mismos bytes del archivo): sidecar-only', () => {
    const s = scenario();
    nativeStep(s, 'withDatabase.afterOpen').sidecars = { journal: 512, wal: null, shm: null };
    const result = run(s);
    expect(result.transitions.nativeBeforeJs!.map(item => item.classification)).toContain('sidecar-only');
  });
  test('15. página de una tabla de la aplicación reescrita sin cambio lógico: inconcluso, nunca aprobado', () => {
    const after = Buffer.from(BASE());
    const state = physical.logicalState(BASE());
    const owners = physical.pageOwners(BASE(), state.master);
    const page = [...owners.entries()].find(([number, owner]) => owner.name === 'accounts' && after[(number - 1) * 4096] === 13)![0];
    const base = (page - 1) * 4096, cells = after.readUInt16BE(base + 3), contentStart = after.readUInt16BE(base + 5);
    const free = base + 8 + 2 * cells + 1;
    expect(free).toBeLessThan(base + contentStart); // byte en el espacio libre de la página
    after[free] = 0xff - (after[free] ?? 0);
    const result = run(scenario(after));
    expect(result.errors).toEqual([]);
    expect(firstNative(result)).toMatchObject({ classification: 'inconclusive' });
    expect(result.conclusion.verdict).toBe('inconclusive');
    expect(result.conclusion.androidMetadataHypothesis!.status).toBe('refuted');
  });
});

describe('C3A r9 — variantes incorrectas de la evidencia', () => {
  const errors = (mutate: (s: Scenario) => void, native?: Buffer) => { const s = scenario(native); mutate(s); return run(s); };
  test('6. datos de páginas incompletos o copia alterada', () => {
    let result = errors(s => { find(s, 'stageB.beforeJsCheck').pages.pop(); });
    expect(result.errors).toEqual(['copy does not match its capture (incomplete or altered page data): stageB.beforeJsCheck']);
    expect(result.conclusion.verdict).toBe('incomplete');
    result = errors(s => { s.copies.set(find(s, 'stageA.closed', NONCE_A).copy, BASE().subarray(0, 8192)); });
    expect(result.errors).toContain('copy does not match its capture (incomplete or altered page data): stageA.closed');
    result = errors(s => { s.copies.delete(find(s, 'exp-b.afterOpen').copy); });
    expect(result.errors).toEqual(expect.arrayContaining(['copy missing: exp-b.afterOpen', 'experiment incomplete: b']));
  });
  test('7 y 10. archivo sustituido con el mismo nombre o identidad física distinta: replaced y bloqueante', () => {
    const s = scenario();
    const open = nativeStep(s, 'withDatabase.afterOpen');
    open.statBefore = { ...open.statBefore, identity: '65050:999' }; open.statAfter = { ...open.statBefore };
    for (const later of s.records.filter(item => item.elapsedRealtimeNanos > open.elapsedRealtimeNanos)) { later.statBefore = { ...open.statBefore }; later.statAfter = { ...open.statBefore }; }
    const result = run(s);
    expect(firstNative(result)).toMatchObject({ classification: 'replaced', to: 'withDatabase.afterOpen' });
    expect(result.conclusion.verdict).toBe('blocking');
    const between = scenario();
    for (const item of between.records.filter(record => record.nonce === NONCE_B)) { item.statBefore = { ...item.statBefore, identity: '1:1' }; item.statAfter = { ...item.statBefore }; }
    expect(firstNative(run(between))).toMatchObject({ classification: 'replaced', from: 'stageA.afterCopies', to: 'withDatabase.beforeResolve' });
  });
  test('11. evidencias fuera de orden', () => {
    const result = errors(s => { const x = find(s, 'stageB.afterDirect'), y = find(s, 'stageB.afterJsVerify'); [x.elapsedRealtimeNanos, y.elapsedRealtimeNanos] = [y.elapsedRealtimeNanos, x.elapsedRealtimeNanos]; });
    expect(result.errors).toEqual(expect.arrayContaining(['captures out of order: stageB.afterJsVerify']));
    const early = errors(s => { find(s, 'stageB.beforeJsCheck').elapsedRealtimeNanos = 1; });
    expect(early.errors.join(' | ')).toContain('captures out of order');
  });
  test('12. falta una captura obligatoria (JS, apertura directa, paso nativo o experimento)', () => {
    const drop = (label: string, nonce = NONCE_B) => errors(s => { s.records.splice(s.records.indexOf(find(s, label, nonce)), 1); });
    expect(drop('stageB.afterJsVerify').errors).toEqual(['mandatory capture missing: stageB.afterJsVerify']);
    expect(drop('stageA.selfcheck', NONCE_A).errors).toEqual(['mandatory capture missing: stageA.selfcheck']);
    expect(drop('exp-c.afterRead').errors).toEqual(['mandatory capture missing: exp-c.afterRead', 'experiment incomplete: c']);
    const noBlock = errors(s => { s.records.splice(s.records.indexOf(nativeStep(s, 'withDatabase.afterBlock')), 1); });
    expect(noBlock.errors[0]).toMatch(/^incomplete native opener sequence: /);
    const noDirect = errors(s => { s.records = s.records.filter(item => !(item.label.startsWith('withDatabase.') && item.stack === DIRECT)); });
    expect(noDirect.errors).toEqual(['mandatory capture missing: the direct production opener run']);
  });
  test('13. una captura que modifica la base (par de autocomprobación distinto o archivo cambiando mientras se lee)', () => {
    const touched = errors(s => { const self = find(s, 'stageA.selfcheck', NONCE_A); self.statAfter = { ...self.statAfter, mtimeMs: 100_001 }; self.statBefore = { ...self.statAfter }; });
    expect(touched.errors).toEqual(['capture-not-inert: the self-check pair differs']);
    const unstable = errors(s => { const item = find(s, 'stageB.afterJsClose'); item.stable = false; });
    expect(unstable.errors).toEqual(['file changed while it was captured: stageB.afterJsClose']);
    const failed = errors(s => { s.records.push({ ...find(s, 'stageB.afterJsClose'), label: 'withDatabase.afterOpen', captureError: 'IOException' }); });
    expect(failed.errors).toContain('capture failed on the device: withDatabase.afterOpen (IOException)');
  });
  test('14. operación nativa sin trazabilidad (sin ejecución del receptor/Worker o sin llamador autorizado)', () => {
    const noTrace = errors(s => { s.stageB.observe = []; });
    expect(noTrace.errors).toEqual([`untraced native opener before JS (no receiver/Worker run brackets it): ${NATIVE.join(' > ')}`]);
    const proximity = errors(s => { s.stageB.observe = [{ at: T_B + 5, message: 'receiver.start:android.intent.action.BOOT_COMPLETED' }, { at: T_B + 15, message: 'receiver.recover:none' }]; });
    expect(proximity.errors.join(' | ')).toContain('untraced native opener before JS'); // terminó antes que el resto de la secuencia
    const noCaller = errors(s => { for (const item of s.records.filter(record => record.stack === RECEIVER)) item.stack = ['com.smartfin.SmartFinSubscriptionRemindersModule$Companion.withDatabase']; });
    expect(noCaller.errors).toEqual([`untraced native opener (no authorized caller in the stack): ${NATIVE.join(' > ')}`]);
  });
  test('procesos de etapa ausentes o iguales: evidencia incompleta', () => {
    expect(errors(s => { s.stageB.process.nonce = NONCE_A; }).errors).toContain('stage processes missing or identical');
  });
  test('la apertura de solo lectura que cambia el archivo se avisa expresamente', () => {
    const s = scenario();
    replaceImage(s, find(s, 'exp-b.afterOpen'), withLocale('fr_FR'));
    for (const step of ['afterConfigure', 'afterRead', 'afterClose']) replaceImage(s, find(s, 'exp-b.' + step), withLocale('fr_FR'));
    const result = run(s);
    expect(result.warnings).toEqual(['the read-only experiment changed the file']);
    expect(result.conclusion.experiments!.b!.changed).toBe(true);
  });
});
