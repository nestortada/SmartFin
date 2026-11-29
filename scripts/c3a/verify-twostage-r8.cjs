'use strict';
// C3A r8: joint verdict of a two-process campaign pair, computed on the HOST. It is the r4 verdict (verify-twostage-r4.cjs,
// unchanged and reused: both stages present and passed, host copy of stage A, verified force-stop, new process) plus, for
// the adoption pairs, the r8 adoption rules recomputed here from the evidence (phaseC3AAdoptionR8.js, the same code the
// harness runs on the device): scenario 'js' or 'native-early', trace of the early native opener, no second adoption,
// 43-table dump and canonical financial fingerprint identical to stage A. Reads only; writes one verdict file (never
// overwrites). A verdict whose stage B evidence does not satisfy the rules is never approved.
//   node verify-twostage-r8.cjs <pair> <stageA result.json> <stageB result.json> <twostage manifest.json> <verdict.json>
const fs = require('node:fs');
const crypto = require('node:crypto');
const r4 = require('./verify-twostage-r4.cjs');
const adoptionRules = require('./phaseC3AAdoptionR8.js');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const SYNTHETIC = 'phase5b2_synthetic.db';
const WAL_PENDING_ROWS = ['c3a-wal-1', 'c3a-wal-2'];
const ADOPTION_PAIRS = {adopt: false, 'adopt-wal': true};

function verdict(pairName, stageAFile, stageBFile, manifestFile) {
  const result = r4.verdict(pairName, stageAFile, stageBFile, manifestFile);
  if (!(pairName in ADOPTION_PAIRS)) return {...result, adoption: null};
  const failures = [...result.failures];
  let adoption = null;
  const evidence = (file, campaign, name) => {
    try {
      const report = JSON.parse(fs.readFileSync(file, 'utf8'));
      const item = report.campaign === campaign && (report.cases || []).find(entry => entry.name === name && entry.passed === true);
      return item ? item.evidence : null;
    } catch { return null; }
  };
  const pair = r4.PAIRS[pairName];
  const a = evidence(stageAFile, pair.a, pair.aCase), b = evidence(stageBFile, pair.b, pair.bCase);
  if (!a || !b) failures.push('Adoption evidence missing: the r8 rules cannot be evaluated');
  else {
    try {
      if (b.walPending !== ADOPTION_PAIRS[pairName]) throw Error('Stage B evidence belongs to the other pair');
      const verified = adoptionRules.verifyAdoption(a, b, {fileName: SYNTHETIC, walRows: WAL_PENDING_ROWS});
      const stageAFingerprint = sha(adoptionRules.canonical(a.dump)), stageBFingerprint = sha(verified.financialFingerprintSource);
      if (stageAFingerprint !== stageBFingerprint) throw Error('Canonical financial fingerprint differs between the stages');
      adoption = {scenario: verified.scenario, generationId: verified.generationId, trace: verified.trace,
        tables: Object.keys(b.dump).length, financialFingerprintSha256: stageBFingerprint,
        databaseSha256: {stageA: a.native.databaseSha256, stageBAtJsCheck: b.before.databaseSha256, afterJsClose: b.closedAfterJs.databaseSha256}};
    } catch (error) { failures.push('Adoption rules (r8): ' + error.message); }
  }
  return {...result, approved: failures.length === 0, failures, adoption};
}

module.exports = {verdict, ADOPTION_PAIRS};
if (require.main === module) {
  const [pairName, stageA, stageB, manifest, out] = process.argv.slice(2);
  if (!out) throw Error('Usage: <pair> <stageA result.json> <stageB result.json> <manifest.json> <verdict.json>');
  if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite');
  const result = verdict(pairName, stageA, stageB, manifest);
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
  if (!result.approved) process.exitCode = 1;
}
