// Synthetic APK only (com.smartfin.snapshot5b2.tests). C3A resolver campaigns on the real Android driver and the REAL
// production code of C3A (SmartFinDatabaseLocation, databaseLocation.ts, sqliteDatabase.ts, managedSQLite.ts). Native
// arrangements go through PhaseC3AControl, which only touches this synthetic package's own files.
// - phasec3a-native: Kotlin decision table, confirmation, physical identity, concurrency, withDatabase/receiver/Worker.
// - phasec3a-js-fresh: fresh installation through the JS open path (initializing -> active only after verification).
// - phasec3a-js-adopt-stage / -verify (+ -wal-): C3A r4, adoption of a pre-C3A installation in two real processes.
//   C3A r8: stage B accepts the two legitimate orders (phaseC3AAdoptionR8.js): the adoption is triggered by JS, or a
//   production native opener (recovery receiver / Worker -> SmartFinFinancialDeletion.recover -> withDatabase ->
//   resolve(NO_RECOVERY)) adopted first in this same process, traced by the synthetic observation log; in that case JS
//   recognizes the generation and adopts nothing. Financial integrity is compared against the host stage A copy in both.
// - phasec3a-js-adopt-same-process / -restart: the r3 single-process scenario as a negative test, then a real restart.
// - phasec3a-refused-<kind>: every recovery-required state refuses the JS open before the driver; nothing is created.
// - phasec3a-driver-open-existing (C3A r5, D-5): the real driver reports a refused open only as 'Could not open
//   database'; through the REAL JS open path a registered file deleted between resolution and driver open ends in
//   DATABASE_LOST with every layer released, a second attempt is refused without blocking, nothing is created and a
//   valid concurrent connection keeps working. The window is reached by wrapping the driver's openDatabase export in this
//   harness only.
// - phasec3a-driver-open-corrupt (C3A r7, D-5): in its OWN campaign process (the runner force-stops before every launch;
//   the campaign proves no production open, JS binding or native binding exists before it starts), a registered file
//   corrupted between resolution and driver open is DATABASE_INVALID (never DATABASE_LOST). Split from
//   phasec3a-driver-open-existing in r7: a second positive generation in one process is refused by design (same-process).
// - phasec3a-stale: a connection of an invalidated generation can neither read nor write and is never reopened.
// - phasec3a-capture: the local snapshot copies the generation the JS connection described.
// - phasec3a-init-interrupted / phasec3a-init-resume (PreserveData): interrupted initialization resumes the same generation.
// - phasec3a-restart-stage / phasec3a-restart-verify (PreserveData) and phasec3a-reboot-verify (PreserveData, after a
//   manual device reboot): same generation, same physical identity, same financial rows.
import {NativeModules} from 'react-native';
import {createDriverRuntime} from './phaseC3ADriverRuntime';
import {openSmartFinDatabase, closeSmartFinDatabase} from './src/database/sqliteDatabase';
import {borrowSQLiteDatabase, sqliteConnectionState} from './src/database/managedSQLite';
import {withDatabaseMaintenance} from './src/database/databaseCoordination';
import {runSharedSQLiteTransaction} from './src/database/atomicSQLite';
import {currentDatabaseBinding, DatabaseResolutionError, invalidateDatabaseGeneration} from './src/database/databaseLocation';
import {captureLocalDatabaseSnapshot, discardLocalDatabaseSnapshot} from './src/modules/settings/services/localDatabaseSnapshot';
import {buildLegacyInstallation, financialDump as legacyDump, legacySummary, WAL_PENDING_ROWS} from './phaseC3ALegacyR4';
import {classifyAdoption, parseObserveLog, recoveryRuns, verifyAdoption} from './phaseC3AAdoptionR8';

const c3a = NativeModules.PhaseC3AControl;
// C3A r5 (D-5): harness-only interception of the driver's openDatabase export (production imports the same module object
// and reads the property at call time). When armed, the next open WITH smartfinOpenExisting first applies a native
// arrangement (between the JS resolution and the native open), then calls the real driver unchanged.
const sqliteDriver = require('react-native-sqlite-storage');
const race = {armed: null, hits: 0, driverCalled: false, driverErrors: 0};
sqliteDriver.openDatabase = function phaseC3AOpenDatabase(...args) {
  const driverOpen = Object.getPrototypeOf(sqliteDriver).openDatabase;
  const kind = race.armed;
  if (kind && args[0] && args[0].smartfinOpenExisting === true) {
    race.armed = null;
    race.hits += 1;
    // Count the real driver's own error callbacks, so a step can only pass if the driver itself reported the failure.
    const [params, success, error] = args;
    const counted = (...failure) => { race.driverErrors += 1; return error?.(...failure); };
    return c3a.arrange(kind).then(() => { race.driverCalled = true; return driverOpen.call(sqliteDriver, params, success, counted); });
  }
  return driverOpen.apply(sqliteDriver, args);
};
const armRace = kind => { race.armed = kind; race.hits = 0; race.driverCalled = false; race.driverErrors = 0; };
const disarmRace = () => { race.armed = null; };
// C3A r6: the campaign's direct driver opens run in the driver's promise runtime, initialized as production initializes it
// (phaseC3ADriverRuntime.js). Created at module load, before any production open, on the same driver object production
// imports; the interceptor above stays in the path.
const driverRuntime = createDriverRuntime(sqliteDriver);
const SYNTHETIC = 'phase5b2_synthetic.db';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const PHASE_C3A_REFUSALS = {
  journal: 'RESTORE_PENDING', corrupt: 'METADATA_CORRUPT', unsupported: 'METADATA_UNSUPPORTED', incomplete: 'METADATA_INVALID',
  unrecognized: 'GENERATION_UNRECOGNIZED', lost: 'DATABASE_LOST', identity: 'FILE_IDENTITY_MISMATCH', pointer: 'POINTER_LOST',
  // C3A r2 (D-1): content checks before any open for writing.
  'legacy-empty': 'DATABASE_EMPTY', 'legacy-invalid': 'DATABASE_INVALID', 'legacy-foreign': 'SCHEMA_UNRECOGNIZED',
  'registered-empty': 'DATABASE_EMPTY', 'registered-foreign': 'SCHEMA_UNRECOGNIZED',
};
export const PHASE_C3A_CAMPAIGNS = ['phasec3a-native', 'phasec3a-js-fresh', 'phasec3a-js-adopt-stage', 'phasec3a-js-adopt-verify',
  'phasec3a-js-adopt-wal-stage', 'phasec3a-js-adopt-wal-verify', 'phasec3a-js-adopt-same-process', 'phasec3a-js-adopt-same-process-restart',
  ...Object.keys(PHASE_C3A_REFUSALS).map(kind => 'phasec3a-refused-' + kind), 'phasec3a-driver-open-existing', 'phasec3a-driver-open-corrupt', 'phasec3a-stale', 'phasec3a-capture',
  'phasec3a-init-interrupted', 'phasec3a-init-resume', 'phasec3a-restart-stage', 'phasec3a-restart-verify', 'phasec3a-reboot-verify',
  'phasec3a-hotjournal-stage', 'phasec3a-hotjournal-verify'];

