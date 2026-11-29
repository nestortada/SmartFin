'use strict';
// Integrity r1 attempt 7: final consolidation (reads evidence only; writes one new summary, never overwriting).
// Coverage matrix by platform, group, campaign and APK:
// - API 24: attempt 6 APK (docs/.../android/attempt6/api24) for every group except 14 targeted campaigns, which attempt 6 did not
//   repeat on API 24 (run-all-integrity-r1-attempt6.ps1, part targeted-rest) and are credited to the attempt 3 APK (attempt3/api24):
//   healthy, 4 damaged, hot-journal pair, WAL healthy/damaged, concurrent x2, generation, lost, readonly. Lock verdict attempt6/api24.
// - API 35 targeted, performance, C3A hot-journal pair and 29 C3A: attempt 6 APK (attempt6/api35), lock verdict attempt6/api35.
// - API 35, the 32 1a.4B regressions: attempt 7 APK only (attempt7/api35), plus the phase1a3b-flows verdict. The attempt 6 API 35
//   1a.4B runs (attempt6/api35 first 18, api35-resume1) stay evidence of attempt 6 and are NOT counted here.
// Every counted campaign must have passed on its expected API with the APK and attestation of its group; each campaign counted once.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const base = path.resolve(__dirname, '../../../../docs/validacion-integridad-migraciones/android').split(path.sep).join('/') + '/';
// v1 (consolidation-attempt7.json) is kept: it was written before API 24 targeted credits were mapped to attempt 3 (approved: false).
const out = base + 'attempt7/consolidation-attempt7-v2.json';
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(out)) throw Error('Consolidation exists; do not overwrite: ' + out);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const APK = {attempt3: json(base + 'attempt3/authorization/apk-identity.json'), attempt6: json(base + 'attempt6/authorization/apk-identity.json'), attempt7: json(base + 'attempt7/authorization/apk-identity.json')};
if (APK.attempt3.sha256 !== 'c7913e8f97fd9ebbd8470b0fbefdcb3a7ef9e16df7f82934f8b1612e2eb10a9e' || APK.attempt3.attestationSha256 !== 'f31d2527a9c0f17f3746df1ea926b631619f86bb33647e8b9fe6d1e04f929e53')
  throw Error('Attempt 3 identity record changed');
if (APK.attempt6.sha256 !== '6fe5f9045cbdb2b1e560cf132d9beb5b90893416fa752148b7708758b8d9557f' || APK.attempt6.attestationSha256 !== '7409e3548660f0c6e843c2eec6323606c07d975ebabf31b031927a0c2778c87f')
  throw Error('Attempt 6 identity record changed');
if (APK.attempt7.sha256 === APK.attempt6.sha256 || APK.attempt7.attestationSha256 === APK.attempt6.attestationSha256) throw Error('Attempt 7 must be a new identity');
const REGRESSIONS = ['phase1a4b-register', 'phase1a4b-reversal', 'phase1a4b-guards', 'phase1a4b-idempotency', 'phase1a4b-atomicity', 'phase1a4b-unknown',
  'phase1a4b-unknown-restart', 'phase1a4a-creation', 'phase1a4a-lifecycle', 'phase1a4a-compatibility', 'phase1a4a-invariants', 'phase1a4a-atomicity',
  'phase1a4a-unknown', 'phase1a4a-unknown-restart', 'phase1a3b-upgrade', 'phase1a3b-startup-seed', 'phase1a3b-startup-upgrade', 'phase1a3b-upgrade-restart',
  'phase1a3b-migration-atomicity', 'phase1a3b-integrity', 'phase1a3b-flows', 'phase1a3a-identity', 'phase1a3a-atomicity', 'phase1a3a-unknown',
  'phase1a3a-unknown-restart', 'phase6b3-atomicity', 'phase1a2-atomicity-historical', 'phase1a2-statements', 'phase6b3-probes', 'phase6b3-unknown',
  'phase6b3-unknown-restart', 'phase6a-precision'];
