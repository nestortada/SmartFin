'use strict';
// C3A r10 (derived from check-coverage-c3a-r8.cjs by exact substitution): same manifest and rules; the adoption verdicts are
// written by verify-twostage-r10.cjs (r8 verdict plus the stage A android_metadata record).
// C3A r8 (derived from check-coverage-c3a-r8.cjs): same manifest and rules; additionally the two adoption pairs must carry, in
// their host verdict (verify-twostage-r8.cjs), an approved adoption scenario ('js' or 'native-early') over the 43 tables.
// C3A r7: passive coverage check of one device run (reads evidence only; no adb, Gradle or runner).
//   node check-coverage-c3a-r8.cjs <24|35> c3a   gate after the 29 C3A campaigns (run-all stops before the regressions if
//                                               it is not approved); writes android/api<N>-c3a-coverage.json
//   node check-coverage-c3a-r8.cjs <24|35> all   final check: the 29 C3A campaigns and the 32 financial regressions;
//                                               writes android/api<N>-coverage.json
// Never overwrites; exits 1 on any shortfall. A campaign that is missing, did not pass, reports another campaign, lacks a
// record of the manifest or carries an extra one is never approved (an incomplete campaign is a failure, not a pass).
// C3A: every campaign with exactly its expected records, the 7 native matrices with their 113 Kotlin cases, the three
// two-process verdicts approved by the host, and com.smartfin unchanged in every campaign.
// Regressions: CASES and POINTS are copied verbatim from scripts/phase1a4b/r5/check-coverage-r5.cjs (a test compares them):
// 32 campaigns, 568 cases, 356 failure points (rolledBack, exact state restored, next owner confirmed), 0 differences.
const fs = require('node:fs'), path = require('node:path');

const R = ['isolation', 'runtime'];
const C3A_RECORDS = {
  'phasec3a-native': [...R, 'resolverMatrix', 'confirmationMatrix', 'verifyOpenedMatrix', 'classificationMatrix', 'identityMatrix', 'concurrencyMatrix', 'nativeOpenersMatrix'],
  'phasec3a-js-fresh': [...R, 'fresh-installation-through-js'],
  'phasec3a-js-adopt-stage': [...R, 'legacy-installation-stage'],
  'phasec3a-js-adopt-verify': [...R, 'legacy-installation-adopted-in-new-process'],
  'phasec3a-js-adopt-wal-stage': [...R, 'legacy-installation-stage'],
  'phasec3a-js-adopt-wal-verify': [...R, 'legacy-installation-adopted-in-new-process'],
  'phasec3a-js-adopt-same-process': [...R, 'same-process-generation-change-refused'],
  'phasec3a-js-adopt-same-process-restart': [...R, 'same-process-refusal-after-real-restart'],
  ...Object.fromEntries(['journal', 'corrupt', 'unsupported', 'incomplete', 'unrecognized', 'lost', 'identity', 'pointer', 'legacy-empty',
    'legacy-invalid', 'legacy-foreign', 'registered-empty', 'registered-foreign'].map(kind => ['phasec3a-refused-' + kind, [...R, 'refused-' + kind]])),
  'phasec3a-driver-open-existing': [...R, 'driver-reports-only-generic-open-failure', 'registered-database-lost-between-resolution-and-open'],
  'phasec3a-driver-open-corrupt': [...R, 'registered-database-corrupted-between-resolution-and-open-is-not-lost'],
  'phasec3a-stale': [...R, 'obsolete-generation-cannot-read-write-or-reopen'],
  'phasec3a-capture': [...R, 'capture-copies-described-generation'],
  'phasec3a-init-interrupted': [...R, 'initialization-interrupted'],
  'phasec3a-init-resume': [...R, 'initialization-resumes-same-generation'],
  'phasec3a-restart-stage': [...R, 'restart-stage'],
  'phasec3a-restart-verify': [...R, 'process-restart-same-generation'],
};
const NATIVE_MATRICES = {resolverMatrix: 65, confirmationMatrix: 4, verifyOpenedMatrix: 6, classificationMatrix: 14, identityMatrix: 9,
  concurrencyMatrix: 2, nativeOpenersMatrix: 13};
const TWO_STAGE = {'adopt-twostage': 'adopt', 'adopt-wal-twostage': 'adopt-wal', 'same-process-twostage': 'same-process'};
// C3A r8: pairs whose verdict must state how the adoption happened.
const ADOPTION_PAIRS = ['adopt', 'adopt-wal'];
const ADOPTION_SCENARIOS = ['js', 'native-early'];