const check = (condition, message) => { if (!condition) throw Error(message); };
const state = async () => JSON.parse(await c3a.inspect());
const canonical = value => JSON.stringify(value && typeof value === 'object'
  ? Array.isArray(value) ? value.map(v => JSON.parse(canonical(v)))
    : Object.fromEntries(Object.keys(value).sort().map(k => [k, JSON.parse(canonical(value[k]))])) : value);

/** Every application table, every row in rowid order (financial rows, revision counter, command receipts). */
async function financialDump(db) {
  const [tables] = await db.executeSql("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'android_metadata' ORDER BY name");
  const dump = {};
  for (let i = 0; i < tables.rows.length; i++) {
    const name = tables.rows.item(i).name;
    const [rows] = await db.executeSql(`SELECT * FROM "${name}" ORDER BY rowid`);
    dump[name] = Array.from({length: rows.rows.length}, (_, index) => rows.rows.item(index));
  }
  return dump;
}
async function withOwned(operation) {
  return withDatabaseMaintenance(async permit => operation(borrowSQLiteDatabase(await openSmartFinDatabase(permit), permit), permit));
}
// A connection opened as a fresh installation keeps fileIdentity null (status "create"); an opened one carries device:inode.
async function openBinding() {
  const db = await openSmartFinDatabase();
  const binding = sqliteConnectionState(db)?.binding;
  check(binding && binding.managed === true && binding.fileName === SYNTHETIC && UUID.test(binding.generationId) &&
    UUID.test(binding.installationId) && UUID.test(binding.datasetId) && binding.locationEpoch === 1 &&
    (binding.fileIdentity === null || /^-?\d+:-?\d+$/.test(binding.fileIdentity)), 'Unexpected JS binding: ' + JSON.stringify(binding));
  return {db, binding};
}
async function refusal(operation) {
  try { await operation(); } catch (error) { return error; }
  throw Error('Operation was accepted');
}

async function runFresh(d) {
  await d.record('fresh-installation-through-js', async () => {
    await c3a.arrange('reset');
    check((await state()).files.length === 0, 'Synthetic package not clean');
    const {binding} = await openBinding();
    const opened = await state();
    const active = opened.metadata.activeGeneration;
    check(active.status === 'active' && active.origin === 'freshInstall' && active.generationId === binding.generationId &&
      active.fileIdentity === opened.identity && binding.fileIdentity === null, 'Fresh generation not confirmed after verification');
    check(opened.jsBinding === binding.generationId, 'Native side does not record the JS connection');
    check(opened.files.includes(SYNTHETIC) && !opened.files.includes('smartfin.db'), 'Unexpected database files: ' + opened.files);
    await closeSmartFinDatabase();
    const closed = await state();
    check(closed.jsBinding === null, 'Native JS binding not released after close');
    const again = await openBinding();
    const reopened = await state();
    check(again.binding.generationId === binding.generationId && canonical(reopened.metadata) === canonical(opened.metadata) &&
      again.binding.fileIdentity === opened.identity, 'Second start changed the generation, its identity or rewrote the metadata');
    await closeSmartFinDatabase();
    return {binding, metadata: opened.metadata, files: opened.files, reopened: again.binding};
  });
}