const C3A = ['phasec3a-native', 'phasec3a-js-fresh', 'phasec3a-js-adopt-stage', 'phasec3a-js-adopt-verify', 'phasec3a-js-adopt-wal-stage', 'phasec3a-js-adopt-wal-verify',
  'phasec3a-js-adopt-same-process', 'phasec3a-js-adopt-same-process-restart', 'phasec3a-refused-journal', 'phasec3a-refused-corrupt', 'phasec3a-refused-unsupported',
  'phasec3a-refused-incomplete', 'phasec3a-refused-unrecognized', 'phasec3a-refused-lost', 'phasec3a-refused-identity', 'phasec3a-refused-pointer',
  'phasec3a-refused-legacy-empty', 'phasec3a-refused-legacy-invalid', 'phasec3a-refused-legacy-foreign', 'phasec3a-refused-registered-empty',
  'phasec3a-refused-registered-foreign', 'phasec3a-driver-open-existing', 'phasec3a-driver-open-corrupt', 'phasec3a-stale', 'phasec3a-capture',
  'phasec3a-init-interrupted', 'phasec3a-init-resume', 'phasec3a-restart-stage', 'phasec3a-restart-verify'];
const HOTJOURNAL = ['phasec3a-hotjournal-stage', 'phasec3a-hotjournal-verify'];
const TARGETED = ['phaseint-healthy', 'phaseint-damaged-index-pending', 'phaseint-damaged-index-current', 'phaseint-damaged-table-pending', 'phaseint-damaged-table-current',
  'phaseint-hotjournal-stage', 'phaseint-hotjournal-verify', 'phaseint-wal-healthy', 'phaseint-wal-damaged', 'phaseint-concurrent', 'phaseint-concurrent-damaged',
  'phaseint-generation', 'phaseint-lost', 'phaseint-readonly', 'phaseint-lock', 'phaseint-quarantine-stage', 'phaseint-quarantine-recovery', 'phaseint-iofault',
  'phaseint-migration-interrupted', 'phaseint-migration-resume'];
const PERF = [1000, 10000, 100000].flatMap(n => ['phaseint-perf-' + n + '-stage', ...[1, 2, 3].map(k => 'phaseint-perf-' + n + '-cold-' + k)]);
const problems = [];
function campaign(folder, name, api, apk) {
  const dir = base + folder + '/' + name;
  if (!fs.existsSync(dir + '/result.json')) { problems.push(folder + '/' + name + ': no runner result.json'); return null; }
  const result = json(dir + '/result.json');
  const env = json(dir + '/environment.json');
  const attestation = sha(dir + '/source-fingerprints.json');
  const ok = result.campaign === name && result.passed === true && result.cases.every(c => c.passed) && Number(result.config.api) === api && Number(env.api) === api &&
    env.apkSha256 === APK[apk].sha256 && attestation === APK[apk].attestationSha256;
  if (!ok) problems.push(folder + '/' + name + ': ' + JSON.stringify({passed: result.passed, api: result.config.api, apk: env.apkSha256, attestation}));
  return {campaign: name, folder, apk, apkSha256: env.apkSha256, cases: result.cases.length, ok};
}
function platform(api, sources) {
  const groups = Object.fromEntries(Object.entries({targeted: TARGETED, performance: PERF, c3aHotJournalPair: HOTJOURNAL, c3a: C3A, regressions1a4b: REGRESSIONS})
    .map(([group, list]) => [group, list.map(name => { const s = (sources[group].perCampaign || {})[name] || sources[group]; return campaign(s.folder, name, api, s.apk); })]));
  const all = Object.values(groups).flat().filter(Boolean);
  const names = all.map(c => c.campaign);
  if (new Set(names).size !== names.length) problems.push('API ' + api + ': a campaign is counted twice');
  const lock = json(base + 'attempt6/api' + api + '/phaseint-lock-verdict.json');
  return {api, groups: Object.fromEntries(Object.entries(groups).map(([group, list]) => [group, {apk: [...new Set(list.filter(Boolean).map(c => c.apk))].join('+'),
    apkSha256: [...new Set(list.filter(Boolean).map(c => APK[c.apk].sha256))], folder: [...new Set(list.filter(Boolean).map(c => c.folder))].join('+'), campaigns: list.filter(Boolean).length, passed: list.filter(c => c && c.ok).length, cases: list.filter(Boolean).reduce((s, c) => s + c.cases, 0)}])),
    uniqueCampaigns: new Set(names).size, totalCases: all.reduce((s, c) => s + c.cases, 0),
    lockVerdict: {apk: 'attempt6', approved: lock.approved, conditions: lock.conditions}, matrix: all.map(({campaign: c, folder, apk, cases, ok}) => ({campaign: c, folder, apk, cases, ok}))};
}
const a6 = folder => ({folder, apk: 'attempt6'});
const A3_TARGETED = ['phaseint-healthy', 'phaseint-damaged-index-pending', 'phaseint-damaged-index-current', 'phaseint-damaged-table-pending', 'phaseint-damaged-table-current',
  'phaseint-hotjournal-stage', 'phaseint-hotjournal-verify', 'phaseint-wal-healthy', 'phaseint-wal-damaged', 'phaseint-concurrent', 'phaseint-concurrent-damaged',
  'phaseint-generation', 'phaseint-lost', 'phaseint-readonly'];
