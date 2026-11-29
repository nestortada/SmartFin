'use strict';
// Integrity before migrations, closing verification (closing authorization, section 6). Independent of the consolidator: it
// discovers campaigns by walking the evidence folders (every folder with a runner result.json), applies its own selection rule
// and compares the result with consolidation-attempt7-v2.json campaign by campaign. Writes a NEW record,
// docs/validacion-integridad-migraciones/android/attempt7/final-verification.json (never overwrites; historical gate records are
// only read). Selection rule: API 35 1a.4B regressions only from attempt7/api35; every other API 35 campaign from attempt6/api35;
// API 24 from attempt6/api24, and from attempt3/api24 only for phaseint- campaigns absent from attempt6/api24. Folders that
// are not campaigns (two-stage summaries, post-stop folders, the interrupted run) have no runner result.json and are not counted.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const checkout = path.resolve(__dirname, '../../../..');
const base = path.join(checkout, 'docs/validacion-integridad-migraciones/android').split(path.sep).join('/') + '/';
const out = base + 'attempt7/final-verification.json';
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(out)) throw Error('Final verification exists; do not overwrite: ' + out);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const checks = {};
const check = (name, ok, detail) => { checks[name] = {ok: !!ok, detail}; console.log((ok ? 'PASS ' : 'FAIL ') + name + ' ' + JSON.stringify(detail).slice(0, 400)); };
const identity = Object.fromEntries(['attempt3', 'attempt6', 'attempt7'].map(a => [a, json(base + a + '/authorization/apk-identity.json')]));
const campaignsIn = folder => fs.readdirSync(base + folder, {withFileTypes: true}).filter(e => e.isDirectory() && fs.existsSync(base + folder + '/' + e.name + '/result.json')).map(e => e.name);
const is1a4b = name => /^phase(1a|6a|6b3)/.test(name);
const select = {
  24: [...campaignsIn('attempt6/api24').map(name => [name, 'attempt6']), ...campaignsIn('attempt3/api24').filter(name => name.startsWith('phaseint-') && !campaignsIn('attempt6/api24').includes(name)).map(name => [name, 'attempt3'])],
  35: [...campaignsIn('attempt6/api35').filter(name => !is1a4b(name)).map(name => [name, 'attempt6']), ...campaignsIn('attempt7/api35').map(name => [name, 'attempt7'])],
};
const v2 = json(base + 'attempt7/consolidation-attempt7-v2.json');
const summary = {};
for (const api of [24, 35]) {
  const rows = select[api].map(([name, attempt]) => {
    const dir = base + attempt + '/api' + api + '/' + name + '/';
    const result = json(dir + 'result.json'), env = json(dir + 'environment.json');
    return {campaign: name, apk: attempt, cases: result.cases.length, passed: result.passed === true && result.cases.length > 0 && result.cases.every(c => c.passed),
      api: Number(result.config.api) === api && Number(env.api) === api, apkMatches: env.apkSha256 === identity[attempt].sha256,
      attestationMatches: sha(dir + 'source-fingerprints.json') === identity[attempt].attestationSha256};
  });
  const names = rows.map(r => r.campaign);
  const regressions = rows.filter(r => is1a4b(r.campaign));
  summary[api] = {campaigns: rows.length, unique: new Set(names).size, cases: rows.reduce((s, r) => s + r.cases, 0), regressions: regressions.length,
    regressionCases: regressions.reduce((s, r) => s + r.cases, 0), byApk: rows.reduce((m, r) => ({...m, [r.apk]: (m[r.apk] || 0) + 1}), {})};
  check(`API ${api}: 95 campaigns and 808 cases, no duplicates`, rows.length === 95 && new Set(names).size === 95 && summary[api].cases === 808, summary[api]);
  check(`API ${api}: 32 1a.4B regressions, 568 cases`, regressions.length === 32 && summary[api].regressionCases === 568, {regressions: regressions.length, cases: summary[api].regressionCases});
  check(`API ${api}: every campaign passed, on its API, with the APK and attestation of its attempt`, rows.every(r => r.passed && r.api && r.apkMatches && r.attestationMatches),
    rows.filter(r => !(r.passed && r.api && r.apkMatches && r.attestationMatches)));
  const v2Rows = v2['api' + api].matrix.map(m => m.campaign + '|' + m.apk + '|' + m.cases).sort();
  check(`API ${api}: identical to consolidation v2 campaign by campaign (name, APK, cases)`, JSON.stringify(rows.map(r => r.campaign + '|' + r.apk + '|' + r.cases).sort()) === JSON.stringify(v2Rows),
    {independent: rows.length, v2: v2Rows.length});
}
check('total: 190 campaigns and 1,616 cases', summary[24].campaigns + summary[35].campaigns === 190 && summary[24].cases + summary[35].cases === 1616,
  {campaigns: summary[24].campaigns + summary[35].campaigns, cases: summary[24].cases + summary[35].cases});