// ─── C3A r4: adoption of a pre-C3A installation in TWO real Android processes ────────────────────────────
// Stage A (fresh synthetic package) builds the legacy file WITHOUT the resolver and reports its evidence. The runner pulls
// that evidence, hashes it, force-stops the process (verified with pidof), pushes the host copy back to the app's external
// files dir and relaunches. Stage B (new process: new Application.onCreate nonce, no pm clear) adopts and compares against
// the HOST copy, never against files it could modify. The joint verdict is computed on the host (verify-twostage-r4.cjs).
const ADOPT_STAGES = {
  'phasec3a-js-adopt-stage': {wal: false, verify: 'phasec3a-js-adopt-verify'},
  'phasec3a-js-adopt-wal-stage': {wal: true, verify: 'phasec3a-js-adopt-wal-verify'},
};
const processIdentity = async () => JSON.parse(await c3a.processIdentity());
async function hostStageA(expectedCampaign, caseName) {
  const host = JSON.parse(await c3a.readHostEvidence());
  const stageA = JSON.parse(host.text);
  check(stageA.campaign === expectedCampaign && stageA.passed === true, 'Host stage A evidence is not an approved ' + expectedCampaign);
  const item = stageA.cases.find(entry => entry.name === caseName && entry.passed === true);
  check(item && item.evidence, 'Host stage A evidence lacks ' + caseName);
  return {sha256: host.sha256, evidence: item.evidence};
}
function assertNewProcess(current, previous) {
  check(typeof current.nonce === 'string' && typeof previous.nonce === 'string' && current.nonce !== previous.nonce,
    'Same Application.onCreate nonce: not a new process');
  check(current.applicationCreatedAtMs > previous.applicationCreatedAtMs, 'Process not created after stage A');
  check(current.processStartElapsedRealtime !== previous.processStartElapsedRealtime || current.bootCount !== previous.bootCount,
    'Same process start time');
}
// C3A r8: native recovery observed through the synthetic observation log (Phase5E3Observe, read by Phase5B2Control).
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Waits (bounded, 5 s) until every native recovery run started in this process has logged its completion. */
async function settleNativeRecovery(d, proc) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const entries = parseObserveLog(await d.control.observeLog());
    const pending = recoveryRuns(entries).filter(run => run.startedAt >= proc.applicationCreatedAtMs && run.finishedAt === null).length;
    if (pending === 0 || Date.now() >= deadline) return {entries, pending};
    await sleep(50);
  }
}

async function runAdoptStage(d, campaign) {
  const {wal} = ADOPT_STAGES[campaign];
  await d.record('legacy-installation-stage', async () => {
    const proc = await processIdentity();
    check(typeof proc.nonce === 'string', 'Application.onCreate nonce missing');
    // C3A r8: a native recovery started with this process (receiver, Worker) finishes before the legacy file exists, so it
    // cannot adopt it during stage A; if one does adopt later, the metadata assertion below fails the stage.
    const settledAtStart = await settleNativeRecovery(d, proc);
    check(settledAtStart.pending === 0, 'A native recovery is still running at the start of the legacy stage');
    await c3a.arrange('reset');
    const built = await buildLegacyInstallation({name: SYNTHETIC, walPending: wal});
    const native = await state();
    check(native.metadata === null && native.jsBinding === null, 'Resolver metadata or JS binding exists after the legacy stage');
    check(native.files.includes(SYNTHETIC) && !native.files.includes('smartfin.db'), 'Unexpected database files: ' + native.files);
    check(built.summary.transactions > 0 && built.summary.allocations > 0 && built.summary.revisions > 0 &&
      built.summary.schemaMigrations.length > 0 && built.summary.financialDataRevision.length === 1 &&
      built.summary.commandIds.some(id => typeof id === 'string'), 'Legacy history incomplete');
    if (wal) {
      check(String(built.journalMode).toLowerCase() === 'wal', 'WAL not enabled: ' + built.journalMode);
      check((native.fileSizes[SYNTHETIC + '-wal'] || 0) > 0, 'No pending WAL frames');
      for (const id of WAL_PENDING_ROWS) check(built.dump.accounts.some(row => row.id === id), 'WAL row not visible: ' + id);
    }
    await c3a.stageMarker(true);
    // With WAL pending the connection stays open on purpose: the runner force-stops this process.
    const settledAtEnd = await settleNativeRecovery(d, proc);
    check(settledAtEnd.pending === 0, 'A native recovery is still running at the end of the legacy stage');
    const final = await state();
    check(final.metadata === null && final.jsBinding === null && final.journal === false, 'Resolver metadata, JS binding or restore journal exists when the legacy stage ends');
    return {process: proc, native, walPending: wal, closed: built.closed, journalMode: built.journalMode,
      summary: built.summary, dump: built.dump, history: built.history && built.history.steps,
      observe: settledAtEnd.entries, nativeEvents: JSON.parse(await d.control.events())};
  });
}

/** C3A r8: read-only diagnosis attached to a REFUSED stage B (the record still fails). Never changes the verdict. */
async function adoptionDiagnostic(a, before, observe, nativeEvents) {
  const diagnostic = {metadata: before.metadata, journal: before.journal, identity: before.identity, stageAIdentity: a.native.identity,
    databaseSha256: before.databaseSha256, stageADatabaseSha256: a.native.databaseSha256, fileSizes: before.fileSizes,
    stageAFileSizes: a.native.fileSizes, observe, nativeEvents};
  if (before.metadata === null || before.journal !== false) return diagnostic;
  try {
    // Only when a generation is already registered: is the logical content still the one of stage A?
    await openBinding();
    const dump = await withOwned(db => legacyDump(db));
    await closeSmartFinDatabase();
    const tables = [...new Set([...Object.keys(a.dump), ...Object.keys(dump)])].filter(name => canonical(a.dump[name]) !== canonical(dump[name]));
    return {...diagnostic, logicalDumpEqualsStageA: tables.length === 0, differentTables: tables};
  } catch (error) { return {...diagnostic, logicalDumpError: String(error)}; }
}