const api24 = platform(24, {targeted: {...a6('attempt6/api24'), perCampaign: Object.fromEntries(A3_TARGETED.map(name => [name, {folder: 'attempt3/api24', apk: 'attempt3'}]))}, performance: a6('attempt6/api24'), c3aHotJournalPair: a6('attempt6/api24'), c3a: a6('attempt6/api24'), regressions1a4b: a6('attempt6/api24')});
const api35 = platform(35, {targeted: a6('attempt6/api35'), performance: a6('attempt6/api35'), c3aHotJournalPair: a6('attempt6/api35'), c3a: a6('attempt6/api35'),
  regressions1a4b: {folder: 'attempt7/api35', apk: 'attempt7'}});
const flowsVerdict = json(base + 'attempt7/api35/phase1a3b-flows-verdict.json');
if (!flowsVerdict.approved || flowsVerdict.apk !== APK.attempt7.sha256) problems.push('phase1a3b-flows verdict not approved on the attempt 7 APK');
for (const p of [api24, api35]) for (const [group, g] of Object.entries(p.groups)) if (g.passed !== g.campaigns) problems.push('API ' + p.api + ' ' + group + ': ' + g.passed + '/' + g.campaigns);
const regressionCases = api35.groups.regressions1a4b.cases;
const record = {apks: {attempt3: {sha256: APK.attempt3.sha256, attestation: APK.attempt3.attestationSha256, credits: ['API 24: 14 targeted campaigns (' + A3_TARGETED.join(', ') + ')']},
  attempt6: {sha256: APK.attempt6.sha256, attestation: APK.attempt6.attestationSha256, credits: ['API 24: lock, quarantine pair, iofault, interrupted/resumed migration, performance, C3A pair, 29 C3A, 32 1a.4B', 'API 35: targeted (incl. lock verdict and recovery pair), performance, C3A hot-journal pair, 29 C3A']},
  attempt7: {sha256: APK.attempt7.sha256, attestation: APK.attempt7.attestationSha256, credits: ['API 35: the 32 1a.4B regressions (phase1a3b-flows targeted run first)']}},
  api24, api35, phase1a3bFlowsVerdict: {approved: flowsVerdict.approved, conditions: Object.fromEntries(Object.entries(flowsVerdict.conditions).map(([k, v]) => [k, v.ok]))},
  attempt6Api35RegressionsCounted: false, api35RegressionCasesAttempt7: regressionCases, problems,
  approved: problems.length === 0 && api24.lockVerdict.approved === true && api35.lockVerdict.approved === true && flowsVerdict.approved === true, at: new Date().toISOString()};
fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n', {flag: 'wx'});
const brief = p => ({unique: p.uniqueCampaigns, cases: p.totalCases, lock: p.lockVerdict.approved, groups: Object.fromEntries(Object.entries(p.groups).map(([k, g]) => [k, `${g.passed}/${g.campaigns} campaigns, ${g.cases} cases, APK ${g.apk}`]))});
console.log(JSON.stringify({approved: record.approved, problems, api24: brief(api24), api35: brief(api35), flows: record.phase1a3bFlowsVerdict}, null, 1));
if (!record.approved) process.exit(1);
