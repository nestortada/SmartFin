'use strict';
// C3A r10 reboot test, HONOR API 35 — host verdict v2 (supersedes verify-reboot-r10-api35.cjs for future attempts; the v1
// verdict of attempt 1 stays as it was). Reads only; the CLI writes verdict-v2.json once (never overwrites).
// Two independent conclusions, both recomputed from the raw evidence:
//  A. Recovery after a real reboot: both campaigns passed with every record (stage B compares, on the device, the resolver
//     metadata, the generation and the 43-table financial dump with the stage A snapshot); real reboot (boot_id, boot_count,
//     uptime); phone unlocked; new process of a later boot; same generation and physical identity; stage A evidence intact;
//     personal package unchanged; no database connection without a preceding coordinator permit. It does NOT require the
//     boot receiver to be observed (the original recovery contract does not).
//  B. Boot receiver after BOOT_COMPLETED: 'confirmed' only with receiver lines of the synthetic uid written after this boot
//     (receiver.start:BOOT_COMPLETED and receiver.recover:) and, when the receiver ran in the stage B process (same pid), a
//     coordinator permit before its connection and before the first JS owner. Otherwise 'not_demonstrated' (not a proven
//     receiver failure). A connection without permit makes B 'failed' (and fails A). A native open before JS is never by
//     itself attributed to the receiver: production JS can also call the native recover (recoverFinancialDeletion).
// Observation status (recomputed, never taken on trust): 'confirmed' | 'not_observed' | 'unavailable' | 'incomplete'.
// An empty observation file is never a positive observation and never proof that the receiver did not run.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SERIAL = 'AXCC6R3919012932', MODEL = 'CRT-NX3', API = '35';
const OBSERVATION_STATUS = ['confirmed', 'not_observed', 'unavailable', 'incomplete'];
const strip = text => String(text).replace(/^﻿/, '');
const lines = text => strip(text).split(/\r?\n/).filter(line => line.trim().length > 0);

function readEvidence(dir) {
  const missing = [];
  const json = file => { try { return JSON.parse(strip(fs.readFileSync(path.join(dir, file), 'utf8'))); } catch { missing.push(file); return null; } };
  const text = file => { try { return fs.readFileSync(path.join(dir, file), 'utf8'); } catch { missing.push(file); return null; } };
  return {dir, missing,
    a: json('phasec3a-restart-stage/result.json'), b: json('phasec3a-reboot-verify/result.json'),
    before: json('reboot/before.json'), after: json('reboot/after.json'),
    prodA: json('phasec3a-restart-stage/production-package-unchanged.json'), prodB: json('phasec3a-reboot-verify/production-package-unchanged.json'),
    observation: json('reboot/observation.json'),
    receiverText: text('reboot/boot-receiver-observe.txt'), activityText: text('reboot/boot-activitymanager-synthetic.txt')};
}

/** Epoch seconds of a `logcat -v epoch` line, or null. */
function lineEpoch(line) { const match = /^\s*(\d{9,11}\.\d+)\s/.exec(line); return match ? Number(match[1]) : null; }
/** Pid of a `logcat -v epoch -v uid` line ("<epoch> <uid> <pid> <tid> <level> <tag>: ..."), or null. */
function linePid(line) { const match = /^\s*\d{9,11}\.\d+\s+\S+\s+(\d+)\s+\d+\s+[VDIWEF]\s/.exec(line); return match ? Number(match[1]) : null; }