async function runAdoptVerify(d, campaign) {
  const stage = Object.keys(ADOPT_STAGES).find(name => ADOPT_STAGES[name].verify === campaign);
  const {wal} = ADOPT_STAGES[stage];
  await d.record('legacy-installation-adopted-in-new-process', async () => {
    const proc = await processIdentity();
    const host = await hostStageA(stage, 'legacy-installation-stage');
    const a = host.evidence;
    const marker = JSON.parse(await c3a.stageMarker(false));
    assertNewProcess(proc, a.process);
    check(marker.nonce === a.process.nonce, 'App data cleared or replaced between stages');
    // r8: let a native recovery that started with this process finish, then read the state ONCE, before JS resolves
    // anything. classifyAdoption replaces the r7 assertion "before.metadata === null" by the two accepted scenarios and
    // keeps every r7 check of the 'js' scenario (new process, marker, no JS binding, same identity, same bytes / WAL).
    const settled = await settleNativeRecovery(d, proc);
    const window = {startedAt: Date.now(), adoptedAt: null};
    const before = await state();
    const nativeEvents = JSON.parse(await d.control.events());
    let decision;
    try {
      decision = classifyAdoption({wal, fileName: SYNTHETIC, stageA: a, process: proc, markerNonce: marker.nonce,
        before, observe: settled.entries, nativeEvents});
    } catch (error) {
      // A refused state keeps failing the record; the message carries what is needed to classify it without a rerun.
      throw Error(error.message + ' | diagnostic ' + JSON.stringify(await adoptionDiagnostic(a, before, settled.entries, nativeEvents)));
    }
    let adoption = null, filesAfterAdoption = null, jsAdoptionCalls = 0;
    if (decision.scenario === 'js') {
      // Scenario A: JS triggers the adoption (no JS open yet): it must not change one byte of the database file.
      adoption = JSON.parse(await c3a.adoptOnly());
      check(adoption.before === before.databaseSha256 && adoption.after === before.databaseSha256, 'Adoption modified the database bytes');
      jsAdoptionCalls += 1;
      window.adoptedAt = Date.now();
      filesAfterAdoption = (await state()).files;
    }
    // Scenario B ('native-early'): the generation already exists; JS adopts nothing and must recognize it below.
    const observeAfter = parseObserveLog(await d.control.observeLog());
    const {binding} = await openBinding();
    const metadataAfterJsOpen = (await state()).metadata;
    const dump = await withOwned(db => legacyDump(db));
    await closeSmartFinDatabase();
    const closed = await state();
    const evidence = {process: proc, hostStageASha256: host.sha256, stageANonce: marker.nonce, walPending: wal,
      scenario: decision.scenario, trace: decision.trace, pendingRecoveryAtCheck: settled.pending, window,
      before: {metadata: before.metadata, journal: before.journal, jsBinding: before.jsBinding, identity: before.identity,
        databaseSha256: before.databaseSha256, files: before.files, fileSizes: before.fileSizes},
      observe: settled.entries, observeAfter, nativeEvents, adoption, jsAdoptionCalls, filesAfterAdoption, metadataAfterJsOpen,
      binding, dump, summary: legacySummary(dump),
      closedAfterJs: {databaseSha256: closed.databaseSha256, identity: closed.identity, jsBinding: closed.jsBinding}};
    // Single verdict (also recomputed on the host): generation, metadata, no second adoption, 43-table dump, schema
    // migrations, revision counter, command ids, row counts and WAL rows against the HOST copy of stage A.
    verifyAdoption(a, evidence, {fileName: SYNTHETIC, walRows: WAL_PENDING_ROWS});
    return evidence;
  });
}

// ─── C3A r4: the r3 scenario, kept as a NEGATIVE test (same process), then observed after a real process restart ──
async function runAdoptSameProcess(d) {
  await d.record('same-process-generation-change-refused', async () => {
    const proc = await processIdentity();
    await c3a.arrange('reset');
    await d.seed();
    const dump = await withOwned(db => legacyDump(db));
    const generationA = (await state()).metadata.activeGeneration.generationId;
    await closeSmartFinDatabase();
    const closed = await state();
    await c3a.arrange('forget-metadata');
    const adoption = JSON.parse(await c3a.adoptOnly()); // generation B persisted by the resolver (outside SQLite)
    const beforeOpen = await state();
    const error = await refusal(() => openSmartFinDatabase());
    check(String(error).includes('obsolete database generation'), 'Expected the obsolete-generation refusal, got ' + String(error));
    const afterRefusal = await state();
    check(afterRefusal.databaseSha256 === closed.databaseSha256, 'The refusal wrote to the database');
    check(canonical(afterRefusal.files) === canonical(closed.files), 'The refusal created or removed files');
    check(canonical(afterRefusal.metadata) === canonical(beforeOpen.metadata), 'The refusal changed the resolver metadata');
    const second = await refusal(() => openSmartFinDatabase());
    await c3a.stageMarker(true);
    return {process: proc, generationA, generationB: adoption.generationId, dump, closed: {databaseSha256: closed.databaseSha256,
      identity: closed.identity, files: closed.files}, metadataBeforeOpen: beforeOpen.metadata, metadataAfterRefusal: afterRefusal.metadata,
      jsBindingAfterRefusal: afterRefusal.jsBinding, error: String(error), errorName: error && error.name, errorCode: error && error.code,
      secondAttempt: String(second)};
  });
}
async function runAdoptSameProcessRestart(d) {
  await d.record('same-process-refusal-after-real-restart', async () => {
    const proc = await processIdentity();
    const host = await hostStageA('phasec3a-js-adopt-same-process', 'same-process-generation-change-refused');
    const a = host.evidence;
    assertNewProcess(proc, a.process);
    check(JSON.parse(await c3a.stageMarker(false)).nonce === a.process.nonce, 'App data cleared between stages');
    const before = await state();
    check(canonical(before.metadata) === canonical(a.metadataAfterRefusal), 'Resolver metadata changed across the restart');
    check(before.databaseSha256 === a.closed.databaseSha256, 'Database bytes changed across the restart');
    let outcome;
    try {
      const {binding} = await openBinding();
      const dump = await withOwned(db => legacyDump(db));
      check(binding.generationId === a.generationB, 'A generation other than the persisted B was opened');
      check(canonical(dump) === canonical(a.dump), 'Financial rows changed after the restart');
      await closeSmartFinDatabase();
      outcome = {result: 'accepted', generationId: binding.generationId};
    } catch (error) {
      if (!(error instanceof DatabaseResolutionError)) throw error;
      const after = await state();
      check(after.databaseSha256 === before.databaseSha256 && canonical(after.files) === canonical(before.files), 'Refusal changed files');
      outcome = {result: 'refused', code: error.code, recoveryRequired: error.recoveryRequired};
    }
    return {process: proc, hostStageASha256: host.sha256, stageANonce: a.process.nonce, generationB: a.generationB, outcome};
  });
}

