'use strict';
// Integrity r1 attempt 7: verdict of the targeted phase1a3b-flows run on API 35 (owner authorization, section 8), read only from
// evidence; writes attempt7/api35/phase1a3b-flows-verdict.json (never overwrites). Points:
// 1. the version 4 database reached the expected guarded step (diagnostic line with the exact production guard statement);
// 2. the query failed because installment_allocations does not exist (the message);
// 3. the classifier recognizes the new spelling (the attempt 7 classifier gives the stable class; attempt 6's does not);
// 4. the subsequent no-changes check ran (stateUnchanged: true is only recorded after it, and the device result equals the Node
//    reference field by field, including that field);
// 5. no undue change of financial data, schema or migration versions (the no-changes check compares every table with rowids, the
//    schema, integrity_check and foreign_key_check; version 5 flows equal Node);
// 6. identity and generation of the database: see `identityAndGeneration` (what this campaign can and cannot show);
// 7. every original v4-v5-flows check passed (case passed, equal to Node, 0 differences).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const checkout = path.resolve(__dirname, '../../../..');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const at = name => path.join(checkout, name);
const base = at('docs/validacion-integridad-migraciones/android/');
const dir = base + 'attempt7/api35/phase1a3b-flows/';
const out = base + 'attempt7/api35/phase1a3b-flows-verdict.json';
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite: ' + out);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const identity = json(base + 'attempt7/authorization/apk-identity.json');
const result = json(dir + 'result.json');
const environment = json(dir + 'environment.json');
const production = json(dir + 'production-package-unchanged.json');
const STABLE = 'other: no such table: installment_allocations';
const GUARD = "SELECT 1 AS found FROM installment_allocations a\n        JOIN installment_purchases p ON p.id = a.installment_purchase_id\n        WHERE p.transaction_id = ? AND a.status = 'active' LIMIT 1;";
const AOSP = 'no such table: installment_allocations (code 1 SQLITE_ERROR): , while compiling: ' + GUARD;
const conditions = {};
const cond = (name, ok, detail) => { conditions[name] = {ok: !!ok, detail}; };

// Classifiers: the attempt 7 checkout file (pinned) and the attempt 6 baseline (pinned), helpers evaluated as in the R5 test.
const ts = require(at('node_modules/typescript'));
function classifier(file, hash) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== hash) throw Error('Unexpected classifier bytes: ' + file);
  const pick = (start, end) => { const from = text.indexOf(start); const to = text.indexOf(end, from); if (from < 0 || to < from) throw Error('anchor ' + start); return text.slice(from, to + end.length); };
  const source = [pick('const json = ', ';\n'), pick('const errorText = ', ': json(error);\n'), pick('const RAISES = ', '];\n'),
    pick('const MISSING_TABLE_STATEMENTS', "return 'other: ' + text;\n}\n")].join('').replace(/^export /gm, '');
  const js = ts.transpileModule(`function build() {\n${source}\nreturn { missingTableName, errorClass };\n}`, {compilerOptions: {target: 7}}).outputText;
  return new Function(js + '\nreturn build();')();
}
const now = classifier(at('scripts/phase1a4b/phase1a3bProbes.ts'), '6d2fb7ed87317e7653f697a19a5e89e51065e99b4824dcaf6f83b5044bda3495');
const before = classifier(base + 'attempt7/baseline/phase1a3bProbes.attempt6.ts.txt', '508a88e5dc97265eec2b488d9e47dcf5c7852736dc742ad2d18f395fafb53b26');

// Same binary and platform.
cond('sameApkAndAttestation', environment.apkSha256 === identity.sha256 && sha(dir + 'source-fingerprints.json') === identity.attestationSha256 &&
  identity.phase === 'Integrity before migrations r1 attempt 7', {apk: environment.apkSha256, attestation: sha(dir + 'source-fingerprints.json')});
cond('api35DedicatedAvd', Number(environment.api) === 35 && result.config.api === 35 && environment.serial === 'emulator-5556' && result.config.model === 'sdk_gphone64_x86_64',
  {api: environment.api, serial: environment.serial, model: result.config.model});
cond('syntheticIsolation', result.config.packageId === 'com.smartfin.snapshot5b2.tests' && /\/com\.smartfin\.snapshot5b2\.tests\/databases\/phase5b2_synthetic\.db$/.test(result.config.database) &&
  String(result.config.uid) === String(environment.uid) && production.unchanged === true, {database: result.config.database, productionUnchanged: production.unchanged});