// Verbatim from scripts/phase1a4b/r5/check-coverage-r5.cjs.
const CASES = {
  'phase1a4b-register': 9, 'phase1a4b-reversal': 13, 'phase1a4b-guards': 15, 'phase1a4b-idempotency': 4, 'phase1a4b-atomicity': 165,
  'phase1a4b-unknown': 3, 'phase1a4b-unknown-restart': 4,
  'phase1a4a-creation': 14, 'phase1a4a-lifecycle': 4, 'phase1a4a-compatibility': 4, 'phase1a4a-invariants': 4, 'phase1a4a-atomicity': 33,
  'phase1a4a-unknown': 3, 'phase1a4a-unknown-restart': 4,
  'phase1a3b-upgrade': 4, 'phase1a3b-startup-seed': 4, 'phase1a3b-startup-upgrade': 4, 'phase1a3b-upgrade-restart': 4,
  'phase1a3b-migration-atomicity': 33, 'phase1a3b-integrity': 13, 'phase1a3b-flows': 4,
  'phase1a3a-identity': 11, 'phase1a3a-atomicity': 37, 'phase1a3a-unknown': 3, 'phase1a3a-unknown-restart': 4,
  'phase6b3-atomicity': 66, 'phase1a2-atomicity-historical': 53, 'phase1a2-statements': 13, 'phase6b3-probes': 12,
  'phase6b3-unknown': 3, 'phase6b3-unknown-restart': 3, 'phase6a-precision': 18,
};
const POINTS = {'phase1a4b-atomicity': 158, 'phase1a4a-atomicity': 28, 'phase1a3b-migration-atomicity': 30, 'phase1a3a-atomicity': 32,
  'phase6b3-atomicity': 60, 'phase1a2-atomicity-historical': 48};
const sum = values => values.reduce((a, b) => a + b, 0);
if (sum(Object.values(CASES)) !== 568 || sum(Object.values(POINTS)) !== 356 || Object.keys(CASES).length !== 32) throw Error('Expected table inconsistent');
if (Object.keys(C3A_RECORDS).length !== 29 || sum(Object.values(NATIVE_MATRICES)) !== 113) throw Error('C3A manifest inconsistent');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));

