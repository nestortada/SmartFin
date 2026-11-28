'use strict';
// Attempt 6 (from ../attempt5/verify-lock-attempt5.cjs): attempt 6 evidence; the verdict also binds the three campaigns to the
// same APK and attestation, and stage B to stage A's base (identity), generation, scenario and reported manifest.
// Integrity r1 attempt 5: joint verdict of phaseint-lock (owner authorization of 2026-11-22). Reads evidence only and writes
// one new verdict file (never overwrites). phaseint-lock is approved ONLY if all of these hold:
// - phaseint-lock/result.json passed, with the attempt 5 harness oracle approved (conditions 1-13 as JavaScript sees them);
// - its dumpsys dbinfo samples show, in ONE snapshot of the campaign's process, the probe connection holding BEGIN EXCLUSIVE
//   (its most recent operation, nothing after it) while another connection to the same synthetic file is RUNNING
//   PRAGMA integrity_check started at or after that BEGIN (conditions 2 and 3, native side: the statement reached SQLite
//   and the lock was active when it started). For an explicit BUSY/LOCKED refusal: the integrity_check operation FAILED in
//   SQLite after the BEGIN EXCLUSIVE;
// - the recovery pair passed: phaseint-quarantine-stage (same oracle, same native proof) and phaseint-quarantine-recovery in a
//   new process (condition 14), with the two-stage manifest of the verified process stop.
// Usage: node verify-lock-attempt6.cjs <24|35>
const fs = require('node:fs');
const path = require('node:path');
const api = process.argv[2];
if (!['24', '35'].includes(api) || process.argv.length !== 3) throw Error('Usage: verify-lock-attempt6.cjs <24|35>');
// The static gate runs this verifier over SYNTHETIC evidence: PHASEINT_VERIFY_FIXTURE_ROOT is honoured only inside the OS
// temporary directory (never a docs/ evidence folder); without it, the attempt 6 evidence folder is the only input.
const fixtureRoot = process.env.PHASEINT_VERIFY_FIXTURE_ROOT;
if (fixtureRoot !== undefined && !path.resolve(fixtureRoot).toLowerCase().startsWith(path.resolve(require('node:os').tmpdir()).toLowerCase() + path.sep))
  throw Error('Fixture root outside the temporary directory: ' + fixtureRoot);
const evidence = fixtureRoot !== undefined ? path.join(path.resolve(fixtureRoot), 'api' + api)
  : path.resolve(__dirname, '../../../../docs/validacion-integridad-migraciones/android/attempt6/api' + api);
