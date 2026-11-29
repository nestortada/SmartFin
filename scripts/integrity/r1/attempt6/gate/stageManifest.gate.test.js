// Integrity r1 attempt 6, static gate: OFFLINE EXECUTION of the real phaseIntegrityHarness.js (not an extracted function):
// - phaseint-lock and phaseint-quarantine-stage run the real runFault code, including the stage A manifest build, validation,
//   persistence and read-back, against the simulated device (gate/fakeNative.js);
// - phaseint-quarantine-recovery runs in a NEW module registry (a simulated new process: no quarantine, no binding) and
//   consumes the persisted manifest through the real validator, then migrates once and reopens;
// - negatives: incomplete snapshots stop stage A before anything is persisted; a missing, undefined, mistyped, incomplete
//   or inconsistent manifest, or one that differs from what stage A reported, stops stage B before any open;
// - canary: the attempt 5 harness must fail here with its scope defect (proof that this gate would have caught it).
// Simulation only: nothing here is Android evidence.
const path = require('node:path');
const crypto = require('node:crypto');
const R1 = 'C:/sf-integrity-20261122/scripts/integrity/r1/';
const HARNESS6 = R1 + 'attempt6/phaseIntegrityHarness.js';
const HARNESS5 = R1 + 'attempt5/phaseIntegrityHarness.js';
jest.setTimeout(120000);
global.HermesInternal = {};
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
let consoleLog;
beforeAll(() => { consoleLog = jest.spyOn(console, 'log').mockImplementation(() => undefined); });
afterAll(() => consoleLog.mockRestore());

/** One simulated process: a fresh module registry (fresh harness trace and wrappers, fresh native objects). */
function loadProcess(harnessFile, {newProcess = true} = {}) {
  const {device} = require(path.join(__dirname, 'fakeNative.js'));
  if (newProcess) device().newProcess();
  let harness;
  jest.isolateModules(() => { harness = require(harnessFile); });
  return {harness, dev: device()};
}
/** The harness driver (Harness.jsx record/seed/control), and the report the device runner would pull. */
async function runCampaign(harnessFile, campaign, {newProcess = true} = {}) {
  const {harness, dev} = loadProcess(harnessFile, {newProcess});
  const cases = [];
  const d = {
    record: async (name, operation) => {
      try { const evidence = await operation(); cases.push({name, passed: true, evidence}); }
      catch (error) { cases.push({name, passed: false, error: String(error), captureError: String(error.captureError)}); throw error; }
    },
    seed: async () => dev.seed(),
    control: {recoveryEnabled: async () => undefined, isolation: async () => ({synthetic: true}), getConstants: () => ({api: 24})},
  };
  let failure = null;
  try { await harness.runPhaseIntegrity(campaign, d); } catch (error) { failure = String(error); }
  // The campaign's own cases, after the harness's common 'isolation' and 'runtime' records.
  const own = cases.filter(c => !['isolation', 'runtime'].includes(c.name));
  return {campaign, passed: !failure && cases.every(c => c.passed), failure, cases: own, all: cases};
}
const fresh = () => { delete global.__phaseintGateDevice; };
/** The two-stage runner between the processes: the host copy of the stage A result is pushed to external storage. */
function pushStageA(dev, report) { dev.external['phasec3a-stageA.json'] = JSON.stringify(hostCopy(report)); }
/** What the runner pulls: the report with every case (common records included). */
const hostCopy = report => ({campaign: report.campaign, passed: report.passed, failure: report.failure, cases: report.all});