async function runRefused(d, kind) {
  const code = PHASE_C3A_REFUSALS[kind];
  await d.record('refused-' + kind, async () => {
    const before = JSON.parse(await c3a.arrange(kind));
    const error = await refusal(() => openSmartFinDatabase());
    check(error instanceof DatabaseResolutionError && error.code === code && error.recoveryRequired === true,
      `Expected ${code}, got ${String(error)} (${error?.code})`);
    const after = await state();
    check(canonical(after.files) === canonical(before.files) && canonical(after.metadata) === canonical(before.metadata) &&
      after.databaseSha256 === before.databaseSha256 && after.jsBinding === null, 'Refusal changed files, metadata or binding');
    check(!after.files.includes('smartfin.db'), 'A production-named file appeared');
    return {code, retryable: error.retryable, files: after.files};
  });
}

/** Patched driver on the device: existing file opens without CREATE; a missing one is refused and never created. */
async function runDriverOpenExisting(d) {
  await d.record('driver-reports-only-generic-open-failure', async () => {
    await c3a.arrange('reset');
    // C3A r6: this record runs before any production open in the campaign process; its direct opens run in the driver's
    // promise runtime (enablePromise(true) first, as production does), never in the callback runtime of r5.
    const result = await driverRuntime.withPromiseRuntime(async open => {
      const missing = await refusal(() => open('c3a-missing.db', {smartfinOpenExisting: true}));
      // Route O3 of driverFidelity.json: lib/sqlite.core.js drops the native message (it only reaches logcat).
      check(missing instanceof Error && missing.message === 'Could not open database' && missing.code === 0,
        'Unexpected driver refusal: ' + String(missing) + ' code=' + missing?.code);
      const afterMissing = await state();
      check(!afterMissing.files.some(name => name.startsWith('c3a-missing.db')), 'The driver created the missing file');
      const created = await open('c3a-existing.db');
      await created.executeSql('CREATE TABLE IF NOT EXISTS t(id INTEGER)');
      await created.close();
      const existing = await open('c3a-existing.db', {smartfinOpenExisting: true});
      const [rows] = await existing.executeSql("SELECT count(*) AS n FROM sqlite_master WHERE name='t'");
      check(rows.rows.item(0).n === 1, 'Existing file not opened');
      await existing.close();
      return {missing: missing.message, code: missing.code, files: afterMissing.files};
    });
    // C3A r6: runtime initialized before the first open, every connection of the probe closed, callback runtime handed back
    // when this record installed the promise runtime (so production's own enablePromise(true) wraps the driver once).
    const events = driverRuntime.events.slice();
    const owned = events[0] === 'enablePromise(true)';
    check(owned || events[0] === 'promise-runtime-present', 'Driver runtime not initialized before the first open: ' + events);
    check(events.indexOf('open:c3a-missing.db') === 1, 'Unexpected driver call order: ' + events);
    check(events[events.length - 1] === (owned ? 'enablePromise(false)' : 'open:c3a-existing.db'), 'Driver runtime not handed back: ' + events);
    check(!driverRuntime.openConnections().some(name => name.startsWith('c3a-')), 'The probe left driver connections open: ' + driverRuntime.openConnections());
    await c3a.arrange('reset');
    return {...result, driverRuntime: events, runtimeAfter: driverRuntime.mode()};
  });
  await d.record('registered-database-lost-between-resolution-and-open', async () => {
    await c3a.arrange('reset');
    await d.seed();
    await closeSmartFinDatabase();
    const adopted = await state();
    check(adopted.metadata?.activeGeneration?.status === 'active' && adopted.jsBinding === null, 'Seeded generation not ready');
    // A valid concurrent connection (synthetic file, same driver) that must keep working.
    // C3A r6: production already switched the driver to its promise runtime (d.seed); open() refuses any other runtime.
    const other = await driverRuntime.open('c3a-other.db');
    await other.executeSql('CREATE TABLE IF NOT EXISTS t(id INTEGER)');
    await other.executeSql('INSERT INTO t VALUES (1)');
    armRace('race-delete');
    const started = Date.now();
    const lost = await refusal(() => openSmartFinDatabase()).finally(disarmRace);
    const elapsedMs = Date.now() - started;
    check(race.hits === 1 && race.driverCalled && race.driverErrors === 1, 'Race interceptor or driver report missing: ' + JSON.stringify(race));
    check(lost instanceof DatabaseResolutionError && lost.code === 'DATABASE_LOST' && lost.recoveryRequired === true,
      'Expected typed DATABASE_LOST: ' + String(lost) + ' code=' + lost?.code);
    const afterLost = await state();
    check(!afterLost.files.includes(SYNTHETIC) && !afterLost.files.some(name => name.startsWith(SYNTHETIC + '-')),
      'A database file exists after the refusal: ' + afterLost.files);
    check(afterLost.jsBinding === null && afterLost.pendingOpenAttempts === 0, 'Native open state not released: ' + JSON.stringify(afterLost));
    check(canonical(afterLost.metadata) === canonical(adopted.metadata), 'Metadata changed');
    // Second attempt with the file still absent: a new explicit resolution, refused in Kotlin; the driver is not reached.
    const secondStarted = Date.now();
    const second = await refusal(() => openSmartFinDatabase());
    const secondMs = Date.now() - secondStarted;
    check(second instanceof DatabaseResolutionError && second.code === 'DATABASE_LOST', 'Second attempt: ' + String(second));
    check(secondMs < 5000, 'Second attempt blocked for ' + secondMs + ' ms');
    check(race.hits === 1, 'The driver was reached again');
    const afterSecond = await state();
    check(canonical(afterSecond.files) === canonical(afterLost.files) && afterSecond.jsBinding === null && afterSecond.pendingOpenAttempts === 0,
      'Second attempt changed files or native state');
    const [rows] = await other.executeSql('SELECT count(*) AS n FROM t');
    check(rows.rows.item(0).n === 1, 'The concurrent connection was affected');
    await other.close();
    await c3a.arrange('reset');
    return {code: lost.code, elapsedMs, second: second.code, secondMs, files: afterLost.files, metadata: afterLost.metadata};
  });
}

