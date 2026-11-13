'use strict';
// C3A r4: joint verdict of a two-process campaign pair, computed on the HOST from the evidence the app produced (the APK is
// release, non-debuggable: the host never reads the app's private storage). Reads only; writes one verdict file (refuses
// to overwrite). A missing stage, a stage that did not pass, a hash mismatch between the host copy of stage A and what
// stage B read, the same process, or an unverified process termination is never approved.
//   node verify-twostage-r4.cjs <pair> <stageA result.json> <stageB result.json> <twostage manifest.json> <verdict.json>
const fs = require('node:fs');
const crypto = require('node:crypto');
const PAIRS = {
  adopt: {a: 'phasec3a-js-adopt-stage', b: 'phasec3a-js-adopt-verify', aCase: 'legacy-installation-stage', bCase: 'legacy-installation-adopted-in-new-process'},
  'adopt-wal': {a: 'phasec3a-js-adopt-wal-stage', b: 'phasec3a-js-adopt-wal-verify', aCase: 'legacy-installation-stage', bCase: 'legacy-installation-adopted-in-new-process'},
  'same-process': {a: 'phasec3a-js-adopt-same-process', b: 'phasec3a-js-adopt-same-process-restart', aCase: 'same-process-generation-change-refused', bCase: 'same-process-refusal-after-real-restart'},
};
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function verdict(pairName, stageAFile, stageBFile, manifestFile) {
  const pair = PAIRS[pairName];
  const failures = [];
  const fail = message => failures.push(message);
  if (!pair) return {approved: false, failures: ['Unknown pair ' + pairName]};
  const load = (file, label) => {
    if (!file || !fs.existsSync(file)) { fail(label + ' evidence missing'); return null; }
    const bytes = fs.readFileSync(file);
    try { return {bytes, sha256: sha(bytes), json: JSON.parse(bytes.toString('utf8'))}; } catch { fail(label + ' evidence is not JSON'); return null; }
  };
  const A = load(stageAFile, 'Stage A'), B = load(stageBFile, 'Stage B'), M = load(manifestFile, 'Two-stage manifest');
  const caseOf = (doc, campaign, name, label) => {
    if (!doc) return null;
    if (doc.json.campaign !== campaign) fail(`${label} campaign is ${doc.json.campaign}, expected ${campaign}`);
    if (doc.json.passed !== true) fail(`${label} did not pass: ${doc.json.failure}`);
    const item = (doc.json.cases || []).find(entry => entry.name === name);
    if (!item || item.passed !== true || !item.evidence) { fail(`${label} case ${name} missing or not passed`); return null; }
    return item.evidence;
  };
  const a = caseOf(A, pair.a, pair.aCase, 'Stage A');
  const b = caseOf(B, pair.b, pair.bCase, 'Stage B');
  if (A && M && M.json.stageASha256 !== A.sha256) fail('Stage A evidence changed after it was hashed by the runner');
  if (A && b && b.hostStageASha256 !== A.sha256) fail('Stage B compared against evidence that is not the host copy of stage A');
  if (M) {
    if (!M.json.pidBeforeForceStop) fail('No live stage A process recorded before force-stop');
    if (M.json.pidAfterForceStop !== '') fail('Stage A process still alive after force-stop: ' + M.json.pidAfterForceStop);
    if (M.json.pushedMd5 !== M.json.hostStageAMd5) fail('The copy pushed to the device differs from the host copy');
    if (M.json.dataCleared !== false) fail('App data clearing between stages not excluded');
  }
  if (a && b) {
    const pa = a.process || {}, pb = b.process || {};
    if (!pa.nonce || !pb.nonce || pa.nonce === pb.nonce) fail('Same Application.onCreate nonce: not a new process');
    if (b.stageANonce !== pa.nonce) fail('Stage B did not read the stage A nonce');
    if (!(pb.applicationCreatedAtMs > pa.applicationCreatedAtMs)) fail('Stage B process not created after stage A');
    if (pa.processStartElapsedRealtime === pb.processStartElapsedRealtime && pa.bootCount === pb.bootCount) fail('Same process start time');
    if (M && M.json.pidBeforeForceStop && String(pb.pid) === String(M.json.pidBeforeForceStop) && pa.processStartElapsedRealtime === pb.processStartElapsedRealtime)
      fail('Stage B runs in the stage A process');
  }
  return {pair: pairName, approved: failures.length === 0, failures,
    stageASha256: A && A.sha256, stageBSha256: B && B.sha256, manifestSha256: M && M.sha256,
    nonces: a && b ? {stageA: a.process && a.process.nonce, stageB: b.process && b.process.nonce} : null,
    outcome: b && b.outcome ? b.outcome : null};
}

module.exports = {verdict, PAIRS};
if (require.main === module) {
  const [pairName, stageA, stageB, manifest, out] = process.argv.slice(2);
  if (!out) throw Error('Usage: <pair> <stageA result.json> <stageB result.json> <manifest.json> <verdict.json>');
  if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite');
  const result = verdict(pairName, stageA, stageB, manifest);
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  if (!result.approved) process.exitCode = 1;
}
