'use strict';
// Integrity r1 attempt 7: negative self-test of the compilation gate (owner authorization, section 6: "Comprobar que prepare no
// permite compilar si los archivos revisados cambian después de aprobar la puerta"). Runs prepare with --gate-check-only:
// 1. against the real record: must pass;
// 2. against copies of the record (under the OS temporary directory) in which one reviewed file is recorded with another hash,
//    i.e. exactly what prepare sees when that file changes after the gate (one copy per reviewed file group): must refuse;
// 3. against a copy lacking a required gated file, a copy with passed=false and a copy of another attempt: must refuse.
// No reviewed file is modified. Prints a summary; exits non-zero if any expectation fails.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const checkout = path.resolve(__dirname, '../../../..');
const prepare = path.join(__dirname, 'prepare-android-integrity-r1-attempt7.cjs');
const real = path.join(checkout, 'docs/validacion-integridad-migraciones/android/attempt7/authorization/static-gate.json');
if (process.argv.length !== 2) throw Error('No arguments');
const record = JSON.parse(fs.readFileSync(real, 'utf8'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-gate-selftest-'));
const runPrepare = file => spawnSync(process.execPath, [prepare, '--gate-check-only', ...(file ? [file] : [])], {cwd: checkout, encoding: 'utf8'});
const results = [];
const expect = (label, file, shouldPass, pattern) => {
  const r = runPrepare(file);
  const output = (r.stdout + r.stderr).trim();
  const ok = shouldPass ? r.status === 0 && /GATE CHECK PASSED/.test(output) : r.status !== 0 && pattern.test(output);
  results.push({label, ok, exit: r.status, message: (output.split(/\r?\n/).find(line => /Error|PASSED/.test(line)) || '').slice(0, 300)});
};
const variant = (name, change) => {
  const copy = JSON.parse(JSON.stringify(record));
  change(copy);
  const file = path.join(dir, name + '.json');
  fs.writeFileSync(file, JSON.stringify(copy));
  return file;
};
expect('real record', null, true);
for (const name of ['scripts/phase1a4b/phase1a3bProbes.ts', '__tests__/phase1a4bSqliteErrorClassificationR5.test.ts', 'scripts/integrity/r1/attempt6/phaseIntegrityHarness.js',
  'src/database/sqliteDatabase.ts', 'scripts/integrity/r1/attempt7/run-android-integrity-r1-attempt7.ps1'])
  expect('changed after the gate: ' + name, variant('changed-' + path.basename(name), copy => { copy.gatedFiles[name] = '0'.repeat(64); }), false,
    new RegExp('Gated files changed after the static gate: .*' + name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
expect('required gated file missing', variant('missing', copy => { delete copy.gatedFiles['scripts/phase1a4b/phase1a3bProbes.ts']; }), false, /lacks gated files/);
expect('record not passed', variant('notpassed', copy => { copy.passed = false; }), false, /not an attempt 7 pass/);
expect('record of another attempt', variant('attempt6', copy => { copy.attempt = 6; }), false, /not an attempt 7 pass/);
expect('substitute record outside the temporary directory', path.join(checkout, 'package.json'), false, /must be under the OS temporary directory/);
fs.rmSync(dir, {recursive: true, force: true});
console.log(JSON.stringify(results, null, 1));
const failed = results.filter(r => !r.ok);
console.log(failed.length ? 'GATE SELF-TEST FAILED' : 'GATE SELF-TEST PASSED: ' + results.length + ' expectations');
process.exit(failed.length ? 1 : 0);
