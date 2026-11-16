'use strict';
// C3A r10 manual reboot test: host verdict recomputed from the evidence (reads only; writes verdict.json once).
// Requires: both campaigns passed with every record; the stage A process before the reboot and the stage B process are
// different processes (nonce) of different boots (boot_id, boot_count, uptime); same generation and same physical identity
// in stage A and stage B evidence; the device-side reboot record passed (it compares the resolver metadata, the generation
// and the 43-table financial dump with the snapshot stage A saved in the synthetic package's private storage); the
// personal package metadata unchanged in both campaigns.
//   node verify-reboot-r10.cjs <reboot-api24-attempt1 dir>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function verdict(dir) {
  const failures = [];
  const read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8').replace(/^﻿/, ''));
  const check = (condition, message) => { if (!condition) failures.push(message); };
  let a, b, before, after, prodA, prodB;
  try {
    a = read('phasec3a-restart-stage/result.json'); b = read('phasec3a-reboot-verify/result.json');
    before = read('reboot/before.json'); after = read('reboot/after.json');
    prodA = read('phasec3a-restart-stage/production-package-unchanged.json'); prodB = read('phasec3a-reboot-verify/production-package-unchanged.json');
  } catch (error) { return {approved: false, failures: ['Evidence missing: ' + error.message]}; }
  const item = (report, name) => (report.cases || []).find(entry => entry.name === name);
  check(a.campaign === 'phasec3a-restart-stage' && a.passed === true && a.cases.every(entry => entry.passed === true), 'Stage A not passed');
  check(b.campaign === 'phasec3a-reboot-verify' && b.passed === true && b.cases.every(entry => entry.passed === true), 'Stage B not passed');
  const stageA = item(a, 'restart-stage'), stageB = item(b, 'device-reboot-same-generation');
  check(stageA && stageA.passed === true && stageA.evidence, 'Stage A lacks its restart-stage record');
  check(stageB && stageB.passed === true && stageB.evidence, 'Stage B lacks its device-reboot-same-generation record');
  const procA = item(a, 'runtime') && item(a, 'runtime').evidence.process, procB = item(b, 'runtime') && item(b, 'runtime').evidence.process;
  check(procA && procB, 'Process identity missing');
  if (procA && procB) {
    check(procA.nonce !== procB.nonce, 'Same Application.onCreate nonce: not a new process');
    check(procB.bootCount > procA.bootCount, 'Stage B process does not belong to a later boot (boot_count)');
  }
  check(before.bootId && after.bootId && before.bootId !== after.bootId, 'boot_id unchanged: no real reboot');
  check(Number(after.bootCount) > Number(before.bootCount), 'boot_count did not increase');
  check(parseFloat(after.uptime) < parseFloat(before.uptime), 'Uptime did not restart');
  check(before.serial === 'emulator-5554' && after.serial === 'emulator-5554' && before.api === '24' && after.api === '24', 'Not the authorized emulator');
  check(before.syntheticPid && procA && String(procA.pid) === String(before.syntheticPid), 'The stage A process was not the one alive before the reboot');
  check(before.stageASha256 === crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'phasec3a-restart-stage/result.json'))).digest('hex'),
    'Stage A evidence changed after the reboot');
  if (stageA && stageB && stageA.evidence && stageB.evidence) {
    check(stageA.evidence.binding.generationId === stageB.evidence.binding.generationId, 'Generation changed across the reboot');
    check(stageA.evidence.identity === stageB.evidence.identity, 'Physical identity changed across the reboot');
    check(stageB.evidence.binding.managed === true, 'Stage B binding is not managed');
  }
  check(prodA.unchanged === true && prodB.unchanged === true, 'Personal package metadata changed');
  return {approved: failures.length === 0, failures,
    boot: {before: {bootId: before.bootId, bootCount: before.bootCount, uptime: before.uptime, pid: before.syntheticPid},
      after: {bootId: after.bootId, bootCount: after.bootCount, uptime: after.uptime, pidAtBoot: after.syntheticPid}},
    process: {stageA: procA || null, stageB: procB || null},
    generation: stageB && stageB.evidence ? stageB.evidence.binding.generationId : null,
    identity: stageB && stageB.evidence ? stageB.evidence.identity : null};
}

module.exports = {verdict};
if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) throw Error('Usage: verify-reboot-r10.cjs <evidence dir>');
  const out = path.join(dir, 'verdict.json');
  if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite');
  const result = verdict(dir);
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
  if (!result.approved) process.exitCode = 1;
}