/** Pure check of an evidence directory android/api<N>; scope 'c3a' or 'all'. */
function check(dir, api, scope) {
  const problems = [];
  const c3a = {};
  const production = (campaign) => {
    const file = path.join(dir, campaign, 'production-package-unchanged.json');
    if (!fs.existsSync(file)) { problems.push(campaign + ': com.smartfin evidence missing'); return; }
    if (readJson(file).unchanged !== true) problems.push(campaign + ': com.smartfin metadata changed');
  };
  for (const [campaign, records] of Object.entries(C3A_RECORDS)) {
    const file = path.join(dir, campaign, 'result.json');
    if (!fs.existsSync(file)) { problems.push(campaign + ': not executed'); continue; }
    const report = readJson(file);
    const names = (report.cases || []).map(item => item.name);
    if (report.campaign !== campaign || report.passed !== true) problems.push(campaign + ': not passed' + (report.failure ? ' (' + report.failure + ')' : ''));
    if (report.config && report.config.api !== Number(api)) problems.push(campaign + ': api ' + report.config.api);
    if (JSON.stringify(names) !== JSON.stringify(records)) problems.push(`${campaign}: records ${JSON.stringify(names)}, expected ${JSON.stringify(records)}`);
    const failed = (report.cases || []).filter(item => item.passed !== true).map(item => item.name);
    if (failed.length) problems.push(campaign + ': failed records ' + failed.join(', '));
    if (campaign === 'phasec3a-native') for (const [matrix, count] of Object.entries(NATIVE_MATRICES)) {
      const item = (report.cases || []).find(entry => entry.name === matrix);
      const cases = item && item.evidence && item.evidence.cases;
      if (!Array.isArray(cases) || cases.length !== count || !cases.every(entry => entry.passed === true) || item.evidence.passed !== true)
        problems.push(`phasec3a-native: ${matrix} not ${count}/${count}`);
    }
    production(campaign);
    c3a[campaign] = {records: names.length, passed: names.length - failed.length};
  }
  const twoStage = {};
  const adoptionScenarios = {};
  for (const [folder, pair] of Object.entries(TWO_STAGE)) {
    const file = path.join(dir, folder, 'verdict.json');
    if (!fs.existsSync(file)) { problems.push(folder + ': host verdict missing'); continue; }
    const verdict = readJson(file);
    if (verdict.pair !== pair || verdict.approved !== true || (verdict.failures || []).length) problems.push(folder + ': host verdict not approved');
    if (ADOPTION_PAIRS.includes(pair)) {
      const adoption = verdict.adoption;
      if (!adoption || !ADOPTION_SCENARIOS.includes(adoption.scenario) || adoption.tables !== 43 || !/^[0-9a-f]{64}$/.test(String(adoption.financialFingerprintSha256)))
        problems.push(folder + ': adoption scenario not established by the host verdict');
      else if (adoption.scenario === 'native-early' && !(adoption.trace && adoption.trace.component)) problems.push(folder + ': early native adoption without trace');
      else adoptionScenarios[folder] = adoption.scenario;
    }
    twoStage[folder] = verdict.approved === true;
  }
  const result = {api: Number(api), scope, c3aCampaigns: `${Object.values(c3a).filter(c => c.records === c.passed && c.records > 0).length}/29`,
    nativeKotlinCases: '113 expected', twoStageApproved: twoStage, adoptionScenarios, perC3ACampaign: c3a};
  if (scope === 'all') {
    const campaigns = {};
    let fields = 0, differences = 0;
    for (const [campaign, cases] of Object.entries(CASES)) {
      const file = path.join(dir, campaign, 'result.json');
      if (!fs.existsSync(file)) { problems.push(campaign + ': not executed'); continue; }
      const report = readJson(file);
      const failed = report.cases.filter(item => item.passed !== true).map(item => item.name);
      const points = report.cases.filter(item => /rollback|\((before|after)\)$/.test(item.name));
      const pointEvidence = points.map(item => item.evidence && item.evidence.android ? item.evidence.android : item.evidence);
      const badPoints = points.filter((item, i) => item.passed !== true || (pointEvidence[i] && pointEvidence[i].status !== undefined &&
        (pointEvidence[i].status !== 'rolledBack' || pointEvidence[i].exactStateRestored !== true || pointEvidence[i].nextOwnerConfirmed !== true)));
      const summary = report.cases.find(item => item.name === 'equivalence-summary');
      if (summary) { fields += summary.evidence.fieldsCompared; differences += summary.evidence.differences; }
      if (report.campaign !== campaign || report.passed !== true) problems.push(campaign + ': not passed');
      if (report.config.api !== Number(api)) problems.push(campaign + ': api ' + report.config.api);
      if (report.cases.length !== cases) problems.push(`${campaign}: ${report.cases.length} cases, expected ${cases}`);
      if (failed.length) problems.push(campaign + ': failed cases ' + failed.join(', '));
      if (points.length !== (POINTS[campaign] ?? 0)) problems.push(`${campaign}: ${points.length} failure points, expected ${POINTS[campaign] ?? 0}`);
      if (badPoints.length) problems.push(campaign + ': points not confirmed ' + badPoints.map(item => item.name).join(', '));
      if (summary && summary.evidence.differences !== 0) problems.push(campaign + ': differences against Node');
      production(campaign);
      campaigns[campaign] = {cases: report.cases.length, passed: report.cases.length - failed.length, points: points.length};
    }
    const executed = Object.values(campaigns);
    Object.assign(result, {regressionCampaigns: `${executed.length}/32`, cases: `${sum(executed.map(c => c.passed))}/568`,
      points: `${sum(executed.map(c => c.points))}/356`, fieldsCompared: fields, differences, perRegressionCampaign: campaigns});
  }
  return {...result, approved: problems.length === 0, problems};
}

module.exports = {check, C3A_RECORDS, NATIVE_MATRICES, TWO_STAGE, CASES, POINTS, ADOPTION_PAIRS, ADOPTION_SCENARIOS};
if (require.main === module) {
  const [api, scope] = process.argv.slice(2);
  if (process.argv.length !== 4 || !['24', '35'].includes(api) || !['c3a', 'all'].includes(scope)) throw Error('Use: check-coverage-c3a-r10.cjs 24|35 c3a|all');
  const root = path.resolve(__dirname, '../..');
  const dir = path.join(root, 'docs/validacion-resolvedor-c3a-r10/android/api' + api);
  const output = path.join(root, `docs/validacion-resolvedor-c3a-r10/android/api${api}${scope === 'c3a' ? '-c3a' : ''}-coverage.json`);
  if (fs.existsSync(output)) throw Error('Coverage already recorded; do not overwrite');
  const result = check(dir, api, scope);
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify({...result, perC3ACampaign: undefined, perRegressionCampaign: undefined}));
  if (!result.approved) process.exitCode = 1;
}
