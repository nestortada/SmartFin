'use strict';
// C3A r10 — SUPPLEMENTARY offline re-evaluation of a completed HONOR reboot attempt with the v2 rules
// (verify-reboot-r10-api35-v2.cjs). It never edits or replaces the original verdict: it reads the attempt directory only and
// writes ONE new file OUTSIDE it (refuses to overwrite). It records the tool and source hashes, the date and the limitations.
//   node reevaluate-reboot-r10-api35.cjs <attempt dir> <output json (outside the attempt dir)>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const v2 = require('./verify-reboot-r10-api35-v2.cjs');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    return entry.isDirectory() ? walk(root, name) : [name];
  }).sort();
}

function reevaluate(attemptDir) {
  const result = v2.verdict(attemptDir);
  const logLines = name => { try { return fs.readFileSync(path.join(attemptDir, name, 'logcat.txt'), 'utf8').split(/\r?\n/).filter(Boolean).length; } catch { return null; } };
  const original = (() => { try { return JSON.parse(fs.readFileSync(path.join(attemptDir, 'verdict.json'), 'utf8')); } catch { return null; } })();
  return {
    kind: 'supplementary offline re-evaluation (does not replace the original verdict)',
    tool: {name: 'reevaluate-reboot-r10-api35.cjs', sha256: sha(__filename), rules: 'verify-reboot-r10-api35-v2.cjs', rulesSha256: sha(require.resolve('./verify-reboot-r10-api35-v2.cjs'))},
    evaluatedAt: new Date().toISOString(),
    sourceEvidence: Object.fromEntries(walk(attemptDir).map(name => [name, sha(path.join(attemptDir, name))])),
    originalVerdict: original ? {approved: original.approved, failures: original.failures} : null,
    conclusionA: result.conclusionA, conclusionB: result.conclusionB, observation: result.observation, coordinator: result.coordinator,
    logSourceAssessment: {stageALogcatLines: logLines('phasec3a-restart-stage'), stageBLogcatLines: logLines('phasec3a-reboot-verify'),
      note: 'adb logcat returned no line of the synthetic app on this HONOR (1 header line per capture), so the SmartFin5E3 observation could not work; this is an absence of the source, not evidence about the receiver'},
    limitations: [
      'The 43-table and resolver-metadata comparison is the device-side record of phasec3a-reboot-verify against the stage A snapshot in private storage; the host verifies generation, identity, processes, boot and coordinator events.',
      'WAL/journal are not observable from the host (release, non-debuggable package); stage A closes the database before the reboot.',
      'A native open before the first JS owner is not attributable to the boot receiver: production JS can also call the native recover (recoverFinancialDeletion).',
      'The in-app observation log (phase5e3-observe.log) is in private storage and is not read by the restart/reboot campaigns; exposing it requires a harness change.',
    ],
  };
}

module.exports = {reevaluate};
if (require.main === module) {
  const [attemptDir, out] = process.argv.slice(2);
  if (!attemptDir || !out) throw Error('Usage: reevaluate-reboot-r10-api35.cjs <attempt dir> <output json>');
  const attempt = path.resolve(attemptDir), target = path.resolve(out);
  if (target === attempt || target.startsWith(attempt + path.sep)) throw Error('Refusing to write inside the attempt evidence');
  if (fs.existsSync(target)) throw Error('Re-evaluation exists; do not overwrite');
  const result = reevaluate(attempt);
  fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify({conclusionA: result.conclusionA.status, failuresA: result.conclusionA.failures, conclusionB: result.conclusionB, observation: result.observation.status}));
}