const out = path.join(evidence, 'phaseint-lock-verdict.json');
if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite: ' + out);
const DB = '/databases/phase5b2_synthetic.db';
// API 24: "... - succeeded, sql=\"...\"". API 35 appends ", path=/data/...", and a failed operation ", exception=\"...\"" (and
// possibly bindArgs): all optional suffixes are accepted (test-reviewer H1/H2).
const OP = /^\s+\d+: \[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})\] (\w+) (?:took (\d+)ms|started (\d+)ms ago) - (\w+), sql="(.*?)"((?:, (?:path|bindArgs|exception)=.*)?)$/;
const BUSY = /\b(SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked)\b|\(code [56]\b|\(([56])\)/i;

/** Parses the runner's dbinfo file into snapshots: {label, pid, pools: [{path, ops: [{at, op, tookMs, runningMs, status, sql, path, exception}]}]}. */
function parseDbinfo(text) {
  return text.split(/^(?====== )/m).filter(block => block.startsWith('===== ')).map(block => {
    const label = /^===== (\S+)/.exec(block)[1];
    const pid = (/\*\* Database info for pid (\d+) \[com\.smartfin\.snapshot5b2\.tests\] \*\*/.exec(block) || [])[1] || null;
    const pools = block.split(/^(?=Connection pool for )/m).filter(part => part.startsWith('Connection pool for ')).map(part => {
      const poolPath = /^Connection pool for (.+):$/m.exec(part)[1];
      // Each pool of the synthetic file has max 1 connection, so its operation list is that connection's.
      const ops = part.split('\n').map(line => OP.exec(line)).filter(Boolean).map(m => {
        const suffix = m[7] || '';
        const opPath = (/, path=([^,]+)/.exec(suffix) || [])[1] || null;
        const exception = (/, exception="(.*)"/.exec(suffix) || [])[1] || null;
        return {at: m[1], op: m[2], tookMs: m[3] === undefined ? null : Number(m[3]), runningMs: m[4] === undefined ? null : Number(m[4]),
          status: m[5], sql: m[6], path: opPath, exception};
      }).filter(op => op.path === null || op.path.endsWith(DB) || !poolPath.endsWith(DB));
      return {path: poolPath, ops};
    });
    return {label, pid, pools};
  });
}
/**
 * Native proof for one campaign (same process id throughout).
 * - receipt-timeout: in ONE snapshot, a pool of the synthetic file whose most recent operation is BEGIN EXCLUSIVE (succeeded,
 *   nothing after it: the lock is held) while another pool of the same file is RUNNING PRAGMA integrity_check, started at
 *   or after that BEGIN.
 * - busy-or-locked: the probe's BEGIN EXCLUSIVE (succeeded) seen in a snapshot, and SQLite's own refusal of the integrity
 *   check at or after it: the failed operation with a BUSY/LOCKED exception in another pool of the file, or, since the
 *   discarded connection's pool may vanish between samples, a SQLiteLog (5)/(6) "locked" line of the same pid in the tag
 *   logcat that names the statement itself ([PRAGMA integrity_check;]); any other locked line (another connection) is ignored. The lock was still held then: the harness releases it only after the open settled (oracle c2).
 */
function nativeProof(dbinfoFile, pid, outcome, logcatFile) {
  if (!fs.existsSync(dbinfoFile)) return {ok: false, reason: 'dbinfo samples missing'};
  const snapshots = parseDbinfo(fs.readFileSync(dbinfoFile, 'utf8')).filter(s => String(s.pid) === String(pid));
  const candidates = [];
  let completed = null, lockSeenAt = null;
  const failures = [];
  for (const snapshot of snapshots) {
    const pools = snapshot.pools.filter(pool => pool.path.endsWith(DB));
    const lockPool = pools.find(pool => pool.ops[0] && pool.ops[0].op === 'execute' && pool.ops[0].status === 'succeeded' && pool.ops[0].sql === 'BEGIN EXCLUSIVE;');
    if (lockPool && (lockSeenAt === null || lockPool.ops[0].at < lockSeenAt)) lockSeenAt = lockPool.ops[0].at;
    for (const pool of pools) {
      const integrity = pool.ops.find(op => op.sql === 'PRAGMA integrity_check;' && op.op === 'executeForCursorWindow');
      if (!integrity || pool === lockPool) continue;
      if (integrity.status !== 'running' && completed === null) completed = {label: snapshot.label, ...integrity};
      if (integrity.status === 'failed' && BUSY.test(String(integrity.exception))) failures.push({label: snapshot.label, ...integrity});
      if (outcome === 'receipt-timeout' && lockPool && integrity.status === 'running' && pool.ops[0] === integrity && integrity.at >= lockPool.ops[0].at)
        candidates.push({index: snapshots.indexOf(snapshot), label: snapshot.label, lockSince: lockPool.ops[0].at, integrity});
    }
  }
  // A dumpsys snapshot is not atomic across pools (android-native-reviewer, obs. 2): a snapshot only qualifies if the NEXT
  // snapshot of the same process still shows the same BEGIN EXCLUSIVE as the probe's most recent operation, so the lock was
  // held after the statement had started.
  const lockHeldIn = (index, since) => !!snapshots[index] && snapshots[index].pools.some(pool => pool.path.endsWith(DB) && pool.ops[0] &&
    pool.ops[0].op === 'execute' && pool.ops[0].status === 'succeeded' && pool.ops[0].sql === 'BEGIN EXCLUSIVE;' && pool.ops[0].at === since);
  const qualifying = candidates.filter(c => lockHeldIn(c.index + 1, c.lockSince));
  if (outcome === 'receipt-timeout') {
    const longest = qualifying.reduce((max, q) => Math.max(max, q.integrity.runningMs || 0), 0);
    return {ok: qualifying.length > 0, outcome, snapshots: snapshots.length, candidateSnapshots: candidates.length, qualifyingSnapshots: qualifying.length, first: qualifying[0] || null,
      longestRunningWhileLockedMs: longest, integrityCompletion: completed};
  }
  if (outcome !== 'busy-or-locked') return {ok: false, reason: 'unaccepted outcome ' + outcome};
  const time = at => at.slice(11); // HH:MM:SS.mmm (dbinfo and logcat threadtime are on the device clock)
  const logLines = logcatFile && fs.existsSync(logcatFile) ? fs.readFileSync(logcatFile, 'utf8').split('\n')
    .map(line => /^\d\d-\d\d (\d\d:\d\d:\d\d\.\d{3})\s+(\d+)\s+\d+\s+\w\s+SQLiteLog\s*:\s*(.*)$/.exec(line)).filter(Boolean)
    .filter(m => m[2] === String(pid) && /locked/i.test(m[3]) && BUSY.test(m[3]) && m[3].includes('[PRAGMA integrity_check;]')).map(m => ({time: m[1], text: m[3]})) : [];
  const dbinfoRefusals = lockSeenAt === null ? [] : failures.filter(f => f.at >= lockSeenAt);
  const logRefusals = lockSeenAt === null ? [] : logLines.filter(l => l.time >= time(lockSeenAt));
  return {ok: lockSeenAt !== null && (dbinfoRefusals.length > 0 || logRefusals.length > 0), outcome, snapshots: snapshots.length, lockSeenAt,
    dbinfoRefusals, logRefusals: logRefusals.slice(0, 5)};
}
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function campaign(name, caseName) {
  const file = path.join(evidence, name, 'result.json');
  if (!fs.existsSync(file)) return {ok: false, reason: 'result missing: ' + name};
  const result = readJson(file);
  const lockCase = (result.cases || []).find(c => c.name === caseName);
  const oracle = lockCase && lockCase.evidence && lockCase.evidence.oracle;
  const ok = result.campaign === name && result.passed === true && !!lockCase && lockCase.passed === true && !!oracle && oracle.approved === true;
  // The campaign's own process id, as the harness recorded it (runtime case: PhaseC3AControl.processIdentity).
  const runtime = (result.cases || []).find(c => c.name === 'runtime');
  const pid = runtime && runtime.evidence && runtime.evidence.process ? runtime.evidence.process.pid : null;
  const native = ok && pid !== null ? nativeProof(path.join(evidence, name, 'dbinfo-snapshots.txt'), pid, oracle.path, path.join(evidence, name, 'logcat-tags.txt')) : {ok: false, reason: 'campaign not approved or pid missing'};
  return {ok: ok && native.ok, campaignPassed: result.passed === true, oraclePath: oracle ? oracle.path : null, oracleFailed: oracle ? oracle.failed : null,
    conditions: oracle ? Object.fromEntries(Object.entries(oracle.conditions).map(([k, v]) => [k, v.notApplicable ? 'not applicable: ' + v.notApplicable : v.ok])) : null,
    pid, native};
}
const lock = campaign('phaseint-lock', 'exclusive-lock-at-pre-check');
const stageA = campaign('phaseint-quarantine-stage', 'quarantine-stage-exclusive-lock-at-pre-check');
const recoveryFile = path.join(evidence, 'phaseint-quarantine-recovery', 'result.json');
const manifestFile = path.join(evidence, 'quarantine-recovery-twostage', 'twostage-manifest.json');
let recovery = {ok: false, reason: 'recovery evidence missing'};
if (fs.existsSync(recoveryFile) && fs.existsSync(manifestFile)) {
  const result = readJson(recoveryFile), manifest = readJson(manifestFile);
  const names = ['new-process-without-previous-quarantine', 'first-open-checks-integrity-then-migrates-once', 'reopen-does-not-migrate-again'];
  const cases = names.map(name => (result.cases || []).find(c => c.name === name));
  const first = cases[0] && cases[0].evidence;
  recovery = {ok: result.campaign === 'phaseint-quarantine-recovery' && result.passed === true && cases.every(c => c && c.passed === true) &&
      !!manifest.pidBeforeForceStop && manifest.pushedMd5 === manifest.hostStageAMd5 && !!first &&
      String(first.process.pid) !== String(first.stageAProcess.pid) && String(first.stageAProcess.pid) === String(stageA.pid) &&
      String(manifest.pidBeforeForceStop) === String(stageA.pid) && String(first.stageAEvidenceSha256).toLowerCase() === String(manifest.stageASha256).toLowerCase(),
    cases: Object.fromEntries(names.map((name, i) => [name, !!(cases[i] && cases[i].passed)])),
    stageAPid: stageA.pid, pidBeforeForceStop: manifest.pidBeforeForceStop, newProcessPid: first && first.process.pid,
    versionsAfter: cases[1] && cases[1].evidence && cases[1].evidence.versionsAfter};
}
// Attempt 6: binding. The three campaigns ran the APK and attestation recorded for this attempt (runner environment.json and
// the attestation copy of each campaign), and stage B consumed stage A's own base (physical identity), generation, scenario
// and outcome, as stage A reported them in its result (manifestSummary).
const sha256 = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const apkIdentity = readJson(path.resolve(evidence, '../authorization/apk-identity.json'));
const campaignsRun = ['phaseint-lock', 'phaseint-quarantine-stage', 'phaseint-quarantine-recovery'];
const ran = Object.fromEntries(campaignsRun.map(name => {
  const env = path.join(evidence, name, 'environment.json'), att = path.join(evidence, name, 'source-fingerprints.json');
  return [name, {apkSha256: fs.existsSync(env) ? JSON.parse(fs.readFileSync(env, 'utf8').replace(/^\uFEFF/, '')) : null,
    attestationSha256: fs.existsSync(att) ? sha256(fs.readFileSync(att)) : null}];
}));
const HEX64 = /^[0-9a-f]{64}$/;
for (const name of campaignsRun) { const env = ran[name].apkSha256; ran[name].apkSha256 = env ? env.apkSha256 : null; ran[name].api = env ? Number(env.api) : null; }
const sameBinary = HEX64.test(String(apkIdentity.sha256)) && HEX64.test(String(apkIdentity.attestationSha256)) &&
  campaignsRun.every(name => ran[name].apkSha256 === apkIdentity.sha256 && ran[name].attestationSha256 === apkIdentity.attestationSha256 && ran[name].api === Number(api));
let binding = {ok: false, reason: 'stage evidence missing'};
if (fs.existsSync(recoveryFile) && fs.existsSync(manifestFile) && fs.existsSync(path.join(evidence, 'phaseint-quarantine-stage', 'result.json'))) {
  const stageAText = fs.readFileSync(path.join(evidence, 'phaseint-quarantine-stage', 'result.json'));
  const stageAResult = JSON.parse(stageAText);
  const stageACase = (stageAResult.cases || []).find(c => c.name === 'quarantine-stage-exclusive-lock-at-pre-check');
  const summary = stageACase && stageACase.evidence && stageACase.evidence.manifestSummary;
  // The stage A process's own nonce (runtime case of stage A), not the manifest's copy of it.
  const stageARuntime = ((stageAResult.cases || []).find(c => c.name === 'runtime') || {}).evidence;
  const twostage = readJson(manifestFile);
  const recoveryResult = readJson(recoveryFile);
  const inspect = ((recoveryResult.cases || []).find(c => c.name === 'new-process-without-previous-quarantine') || {}).evidence;
  const migrated = ((recoveryResult.cases || []).find(c => c.name === 'first-open-checks-integrity-then-migrates-once') || {}).evidence;
  binding = {ok: !!summary && !!inspect && !!migrated && !!stageARuntime && summary.scenario === 'exclusive-lock-at-pre-check' && summary.oraclePath === stageA.oraclePath &&
      // The stage A result judged here is the one the two-stage runner pushed and stage B read.
      sha256(stageAText) === String(twostage.stageASha256).toLowerCase() && String(inspect.stageAEvidenceSha256).toLowerCase() === sha256(stageAText) &&
      String(summary.pid) === String(stageA.pid) && typeof summary.nonce === 'string' && summary.nonce === stageARuntime.process.nonce &&
      summary.nonce === inspect.stageAProcess.nonce && inspect.file.identity === summary.identity && inspect.file.generationId === summary.generationId &&
      migrated.identity === summary.identity && inspect.stageAOraclePath === summary.oraclePath,
    stageA: summary || null, stageBFile: inspect ? {identity: inspect.file.identity, generationId: inspect.file.generationId} : null,
    identityAfterMigration: migrated ? migrated.identity : null};
}
const conditions = {
  'same APK and attestation for phaseint-lock, stage A and stage B': sameBinary,
  'stage B bound to stage A base, generation, scenario and outcome': binding.ok,
  'c1-c13 harness oracle (phaseint-lock)': lock.campaignPassed === true && Array.isArray(lock.oracleFailed) && lock.oracleFailed.length === 0,
  'c2/c3 native: integrity_check in SQLite while the exclusive lock was held (phaseint-lock)': !!(lock.native && lock.native.ok),
  'c14 recovery: stage A (same oracle, same outcome as phaseint-lock, native proof)': stageA.ok && stageA.oraclePath === lock.oraclePath,
  'c14 recovery: new process, integrity ok, migration 4 once, no carried quarantine': recovery.ok,
};
const approved = Object.values(conditions).every(Boolean);
const verdict = {api: Number(api), approved, conditions, apk: {sha256: apkIdentity.sha256, attestationSha256: apkIdentity.attestationSha256, ran},
  binding, lock, stageA, recovery, judgedAt: new Date().toISOString()};
fs.writeFileSync(out, JSON.stringify(verdict, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({approved, conditions}, null, 1));
if (!approved) process.exit(1);
