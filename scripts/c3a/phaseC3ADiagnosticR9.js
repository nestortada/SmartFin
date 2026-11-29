// C3A r9 — DIAGNOSIS ONLY (synthetic APK com.smartfin.snapshot5b2.tests). NOT a C3A validation campaign: its records pass
// when the evidence is complete, never because the database stayed unchanged; the verdict is computed on the host
// (analyze-physical-r9.cjs) from exact copies of the file. The 29 C3A campaigns and their assertions (phaseC3AHarness.js)
// are untouched; these campaigns are dispatched separately by the synthetic Harness.jsx.
//
// Controlled reproduction of the r8 API 35 stop (the early native adoption changed the bytes of a closed legacy file):
// - phasec3adiag-stage (clean package): builds the same legacy installation as phasec3a-js-adopt-stage (closed, rollback
//   journal), arms the physical captures, proves that two consecutive captures are identical (the capture is inert) and
//   makes three byte-identical copies for the open-mode experiments.
// - phasec3adiag-verify (new process, same data): whatever native opener runs before JS (on API 35 the recovery receiver
//   after BOOT_COMPLETED) is captured inside withDatabase (before resolve, after resolve, after open, after configure,
//   after the recovery read, after close). Then, in this order: a capture before any JS operation; the production opener
//   called directly (no receiver); the production JS open (resolveForJs + driver + verifyOpened); the JS close; and the
//   experiments a (withDatabase's mode), b (OPEN_READONLY) and c (OPEN_READWRITE | NO_LOCALIZED_COLLATORS) on the copies.
import {NativeModules} from 'react-native';
import {openSmartFinDatabase, closeSmartFinDatabase} from './src/database/sqliteDatabase';
import {borrowSQLiteDatabase} from './src/database/managedSQLite';
import {withDatabaseMaintenance} from './src/database/databaseCoordination';
import {buildLegacyInstallation, financialDump as legacyDump, legacySummary} from './phaseC3ALegacyR4';
import {parseObserveLog, recoveryRuns} from './phaseC3AAdoptionR8';

const c3a = NativeModules.PhaseC3AControl;
const SYNTHETIC = 'phase5b2_synthetic.db';
const MODES = ['a', 'b', 'c'];
const EXPERIMENT_STEPS = ['before', 'afterOpen', 'afterConfigure', 'afterRead', 'afterClose'];
export const PHASE_C3A_DIAGNOSTIC_CAMPAIGNS = ['phasec3adiag-stage', 'phasec3adiag-verify'];

const check = (condition, message) => { if (!condition) throw Error(message); };
const state = async () => JSON.parse(await c3a.inspect());
const processIdentity = async () => JSON.parse(await c3a.processIdentity());
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SHA256 = /^[0-9a-f]{64}$/;
/** One capture from JS; incomplete or unstable evidence fails the record (the diagnosis needs every point). */
async function capture(label) {
  const value = JSON.parse(await c3a.physicalCapture(label));
  check(value.present === true && value.stable === true && SHA256.test(String(value.sha256)) && typeof value.copy === 'string',
    'Physical capture incomplete: ' + label + ' ' + JSON.stringify(value));
  return value;
}
/** Waits (bounded, 5 s) until every native recovery started in this process logged its completion (read only). */
async function settle(d, proc) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const entries = parseObserveLog(await d.control.observeLog());
    const pending = recoveryRuns(entries).filter(run => run.startedAt >= proc.applicationCreatedAtMs && run.finishedAt === null).length;
    if (pending === 0 || Date.now() >= deadline) return {entries, pending};
    await sleep(50);
  }
}

export async function runPhaseC3ADiagnostic(campaign, d) {
  check(PHASE_C3A_DIAGNOSTIC_CAMPAIGNS.includes(campaign), 'Unknown C3A diagnostic campaign');
  check(c3a && typeof c3a.physicalCapture === 'function', 'PhaseC3AControl r9 diagnosis missing');
  // Same synthetic barrier as every C3A campaign: the Worker and enqueueRecovery are deferred; the receiver's recover is NOT.
  await d.control.recoveryEnabled(false);
  await d.record('isolation', () => d.control.isolation());
  await d.record('runtime', async () => {
    check(!!global.HermesInternal, 'Hermes release required');
    return {hermes: true, api: d.control.getConstants().api, process: await processIdentity()};
  });
  if (campaign === 'phasec3adiag-stage') return runStage(d);
  return runVerify(d);
}