/** C3A r7: the corrupted-file case of D-5 in its own campaign process (one positive generation per process). */
async function runDriverOpenCorrupt(d) {
  await d.record('registered-database-corrupted-between-resolution-and-open-is-not-lost', async () => {
    // C3A r7: fresh campaign process. Production switches the driver to its promise runtime on its first open, so a callback
    // runtime proves no production open happened in this JS runtime; no generation is current in JS nor bound in Kotlin.
    const proc = await processIdentity();
    check(driverRuntime.mode() === 'callback' && currentDatabaseBinding() === undefined,
      'Campaign process is not fresh: runtime=' + driverRuntime.mode() + ' current=' + JSON.stringify(currentDatabaseBinding()));
    const inherited = await state();
    check(inherited.jsBinding === null && inherited.pendingOpenAttempts === 0, 'Native open state inherited: ' + JSON.stringify(inherited));
    await c3a.arrange('reset');
    const clean = await state();
    check(clean.files.length === 0 && clean.metadata === null, 'Synthetic package not clean: ' + JSON.stringify(clean));
    await d.seed();
    await closeSmartFinDatabase();
    const adopted = await state();
    armRace('race-corrupt');
    const invalid = await refusal(() => openSmartFinDatabase()).finally(disarmRace);
    check(race.hits === 1 && race.driverCalled && race.driverErrors === 1, 'Race interceptor or driver report missing: ' + JSON.stringify(race));
    check(invalid instanceof DatabaseResolutionError && invalid.code === 'DATABASE_INVALID' && invalid.code !== 'DATABASE_LOST',
      'Expected DATABASE_INVALID: ' + String(invalid) + ' code=' + invalid?.code);
    const after = await state();
    // The corrupted bytes are kept (never deleted or rebuilt), same physical file, native state released.
    check(after.files.includes(SYNTHETIC) && after.identity === adopted.identity, 'The registered file was replaced or removed');
    check(after.databaseSha256 !== adopted.databaseSha256, 'Corruption was not injected');
    check(after.fileSizes[SYNTHETIC] === 'synthetic C3A r5: not a SQLite database'.length, 'The corrupted file was rewritten');
    check(after.jsBinding === null && after.pendingOpenAttempts === 0, 'Native open state not released');
    check(canonical(after.metadata) === canonical(adopted.metadata), 'Metadata changed');
    await c3a.arrange('reset');
    return {code: invalid.code, identity: after.identity, databaseSha256: after.databaseSha256,
      process: proc, seededGeneration: adopted.metadata.activeGeneration.generationId, seededIdentity: adopted.identity,
      seededDatabaseSha256: adopted.databaseSha256, corruptedSize: after.fileSizes[SYNTHETIC]};
  });
}

async function runStale(d) {
  await d.record('obsolete-generation-cannot-read-write-or-reopen', async () => {
    await c3a.arrange('reset');
    await d.seed();
    const {db, binding} = await openBinding();
    const before = await state();
    invalidateDatabaseGeneration(binding.generationId);
    const read = await refusal(async () => db.executeSql('SELECT count(*) AS n FROM accounts'));
    check(String(read).includes('obsolete database generation'), 'Read was not refused: ' + String(read));
    const write = await refusal(async () => {
      const result = await runSharedSQLiteTransaction(db, scope => scope.executeSql("UPDATE accounts SET balance_amount=1 WHERE id='bank'"));
      if (result?.status !== 'confirmed') throw Error('Not confirmed: ' + result?.status);
    });
    const reopen = await refusal(() => openSmartFinDatabase());
    check(reopen instanceof DatabaseResolutionError && reopen.code === 'GENERATION_INVALIDATED', 'Reopen not refused: ' + String(reopen));
    const after = await state();
    check(canonical(after.files) === canonical(before.files), 'Files changed');
    // Precondition of a future activation (C3B): no JS connection of the invalidated generation remains registered.
    check(after.jsBinding === null, 'Native still records the invalidated generation as bound: ' + after.jsBinding);
    return {binding, read: String(read), write: String(write), reopen: reopen.code, jsBindingAfter: after.jsBinding};
  });
}