/** Recomputes the observation status from the raw files and the runner's declared flags. */
function observation(ev) {
  const declared = ev.observation || {};
  const result = {status: 'incomplete', declared: declared.status ?? null, reasons: [], fresh: [], stale: 0, receiverPids: []};
  if (ev.receiverText === null || ev.activityText === null || !ev.observation) {
    result.reasons.push('observation files missing (capture incomplete)');
    return result;
  }
  if (declared.version !== 2) { result.reasons.push('observation record is not version 2'); return result; }
  if (declared.captureOk !== true) { result.reasons.push('capture interrupted or failed'); return result; }
  if (declared.sourceVisible !== true) { result.status = 'unavailable'; result.reasons.push('log source not visible for the synthetic app (pre-reboot probe)'); return result; }
  const bootStart = Number(declared.bootStartEpoch);
  if (!Number.isFinite(bootStart)) { result.reasons.push('boot start time missing'); return result; }
  for (const line of lines(ev.receiverText)) {
    const epoch = lineEpoch(line);
    if (epoch === null) { result.reasons.push('unparseable observation line'); return result; }
    if (epoch < bootStart) { result.stale++; continue; } // a line of an earlier boot is never attributed to this one
    result.fresh.push(line);
  }
  const started = result.fresh.filter(line => /receiver\.start:android\.intent\.action\.BOOT_COMPLETED\b/.test(line));
  const recovered = result.fresh.filter(line => /receiver\.recover:/.test(line));
  result.receiverPids = [...new Set([...started, ...recovered].map(linePid).filter(pid => pid !== null))];
  result.status = started.length && recovered.length ? 'confirmed' : 'not_observed';
  if (declared.status && declared.status !== result.status) {
    result.reasons.push(`declared ${declared.status} but the raw evidence shows ${result.status}`);
    result.status = 'incomplete';
  }
  return result;
}

/** Coordinator safety over the stage B process events (Phase5B2Probe, drained at the end of the campaign). */
function coordinator(b) {
  const names = (b && Array.isArray(b.events) ? b.events : []).map(event => String(event && event.event || ''));
  const owner = names.indexOf('owner.acquired');
  const beforeJs = owner < 0 ? names : names.slice(0, owner);
  const unsafe = [];
  for (let i = 0; i < names.length; i++) if (names[i].startsWith('connection:') &&
    !names.slice(0, i).some(name => /^participant\.|^owner\.acquired$/.test(name))) unsafe.push(i);
  const nativeConnection = beforeJs.findIndex(name => name.startsWith('connection:'));
  const nativePermit = beforeJs.findIndex(name => name === 'participant.independent' || name === 'participant.borrowed');
  return {events: names.length, firstJsOwner: owner, beforeJs, unsafe,
    nativeOpenBeforeJs: nativeConnection >= 0, permitBeforeNativeOpen: nativeConnection >= 0 ? nativePermit >= 0 && nativePermit < nativeConnection : null};
}