const v1 = json(base + 'attempt7/consolidation-attempt7.json');
for (const api of [24, 35]) {
  const lock = json(base + 'attempt6/api' + api + '/phaseint-lock-verdict.json');
  check(`API ${api}: phaseint-lock joint verdict approved (attempt 6 APK)`, lock.approved === true && Number(lock.api) === api && lock.apk && lock.apk.sha256 === identity.attempt6.sha256 &&
    lock.apk.attestationSha256 === identity.attempt6.attestationSha256 && Object.values(lock.conditions).length > 0 &&
    Object.values(lock.conditions).every(c => c === true || (c && c.ok === true)), {conditions: Object.keys(lock.conditions)});
}
const flows = json(base + 'attempt7/api35/phase1a3b-flows-verdict.json');
check('phase1a3b-flows verdict approved on the attempt 7 APK and attestation, every condition true', flows.approved === true && flows.apk === identity.attempt7.sha256 &&
  flows.attestation === identity.attempt7.attestationSha256 && Object.values(flows.conditions).every(c => c.ok === true), {conditions: Object.keys(flows.conditions)});
check('consolidation v1 kept with approved: false; v2 approved', v1.approved === false && v2.approved === true, {v1: v1.approved, v2: v2.approved});

// Production identity between the APKs used (their attestations, as copied by the runner into the evidence).
const attestations = {attempt3: 'attempt3/api24/phaseint-healthy', attempt6: 'attempt6/api24/phaseint-lock', attempt7: 'attempt7/api35/phase1a3b-flows'};
const records = Object.fromEntries(Object.entries(attestations).map(([a, dir]) => [a, json(base + dir + '/source-fingerprints.json')]));
for (const [a, dir] of Object.entries(attestations)) check(`attestation copy of ${a} is its identity record's`, sha(base + dir + '/source-fingerprints.json') === identity[a].attestationSha256, {dir});
const production = key => /^(src|android|vendor)\//.test(key) && key !== 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
for (const field of ['hashes', 'originalHashes']) {
  const keys = [...new Set(Object.values(records).flatMap(r => Object.keys(r[field]).filter(production)))];
  const differing = keys.filter(k => !(records.attempt3[field][k] === records.attempt6[field][k] && records.attempt6[field][k] === records.attempt7[field][k]));
  check(`production identical across the attempt 3, 6 and 7 APKs (${field}: workspace or checkout sources)`, keys.length > 300 && differing.length === 0, {files: keys.length, differing});
}
check('sqliteDatabase.ts is 312d60a4… in the three APKs and in the checkout', ['attempt3', 'attempt6', 'attempt7'].every(a => records[a].hashes['src/database/sqliteDatabase.ts'] === '312d60a4b0e4edaf5e931a61d9592f457765d91fffa75830e6a294a4e28b0411') &&
  sha(path.join(checkout, 'src/database/sqliteDatabase.ts')) === '312d60a4b0e4edaf5e931a61d9592f457765d91fffa75830e6a294a4e28b0411', {});

// The pre-compilation gate records are historical: report, without claiming a match, which gated files changed afterwards.
for (const attempt of ['attempt6', 'attempt7']) {
  const file = base + attempt + '/authorization/static-gate.json';
  const record = json(file);
  const changed = Object.entries(record.gatedFiles).filter(([name, hash]) => !fs.existsSync(path.join(checkout, name)) || sha(path.join(checkout, name)) !== hash).map(([name]) => name);
  checks[`${attempt} gate record (historical, read only): files changed since it was written`] = {ok: true, detail: {recordSha256: sha(file), gatedFiles: Object.keys(record.gatedFiles).length, changedSince: changed}};
  console.log(`INFO ${attempt} gate record: ${changed.length} gated file(s) changed since: ${changed.join(', ')}`);
}
const approved = Object.values(checks).every(c => c.ok);
fs.writeFileSync(out, JSON.stringify({approved, summary, checks, at: new Date().toISOString()}, null, 2) + '\n', {flag: 'wx'});
console.log(approved ? 'FINAL VERIFICATION PASSED' : 'FINAL VERIFICATION FAILED');
process.exit(approved ? 0 : 1);