async function runCapture(d) {
  await d.record('capture-copies-described-generation', async () => {
    await c3a.arrange('reset');
    await d.seed();
    const {binding} = await openBinding();
    const value = await captureLocalDatabaseSnapshot();
    check(value?.snapshot?.id, 'No snapshot');
    await discardLocalDatabaseSnapshot(value.snapshot.id);
    const after = await state();
    check(after.metadata.activeGeneration.generationId === binding.generationId, 'Generation changed');
    await closeSmartFinDatabase();
    return {binding, snapshot: value.snapshot.revision};
  });
}

async function runInitInterrupted(d) {
  await d.record('initialization-interrupted', async () => {
    await c3a.arrange('reset');
    global.__deletionFault = {write: 1, count: 0, phase: 'before'};
    const error = await refusal(() => openSmartFinDatabase());
    const reached = global.__deletionFault.count >= 1;
    global.__deletionFault = undefined;
    check(reached, 'Injected initialization fault was not reached: ' + String(error));
    const after = await state();
    check(after.metadata?.activeGeneration?.status === 'initializing' && after.jsBinding === null, 'Interrupted initialization not pending');
    await c3a.saveRestart(JSON.stringify({generationId: after.metadata.activeGeneration.generationId, files: after.files}));
    return {error: String(error), metadata: after.metadata, files: after.files};
  });
}
async function runInitResume(d) {
  await d.record('initialization-resumes-same-generation', async () => {
    const saved = JSON.parse(await c3a.readRestart());
    const pending = await state();
    check(pending.metadata.activeGeneration.status === 'initializing' && pending.metadata.activeGeneration.generationId === saved.generationId,
      'Pending generation lost across restart');
    const {binding} = await openBinding();
    const after = await state();
    check(binding.generationId === saved.generationId && after.metadata.activeGeneration.status === 'active' &&
      after.files.filter(name => name.endsWith('.db')).length === 1, 'Resume duplicated or replaced the generation');
    await closeSmartFinDatabase();
    return {binding, files: after.files};
  });
}

async function runRestartStage(d) {
  await d.record('restart-stage', async () => {
    await c3a.arrange('reset');
    await d.seed();
    const {binding} = await openBinding();
    const dump = await withOwned(db => financialDump(db));
    await closeSmartFinDatabase();
    const native = await state();
    await c3a.saveRestart(JSON.stringify({binding, dump, metadata: native.metadata, identity: native.identity}));
    return {binding, identity: native.identity};
  });
}
async function runRestartVerify(d, label) {
  await d.record(label, async () => {
    const saved = JSON.parse(await c3a.readRestart());
    const before = await state();
    check(canonical(before.metadata) === canonical(saved.metadata), 'Metadata changed across restart');
    const identityPreserved = before.identity === saved.identity;
    const {binding} = await openBinding();
    check(binding.generationId === saved.binding.generationId, 'Generation changed across restart');
    const dump = await withOwned(db => financialDump(db));
    check(canonical(dump) === canonical(saved.dump), 'Financial rows changed across restart');
    await closeSmartFinDatabase();
    // A different identity would already have refused the open (FILE_IDENTITY_MISMATCH); recorded explicitly.
    check(identityPreserved, 'Physical identity changed: ' + saved.identity + ' -> ' + before.identity);
    return {binding, identity: before.identity};
  });
}