async function runStage(d) {
  await d.record('diagnostic-legacy-stage', async () => {
    const proc = await processIdentity();
    const atStart = await settle(d, proc);
    check(atStart.pending === 0, 'A native recovery is still running at the start of the legacy stage');
    await c3a.arrange('reset');
    check((await c3a.physicalArm(true)) === true, 'Physical capture not armed');
    const built = await buildLegacyInstallation({name: SYNTHETIC, walPending: false});
    const native = await state();
    check(built.closed === true && native.metadata === null && native.jsBinding === null && native.journal === false,
      'Legacy stage not closed, adopted or bound: ' + JSON.stringify(native));
    const closed = await capture('stageA.closed');
    const selfcheck = await capture('stageA.selfcheck');
    check(selfcheck.sha256 === closed.sha256 && JSON.stringify(selfcheck.statAfter) === JSON.stringify(closed.statBefore),
      'A physical capture changed the database (hash, size, identity or times)');
    const copies = JSON.parse(await c3a.physicalPrepareCopies());
    for (const mode of MODES) check(copies[mode].sha256 === closed.sha256, 'Experiment copy differs: ' + mode);
    const afterCopies = await capture('stageA.afterCopies');
    check(afterCopies.sha256 === closed.sha256, 'Preparing the copies changed the legacy file');
    const settled = await settle(d, proc);
    check(settled.pending === 0, 'A native recovery is still running at the end of the legacy stage');
    const final = await state();
    check(final.metadata === null && final.jsBinding === null && final.journal === false, 'Resolver metadata appeared during the legacy stage');
    await c3a.stageMarker(true);
    return {diagnosticOnly: true, process: proc, native, summary: built.summary, dump: built.dump, copies,
      captures: [closed, selfcheck, afterCopies], observe: settled.entries};
  });
}

async function runVerify(d) {
  await d.record('diagnostic-native-adoption-and-open-modes', async () => {
    const proc = await processIdentity();
    const marker = JSON.parse(await c3a.stageMarker(false));
    check(typeof marker.nonce === 'string' && marker.nonce !== proc.nonce, 'Not a new process over the stage data');
    const settled = await settle(d, proc);
    check(settled.pending === 0, 'A native recovery is still running at the JS check');
    const beforeJs = await capture('stageB.beforeJsCheck');
    const before = await state();
    const nativeEvents = JSON.parse(await d.control.events());
    const direct = JSON.parse(await c3a.physicalDirect());
    const afterDirect = await capture('stageB.afterDirect');
    await openSmartFinDatabase(); // production JS path: resolveForJs, driver open of the registered file, verifyOpened
    const afterJsVerify = await capture('stageB.afterJsVerify');
    const dump = await withDatabaseMaintenance(async permit => legacyDump(borrowSQLiteDatabase(await openSmartFinDatabase(permit), permit)));
    await closeSmartFinDatabase();
    const afterJsClose = await capture('stageB.afterJsClose');
    const experiments = {};
    for (const mode of MODES) {
      experiments[mode] = JSON.parse(await c3a.physicalExperiment(mode));
      const labels = experiments[mode].captures.filter(item => item.present === true && item.stable === true).map(item => item.label);
      check(experiments[mode].outcome === 'ok' && JSON.stringify(labels) === JSON.stringify(EXPERIMENT_STEPS.map(step => `exp-${mode}.${step}`)),
        'Experiment incomplete: ' + mode + ' ' + JSON.stringify(experiments[mode]));
    }
    const records = JSON.parse(await c3a.physicalRecords());
    check(records.every(item => !item.captureError), 'A native capture failed: ' + JSON.stringify(records.filter(item => item.captureError)));
    return {diagnosticOnly: true, process: proc, stageANonce: marker.nonce, observe: settled.entries, nativeEvents,
      before: {metadata: before.metadata, journal: before.journal, jsBinding: before.jsBinding, identity: before.identity,
        databaseSha256: before.databaseSha256, files: before.files, fileSizes: before.fileSizes},
      direct, captures: {beforeJs, afterDirect, afterJsVerify, afterJsClose}, dump, summary: legacySummary(dump), experiments, records};
  });
}