describe('attempt 6 harness, real execution', () => {
  let lockReport, stageBReport;
  test('phaseint-lock: oracle approved, no manifest written (not a stage)', async () => {
    fresh();
    const report = lockReport = await runCampaign(HARNESS6, 'phaseint-lock');
    expect(report.failure).toBeNull();
    const lockCase = report.cases.find(c => c.name === 'exclusive-lock-at-pre-check');
    expect(lockCase.evidence.oracle).toMatchObject({path: 'receipt-timeout', approved: true, failed: []});
    expect(lockCase.evidence.restartSaved).toBeUndefined();
  });

  let stageAReport, persisted;
  test('stage A: real snapshots, manifest validated, persisted, read back identical, summary reported', async () => {
    fresh();
    stageAReport = await runCampaign(HARNESS6, 'phaseint-quarantine-stage');
    expect(stageAReport.failure).toBeNull();
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    persisted = device().files['phaseint-restart.json'];
    expect(typeof persisted).toBe('string');
    const manifest = JSON.parse(persisted);
    const lockCase = stageAReport.cases.find(c => c.name === 'quarantine-stage-exclusive-lock-at-pre-check');
    expect(lockCase.evidence.restartSaved).toBe(true);
    expect(lockCase.evidence.oracle.approved).toBe(true);
    // Required fields and types, as written to disk (independent of the harness validator).
    expect(manifest).toMatchObject({kind: 'quarantine', scenario: 'exclusive-lock-at-pre-check', oraclePath: 'receipt-timeout'});
    expect(manifest.identity).toMatch(/^\d+:\d+$/);
    expect(manifest.identityAtEnd).toBe(manifest.identity);
    expect(typeof manifest.generationId).toBe('string');
    expect(manifest.generationIdAtEnd).toBe(manifest.generationId);
    expect(manifest.metadata.activeGeneration.generationId).toBe(manifest.generationId);
    expect(manifest.databaseSha256AtEnd).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof manifest.jsBindingAtEnd).toBe('string');
    expect(Number.isInteger(manifest.pendingOpenAttemptsAtEnd)).toBe(true);
    expect(manifest.process).toEqual(expect.objectContaining({nonce: expect.any(String), pid: expect.any(Number), bootCount: expect.any(Number), elapsedRealtime: expect.any(Number)}));
    expect(Object.keys(manifest.before.tables)).toHaveLength(42);
    expect(manifest.before.tables.shared_loss_events).toBeUndefined();
    for (const table of ['accounts', 'transactions', 'installment_purchases', 'financial_data_revision']) expect(Array.isArray(manifest.before.verbatim[table])).toBe(true);
    expect(lockCase.evidence.manifestSummary).toMatchObject({textLength: persisted.length, identity: manifest.identity, generationId: manifest.generationId,
      oraclePath: 'receipt-timeout', pid: manifest.process.pid, databaseSha256AtEnd: manifest.databaseSha256AtEnd});
    expect(lockCase.evidence.manifestText).toBe(persisted);
  });

  test('stage B (new process): consumes the manifest, integrity ok, migration 4 once, reopen without migrating', async () => {
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    pushStageA(device(), stageAReport);
    const report = stageBReport = await runCampaign(HARNESS6, 'phaseint-quarantine-recovery');
    expect(report.failure).toBeNull();
    expect(report.cases.map(c => [c.name, c.passed])).toEqual([['new-process-without-previous-quarantine', true],
      ['first-open-checks-integrity-then-migrates-once', true], ['reopen-does-not-migrate-again', true]]);
    const inspect = report.cases[0].evidence, migrated = report.cases[1].evidence;
    expect(inspect.stageAEvidenceSha256).toBe(sha(JSON.stringify(hostCopy(stageAReport))));
    expect(inspect.bindingNow).toBeNull();
    expect(migrated.versionsAfter).toEqual([1, 2, 3, 4, 5]);
    expect(migrated.tablesAfter).toBe(43);
    expect(migrated.addedMigrationRow.version).toBe(4);
  });

  // Each negative: a valid stage A state, then ONE defect in what stage B reads; stage B must stop at its first case,
  // before any open of the database.
  const manifestDefects = {
    'manifest absent': [() => undefined, /No such file or directory/],
    'field missing (generationId)': [m => { delete m.generationId; return m; }, /Stage A manifest invalid: (.*, )?generationId(,|$)/],
    'value undefined (databaseSha256AtEnd)': [m => { m.databaseSha256AtEnd = undefined; return m; }, /Stage A manifest invalid: .*databaseSha256AtEnd/],
    'wrong type (process.pid as text)': [m => { m.process.pid = String(m.process.pid); return m; }, /Stage A manifest invalid: (.*, )?process(,|$)/],
    'incomplete evidence (a table missing from the snapshot)': [m => { delete m.before.tables.accounts; return m; }, /Stage A manifest invalid: .*before.tables/],
    'incomplete evidence (financial rows missing)': [m => { delete m.before.verbatim.transactions; return m; }, /Stage A manifest invalid: .*before.verbatim.transactions/],
    'inconsistent generation at end': [m => { m.generationIdAtEnd = 'other-generation'; return m; }, /Stage A manifest invalid: .*generationIdAtEnd/],
    'binding absent after a receipt timeout': [m => { m.jsBindingAtEnd = null; return m; }, /Stage A manifest invalid: .*jsBindingAtEnd/],
    'valid manifest but not the one stage A reported (other base)': [m => { m.identity = '64512:1'; m.identityAtEnd = '64512:1'; return m; }, /differs from the one stage A reported/],
  };
  for (const [name, [defect, reason]] of Object.entries(manifestDefects)) {
    test('stage B refuses: ' + name, async () => {
      const {device} = require(path.join(__dirname, 'fakeNative.js'));
      const dev = device();
      const changed = defect(JSON.parse(persisted));
      if (changed === undefined) delete dev.files['phaseint-restart.json'];
      else dev.files['phaseint-restart.json'] = JSON.stringify(changed);
      pushStageA(dev, stageAReport);
      const opensBefore = dev.driverOpens;
      const report = await runCampaign(HARNESS6, 'phaseint-quarantine-recovery');
      expect(report.passed).toBe(false);
      expect(report.cases.map(c => c.name)).toEqual(['new-process-without-previous-quarantine']);
      expect(report.cases[0].passed).toBe(false);
      expect(report.cases[0].error).toMatch(reason);
      expect(dev.driverOpens).toBe(opensBefore);
      dev.files['phaseint-restart.json'] = persisted;
    });
  }
  test('stage B refuses when the host copy of stage A is missing', async () => {
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    const dev = device();
    delete dev.external['phasec3a-stageA.json'];
    const opensBefore = dev.driverOpens;
    const report = await runCampaign(HARNESS6, 'phaseint-quarantine-recovery');
    expect(report.passed).toBe(false);
    expect(report.cases.map(c => c.name)).toEqual(['new-process-without-previous-quarantine']);
    expect(report.cases[0].error).toMatch(/Host stage A evidence missing/);
    expect(dev.driverOpens).toBe(opensBefore);
  });

  // test-reviewer #5: the manifest validator itself (not requireSnapshots) refuses, and nothing is persisted.
  test('stage A refuses a manifest the validator rejects (invalid process identity) before persisting anything', async () => {
    fresh();
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    device().faults = {emptyNonceAfterRelease: true};
    const report = await runCampaign(HARNESS6, 'phaseint-quarantine-stage');
    expect(report.passed).toBe(false);
    const lockCase = report.cases.find(c => c.name === 'quarantine-stage-exclusive-lock-at-pre-check');
    expect(lockCase.error).toMatch(/Stage A manifest invalid: (.*, )?process(,|$)/);
    expect(device().files['phaseint-restart.json']).toBeUndefined();
  });

  // test-reviewer #2: the joint verifier (verify-lock-attempt6.cjs) executed over SYNTHETIC evidence built from the reports
  // above, in the OS temporary directory: one approved fixture and one defect per negative.
  const VERIFY = R1 + 'attempt6/verify-lock-attempt6.cjs';
  function fixture(mutate = () => {}) {
    const fs = require('node:fs'), os = require('node:os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phaseint-verify-'));
    const api = path.join(root, 'api24');
    const runtimePid = report => report.all.find(c => c.name === 'runtime').evidence.process.pid;
    const data = {apk: sha('synthetic apk'), attestation: '{"synthetic":"attestation"}', api: '24',
      lock: hostCopy(lockReport), stageA: hostCopy(stageAReport), stageB: hostCopy(stageBReport), twostage: {}, envOverride: {}, attestationOverride: {}};
    data.stageAText = JSON.stringify(data.stageA); // the exact host copy stage B read (its stageAEvidenceSha256)
    mutate(data);
    const write = (relative, text) => { fs.mkdirSync(path.dirname(path.join(api, relative)), {recursive: true}); fs.writeFileSync(path.join(api, relative), text); };
    fs.mkdirSync(path.join(root, 'authorization'));
    fs.writeFileSync(path.join(root, 'authorization/apk-identity.json'), JSON.stringify({sha256: data.apk, attestationSha256: sha(data.attestation)}));
    const texts = {'phaseint-lock': JSON.stringify(data.lock), 'phaseint-quarantine-stage': data.stageAText, 'phaseint-quarantine-recovery': JSON.stringify(data.stageB)};
    for (const [name, text] of Object.entries(texts)) {
      write(name + '/result.json', text);
      // As PowerShell may write it: UTF-8 with BOM.
      write(name + '/environment.json', '﻿' + JSON.stringify({api: data.api, apkSha256: data.apk, ...(data.envOverride[name] || {})}));
      write(name + '/source-fingerprints.json', data.attestationOverride[name] || data.attestation);
    }
    for (const [name, report] of [['phaseint-lock', data.lock], ['phaseint-quarantine-stage', data.stageA]]) {
      const pid = runtimePid({all: report.cases});
      const pool = op => `Connection pool for /data/user/0/com.smartfin.snapshot5b2.tests/databases/phase5b2_synthetic.db:\n  Open: true\n  Acquired connections:\n    Connection #0:\n      Most recently executed operations:\n        0: ${op}\n`;
      const snapshot = running => `===== during host 2026-11-28T00:00:0${running}Z device x exit=0 =====\nApplications Database Info:\n\n** Database info for pid ${pid} [com.smartfin.snapshot5b2.tests] **\n\n` +
        pool('[2026-11-28 03:25:15.187] execute took 0ms - succeeded, sql="BEGIN EXCLUSIVE;"') + '\n' +
        pool(`[2026-11-28 03:25:15.190] executeForCursorWindow started ${running}000ms ago - running, sql="PRAGMA integrity_check;"`) + '\n';
      write(name + '/dbinfo-snapshots.txt', snapshot(1) + snapshot(2));
    }
    const stageAPid = runtimePid({all: data.stageA.cases});
    write('quarantine-recovery-twostage/twostage-manifest.json', JSON.stringify({pair: 'quarantine-recovery', stageASha256: sha(data.stageAText).toUpperCase(),
      hostStageAMd5: 'm', pushedMd5: 'm', pidBeforeForceStop: String(stageAPid), ...data.twostage}));
    const {spawnSync} = require('node:child_process');
    const run = spawnSync(process.execPath, [VERIFY, '24'], {env: {...process.env, PHASEINT_VERIFY_FIXTURE_ROOT: root}, encoding: 'utf8'});
    const verdictFile = path.join(api, 'phaseint-lock-verdict.json');
    const verdict = fs.existsSync(verdictFile) ? JSON.parse(fs.readFileSync(verdictFile, 'utf8')) : null;
    fs.rmSync(root, {recursive: true, force: true});
    return {status: run.status, stderr: run.stderr, verdict};
  }
  test('joint verifier: synthetic evidence of the three campaigns is approved', () => {
    const {status, stderr, verdict} = fixture();
    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(verdict.approved).toBe(true);
    expect(Object.values(verdict.conditions).every(Boolean)).toBe(true);
  });
  const SAME = 'same APK and attestation for phaseint-lock, stage A and stage B';
  const BOUND = 'stage B bound to stage A base, generation, scenario and outcome';
  const verifierDefects = {
    'another APK in stage B': [data => { data.envOverride['phaseint-quarantine-recovery'] = {apkSha256: sha('other apk')}; }, SAME],
    'another API in phaseint-lock': [data => { data.envOverride['phaseint-lock'] = {api: '35'}; }, SAME],
    'another attestation in stage A': [data => { data.attestationOverride['phaseint-quarantine-stage'] = '{"other":"attestation"}'; }, SAME],
    'stage B read another base (identity)': [data => { data.stageB.cases.find(c => c.name === 'new-process-without-previous-quarantine').evidence.file.identity = '64512:1'; }, BOUND],
    'stage B read another generation': [data => { data.stageB.cases.find(c => c.name === 'new-process-without-previous-quarantine').evidence.file.generationId = 'other'; }, BOUND],
    'stage A result is not the one pushed to stage B': [data => { data.twostage = {stageASha256: sha('other')}; }, BOUND],
    'stage A process nonce differs from the manifest summary': [data => {
      data.stageA.cases.find(c => c.name === 'runtime').evidence.process.nonce = 'other-nonce'; data.stageAText = JSON.stringify(data.stageA);
      data.stageB.cases.find(c => c.name === 'new-process-without-previous-quarantine').evidence.stageAEvidenceSha256 = sha(data.stageAText);
    }, BOUND],
  };
  for (const [name, [mutate, condition]] of Object.entries(verifierDefects)) {
    test('joint verifier refuses: ' + name, () => {
      const {status, verdict} = fixture(mutate);
      expect(status).toBe(1);
      expect(verdict.approved).toBe(false);
      expect(verdict.conditions[condition]).toBe(false);
    });
  }

  test('stage A refuses incomplete snapshots before persisting anything', async () => {
    fresh();
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    device().faults = {incompleteStateAfter: true, incompleteJournalAfter: true};
    const report = await runCampaign(HARNESS6, 'phaseint-quarantine-stage');
    expect(report.passed).toBe(false);
    const lockCase = report.cases.find(c => c.name === 'quarantine-stage-exclusive-lock-at-pre-check');
    expect(lockCase.error).toMatch(/Stage A snapshots incomplete: .*stateAfter\.pendingOpenAttempts.*journalAfter\.databaseSha256/);
    expect(device().files['phaseint-restart.json']).toBeUndefined();
  });

  // H1 (android-native-reviewer): the busy-or-locked branch executed offline, end to end, before API 35.
  let busyStageA, busyPersisted;
  test('BUSY branch: stage A approved as busy-or-locked, manifest with the binding released', async () => {
    fresh();
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    device().faults = {busy: true};
    busyStageA = await runCampaign(HARNESS6, 'phaseint-quarantine-stage');
    expect(busyStageA.failure).toBeNull();
    const lockCase = busyStageA.cases.find(c => c.name === 'quarantine-stage-exclusive-lock-at-pre-check');
    expect(lockCase.evidence.oracle).toMatchObject({path: 'busy-or-locked', approved: true, failed: []});
    busyPersisted = device().files['phaseint-restart.json'];
    expect(JSON.parse(busyPersisted)).toMatchObject({oraclePath: 'busy-or-locked', jsBindingAtEnd: null});
  });
  test('BUSY branch: stage B consumes the manifest and migrates once', async () => {
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    const dev = device();
    dev.faults = {};
    pushStageA(dev, busyStageA);
    const report = await runCampaign(HARNESS6, 'phaseint-quarantine-recovery');
    expect(report.failure).toBeNull();
    expect(report.cases.map(c => c.passed)).toEqual([true, true, true]);
    expect(report.cases[0].evidence.stageAOraclePath).toBe('busy-or-locked');
  });
  test('BUSY branch: stage B refuses a manifest that claims a receipt timeout without a retained binding', async () => {
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    const dev = device();
    const changed = JSON.parse(busyPersisted);
    changed.oraclePath = 'receipt-timeout';
    dev.files['phaseint-restart.json'] = JSON.stringify(changed);
    pushStageA(dev, busyStageA);
    const opensBefore = dev.driverOpens;
    const report = await runCampaign(HARNESS6, 'phaseint-quarantine-recovery');
    expect(report.passed).toBe(false);
    expect(report.cases[0].error).toMatch(/Stage A manifest invalid: (.*, )?jsBindingAtEnd(,|$)/);
    expect(dev.driverOpens).toBe(opensBefore);
  });

  test('canary: the attempt 5 harness fails here with its scope defect', async () => {
    fresh();
    const report = await runCampaign(HARNESS5, 'phaseint-quarantine-stage');
    expect(report.passed).toBe(false);
    expect(report.failure).toMatch(/stateAfter is not defined/);
    const {device} = require(path.join(__dirname, 'fakeNative.js'));
    expect(device().files['phaseint-restart.json']).toBeUndefined();
  });
});