// C3A r11: a hot rollback journal left by a REAL process kill (runner force-stop between the two campaigns, -PreserveData).
async function runHotJournalStage(d) {
  await d.record('hot-journal-stage', async () => {
    await c3a.arrange('reset');
    await d.seed();
    const {binding} = await openBinding();
    const dump = await withOwned(db => financialDump(db));
    await closeSmartFinDatabase();
    const native = await state();
    const held = JSON.parse(await c3a.hotJournalStage());
    check(held.journalMagic === true && held.journalBytes > 0 && held.rollbackMode === true &&
      held.databaseSha256AfterSpill !== held.committedSha256, 'No real hot journal before the kill: ' + JSON.stringify(held));
    await c3a.saveRestart(JSON.stringify({binding, dump, metadata: native.metadata, identity: native.identity, files: native.files,
      committedSha256: held.committedSha256, held, process: await processIdentity()}));
    return {binding, identity: native.identity, held};
  });
}
async function runHotJournalVerify(d) {
  const saved = JSON.parse(await c3a.readRestart());
  await d.record('hot-journal-real-after-kill', async () => {
    const evidence = JSON.parse(await c3a.hotJournalEvidence(saved.committedSha256));
    check(evidence.journalExists && evidence.journalMagic && evidence.rollbackMode && evidence.differsFromCommitted,
      'No hot journal after the kill: ' + JSON.stringify(evidence));
    const process = await processIdentity();
    check(process.nonce !== saved.process.nonce && process.pid !== saved.held.pid, 'Not a new process: ' + JSON.stringify(process));
    const before = await state();
    check(canonical(before.metadata) === canonical(saved.metadata) && before.identity === saved.identity,
      'Metadata or identity changed across the kill');
    return {evidence, process, stagePid: saved.held.pid, journalMode: saved.held.journalMode};
  });
  await d.record('native-openers-refuse-pending-without-writing', async () => {
    const result = JSON.parse(await c3a.hotJournalNativeRefusal());
    for (const key of ['native', 'ownerless', 'receiver'])
      check(result[key].code === 'DATABASE_RECOVERY_PENDING' && result[key].retryable === true && result[key].recoveryRequired === false,
        key + ' did not refuse as pending: ' + JSON.stringify(result[key]));
    check(result.databaseUnchanged && result.journalUnchanged && result.journalStillHot, 'A native refusal touched the files: ' + JSON.stringify(result));
    return result;
  });
  await d.record('owner-recovers-committed-state', async () => {
    const {binding} = await openBinding();
    // r11 attempt 2: the stage opened a FRESH installation, whose JS binding carries fileIdentity null (status "create");
    // Kotlin recorded the physical identity on confirmation (saved.identity). After the kill the same generation is an
    // opened one: every field must be identical and its identity must be exactly the recorded one.
    check(saved.binding.fileIdentity === null || saved.binding.fileIdentity === saved.identity, 'Unexpected stage binding identity');
    const expectedBinding = {...saved.binding, fileIdentity: saved.identity};
    check(canonical(binding) === canonical(expectedBinding), 'Binding changed: ' + JSON.stringify(binding));
    const dump = await withOwned(db => financialDump(db));
    check(!Object.keys(dump).includes('phasec3a_r11_uncommitted'), 'The uncommitted table survived the recovery');
    check(canonical(dump) === canonical(saved.dump), 'Financial rows differ from the committed state');
    await closeSmartFinDatabase();
    const after = await state();
    check(after.identity === saved.identity && canonical(after.metadata) === canonical(saved.metadata), 'Identity or metadata changed');
    const databases = files => files.filter(name => !/-(journal|wal|shm)$/.test(name));
    check(canonical(databases(after.files)) === canonical(databases(saved.files)), 'Database files changed: ' + JSON.stringify(after.files));
    const evidence = JSON.parse(await c3a.hotJournalEvidence(saved.committedSha256));
    check(!evidence.journalMagic && evidence.rollbackMode, 'Journal still hot or journal mode changed: ' + JSON.stringify(evidence));
    return {binding, tables: Object.keys(dump).length, rows: Object.values(dump).reduce((sum, rows) => sum + rows.length, 0), evidenceAfter: evidence, files: after.files};
  });
}

export async function runPhaseC3A(campaign, d) {
  check(PHASE_C3A_CAMPAIGNS.includes(campaign), 'Unknown C3A campaign');
  check(c3a && typeof c3a.resolverMatrix === 'function', 'PhaseC3AControl missing');
  await d.control.recoveryEnabled(false);
  await d.record('isolation', () => d.control.isolation());
  await d.record('runtime', async () => {
    check(!!global.HermesInternal, 'Hermes release required');
    const lifecycle = NativeModules.SmartFinDatabaseLifecycle;
    for (const method of ['resolveDatabase', 'confirmFreshInstall', 'releaseDatabaseBinding', 'verifyOpenedDatabase', 'classifyOpenFailure'])
      check(typeof lifecycle?.[method] === 'function', 'Native resolver method unavailable from JS: ' + method);
    return {hermes: true, api: d.control.getConstants().api, process: await processIdentity()};
  });
  if (campaign === 'phasec3a-native') {
    for (const matrix of ['resolverMatrix', 'confirmationMatrix', 'verifyOpenedMatrix', 'classificationMatrix', 'identityMatrix', 'concurrencyMatrix', 'nativeOpenersMatrix'])
      await d.record(matrix, async () => {
        // The real Worker / enqueueRecovery paths are only reachable without the 5D test barrier; restored right after.
        if (matrix === 'nativeOpenersMatrix') await d.control.recoveryEnabled(true);
        try {
          const result = JSON.parse(await c3a[matrix]());
          const failed = result.cases.filter(item => !item.passed).map(item => item.name);
          check(result.passed && !failed.length, matrix + ' failed: ' + failed.join(', '));
          return result;
        } finally { if (matrix === 'nativeOpenersMatrix') await d.control.recoveryEnabled(false); }
      });
    return;
  }
  if (campaign === 'phasec3a-js-fresh') return runFresh(d);
  if (ADOPT_STAGES[campaign]) return runAdoptStage(d, campaign);
  if (campaign === 'phasec3a-js-adopt-verify' || campaign === 'phasec3a-js-adopt-wal-verify') return runAdoptVerify(d, campaign);
  if (campaign === 'phasec3a-js-adopt-same-process') return runAdoptSameProcess(d);
  if (campaign === 'phasec3a-js-adopt-same-process-restart') return runAdoptSameProcessRestart(d);
  if (campaign.startsWith('phasec3a-refused-')) return runRefused(d, campaign.slice('phasec3a-refused-'.length));
  if (campaign === 'phasec3a-driver-open-existing') return runDriverOpenExisting(d);
  if (campaign === 'phasec3a-driver-open-corrupt') return runDriverOpenCorrupt(d);
  if (campaign === 'phasec3a-stale') return runStale(d);
  if (campaign === 'phasec3a-capture') return runCapture(d);
  if (campaign === 'phasec3a-init-interrupted') return runInitInterrupted(d);
  if (campaign === 'phasec3a-init-resume') return runInitResume(d);
  if (campaign === 'phasec3a-restart-stage') return runRestartStage(d);
  if (campaign === 'phasec3a-restart-verify') return runRestartVerify(d, 'process-restart-same-generation');
  if (campaign === 'phasec3a-hotjournal-stage') return runHotJournalStage(d);
  if (campaign === 'phasec3a-hotjournal-verify') return runHotJournalVerify(d);
  return runRestartVerify(d, 'device-reboot-same-generation');
}