function conclusionA(ev, coord) {
  const failures = [];
  const check = (condition, message) => { if (!condition) failures.push(message); };
  for (const file of ev.missing.filter(file => !file.startsWith('reboot/boot-') && file !== 'reboot/observation.json')) failures.push('Evidence missing: ' + file);
  const {a, b, before, after, prodA, prodB} = ev;
  if (!a || !b || !before || !after || !prodA || !prodB) return {status: 'failed', failures};
  const item = (report, name) => (report.cases || []).find(entry => entry.name === name);
  check(a.campaign === 'phasec3a-restart-stage' && a.passed === true && a.cases.every(entry => entry.passed === true), 'Stage A not passed');
  check(b.campaign === 'phasec3a-reboot-verify' && b.passed === true && b.cases.every(entry => entry.passed === true), 'Stage B not passed');
  const stageA = item(a, 'restart-stage'), stageB = item(b, 'device-reboot-same-generation');
  check(stageA && stageA.passed === true && stageA.evidence, 'Stage A lacks its restart-stage record');
  check(stageB && stageB.passed === true && stageB.evidence, 'Stage B lacks its device-reboot-same-generation record (metadata, generation and 43-table dump)');
  const procA = item(a, 'runtime') && item(a, 'runtime').evidence && item(a, 'runtime').evidence.process;
  const procB = item(b, 'runtime') && item(b, 'runtime').evidence && item(b, 'runtime').evidence.process;
  check(procA && procB, 'Process identity missing');
  if (procA && procB) {
    check(procA.nonce !== procB.nonce, 'Same Application.onCreate nonce: not a new process');
    check(procB.bootCount > procA.bootCount, 'Stage B process does not belong to a later boot (boot_count)');
    check(String(procA.pid) === String(before.syntheticPid), 'The stage A process was not the one alive before the reboot');
  }
  check(before.serial === SERIAL && after.serial === SERIAL && before.api === API && after.api === API && before.model === MODEL && after.model === MODEL, 'Not the authorized HONOR');
  check(/RUNNING_UNLOCKED/.test(String(after.userState || '')), 'The phone was not unlocked after the reboot');
  check(before.bootId && after.bootId && before.bootId !== after.bootId, 'boot_id unchanged: no real reboot');
  check(Number(after.bootCount) > Number(before.bootCount), 'boot_count did not increase');
  check(parseFloat(after.uptime) < parseFloat(before.uptime), 'Uptime did not restart');
  check(before.stageASha256 === crypto.createHash('sha256').update(fs.readFileSync(path.join(ev.dir, 'phasec3a-restart-stage/result.json'))).digest('hex'),
    'Stage A evidence changed after the reboot');
  if (stageA && stageB && stageA.evidence && stageB.evidence) {
    check(stageA.evidence.binding && stageB.evidence.binding && stageA.evidence.binding.generationId === stageB.evidence.binding.generationId, 'Generation changed across the reboot');
    check(stageA.evidence.identity === stageB.evidence.identity, 'Physical identity changed across the reboot');
    check(stageB.evidence.binding && stageB.evidence.binding.managed === true, 'Stage B binding is not managed');
  }
  check(prodA.unchanged === true && prodB.unchanged === true, 'Personal package metadata changed');
  check(coord.unsafe.length === 0, 'A database connection without a preceding coordinator permit');
  return {status: failures.length ? 'failed' : 'approved', failures,
    generation: stageB && stageB.evidence && stageB.evidence.binding ? stageB.evidence.binding.generationId : null,
    identity: stageB && stageB.evidence ? stageB.evidence.identity : null, process: {stageA: procA || null, stageB: procB || null},
    boot: {before: {bootId: before.bootId, bootCount: before.bootCount, uptime: before.uptime}, after: {bootId: after.bootId, bootCount: after.bootCount, uptime: after.uptime}}};
}

function conclusionB(ev, coord, obs) {
  if (coord.unsafe.length) return {status: 'failed', reason: 'a database connection without a preceding coordinator permit'};
  if (obs.status !== 'confirmed') return {status: 'not_demonstrated', reason: 'observation ' + obs.status + (obs.reasons.length ? ': ' + obs.reasons.join('; ') : '')};
  const procB = ev.b && (ev.b.cases || []).find(entry => entry.name === 'runtime');
  const pidB = procB && procB.evidence && procB.evidence.process ? Number(procB.evidence.process.pid) : null;
  if (pidB !== null && obs.receiverPids.includes(pidB)) {
    if (coord.nativeOpenBeforeJs && coord.permitBeforeNativeOpen) return {status: 'confirmed', reason: 'receiver ran after BOOT_COMPLETED in the stage B process and opened through the coordinator before JS'};
    return {status: 'not_demonstrated', reason: 'receiver ran in the stage B process but its coordinated open is not in that process events'};
  }
  return {status: 'not_demonstrated', reason: 'receiver observed in another process; its coordinated open is not observable from the stage B events'};
}

function verdict(dir) {
  const ev = readEvidence(dir);
  const coord = coordinator(ev.b);
  const obs = observation(ev);
  const A = conclusionA(ev, coord);
  const B = conclusionB(ev, coord, obs);
  return {tool: 'verify-reboot-r10-api35-v2.cjs', conclusionA: A, conclusionB: B,
    observation: {status: obs.status, declared: obs.declared, reasons: obs.reasons, freshLines: obs.fresh.length, staleLinesIgnored: obs.stale, receiverPids: obs.receiverPids},
    coordinator: coord, approved: A.status === 'approved' && B.status !== 'failed'};
}

module.exports = {verdict, observation, coordinator, conclusionA, conclusionB, readEvidence, lineEpoch, linePid, OBSERVATION_STATUS};
if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) throw Error('Usage: verify-reboot-r10-api35-v2.cjs <evidence dir>');
  const out = path.join(dir, 'verdict-v2.json');
  if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite');
  const result = verdict(dir);
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
  if (!result.approved) process.exitCode = 1;
}