// 1-3. The guarded step and its message.
const logcat = fs.readFileSync(dir + 'logcat.txt', 'utf8').split(/\r?\n/);
const marker = 'PHASE1A3B_V4_GUARDED_STEP_ERROR:';
const lines = logcat.filter(line => line.includes(marker));
const raw = lines.length === 1 ? JSON.parse(lines[0].slice(lines[0].indexOf(marker) + marker.length)) : null;
const attempt6Raw = json(base + 'attempt6/api35-resume1/phase1a3b-flows/result.json').failure.split(' | raw: ')[1];
cond('1 reachedGuardedStep', lines.length === 1 && typeof raw === 'string' && raw.endsWith(GUARD), {diagnosticLines: lines.length});
cond('2 failedBecauseTableMissing', raw === AOSP && raw === attempt6Raw, {message: raw, identicalToAttempt6: raw === attempt6Raw});
cond('3 classifierRecognizesNewSpelling', now.errorClass({message: raw}) === STABLE && before.errorClass({message: raw}) === 'other: ' + raw,
  {attempt7: now.errorClass({message: raw}), attempt6: before.errorClass({message: raw}).slice(0, 60) + '…'});

// 4, 5, 7. The device result equals the Node reference field by field (the harness's `same`), including version4Incompatible.
const expected = json('C:/sf-integrity-r1h-20261128/phase1a3bNodeExpected.json').flows;
const attestation = json(dir + 'source-fingerprints.json');
cond('nodeReferenceAttested', sha('C:/sf-integrity-r1h-20261128/phase1a3bNodeExpected.json') === attestation.hashes['phase1a3bNodeExpected.json'] &&
  JSON.stringify(expected.version4Incompatible) === JSON.stringify({firstGuardedStep: 'editTerms', outcome: STABLE, stateUnchanged: true}), {version4Incompatible: expected.version4Incompatible});
const cases = Object.fromEntries(result.cases.map(c => [c.name, c]));
const flows = cases['v4-v5-flows'];
const caseLine = logcat.filter(line => line.includes('PHASE1A3B_CASE:')).map(line => JSON.parse(line.slice(line.indexOf('PHASE1A3B_CASE:') + 'PHASE1A3B_CASE:'.length)));
cond('4 noChangesCheckExecuted', flows && flows.passed && flows.evidence.equalToNode === true && result.passed === true &&
  caseLine.length === 1 && caseLine[0].label === 'flows' && caseLine[0].fields === flows.evidence.fields,
  {note: 'stateUnchanged: true is set only after check(json(await fullState(database)) === before) (phase1a3bProbes.ts, runPhase1A3BFlows); the device value equals the Node reference', caseLine});
cond('5 noUndueChanges', flows && flows.evidence.equalToNode === true,
  {comparedByTheCheck: 'every table (rowid and all columns, schema_migrations included), sqlite_master schema, PRAGMA integrity_check, PRAGMA foreign_key_check', version5: 'equal to Node'});
cond('7 allOriginalChecksPassed', result.campaign === 'phase1a3b-flows' && result.passed === true && JSON.stringify(result.cases.map(c => c.name)) ===
  JSON.stringify(['isolation', 'runtime', 'v4-v5-flows', 'equivalence-summary']) && result.cases.every(c => c.passed) &&
  flows.evidence.fields === 543 && cases['equivalence-summary'].evidence.differences === 0 && cases['equivalence-summary'].evidence.fieldsCompared === 543,
  {fields: flows && flows.evidence.fields, differences: cases['equivalence-summary'] && cases['equivalence-summary'].evidence.differences});
const verdict = {campaign: 'phase1a3b-flows', apk: identity.sha256, attestation: identity.attestationSha256, conditions,
  identityAndGeneration: {observed: false, note: 'The 1a.4B harness does not record the file identity (inode) or the C3A generation of the database; it was not ' +
    'modified to do so (not authorized). Within the run the same open connection is used throughout (no reopen); content identity of the version 4 database ' +
    'before and after the failed step is proven by the no-changes check (all tables with rowids, schema, integrity and foreign keys).',
    databaseAfterSha256: result.databaseAfterSha256},
  approved: Object.values(conditions).every(c => c.ok), at: new Date().toISOString()};
fs.writeFileSync(out, JSON.stringify(verdict, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({approved: verdict.approved, conditions: Object.fromEntries(Object.entries(conditions).map(([k, v]) => [k, v.ok]))}, null, 1));
if (!verdict.approved) process.exit(1);
