'use strict';
// Integrity r1 attempt 7: MANDATORY static gate before compiling the attempt 7 APK (owner authorization of 2026-11-28, section 6).
// 1. The complete attempt 6 gate, unchanged, in --dry-run mode (syntax, ESLint no-undef/scope, stage A manifest scope rule and
//    its canary, and the 27 offline tests of the real harness). Its record is not rewritten.
// 2. Syntax of the attempt 7 scripts (Babel) and of the modified TypeScript (classifier and its tests, Babel TypeScript plugin).
// 3. ESLint no-undef (plus block-scoped-var and no-use-before-define for variables) on the attempt 7 JavaScript.
// 4. The classifier tests: __tests__/phase1a4bSqliteErrorClassificationR5.test.ts (123) and
//    __tests__/phase1a4bSqliteErrorClassification.test.ts (27), all passing, none skipped.
// 5. TypeScript (npm run typecheck), ESLint of the modified files (project configuration) and git diff --check.
// 6. The gate self-test (gate-selftest-attempt7.cjs) is run separately AFTER the record exists (it checks that prepare refuses
//    a changed file); it is not part of the record.
// Only if every step passes, docs/validacion-integridad-migraciones/android/attempt7/authorization/static-gate.json is written (never
// overwritten) with the SHA-256 of every gated file; prepare-android-integrity-r1-attempt7.cjs refuses to run without it or if any
// gated file changed afterwards.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const checkout = path.resolve(__dirname, '../../../..');
const req = name => require(path.join(checkout, 'node_modules', name));
const {Linter} = req('eslint');
const babel = req('@babel/parser');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const rel = file => path.relative(checkout, file).split(path.sep).join('/');
const out = path.join(checkout, 'docs/validacion-integridad-migraciones/android/attempt7/authorization/static-gate.json');
const dryRun = process.argv.includes('--dry-run');
if (process.argv.length > 2 + (dryRun ? 1 : 0)) throw Error('Usage: static-gate-attempt7.cjs [--dry-run]');
if (!dryRun && fs.existsSync(out)) throw Error('Static gate record exists; do not overwrite: ' + out);
const at = name => path.join(checkout, name);
const A7 = name => at('scripts/integrity/r1/attempt7/' + name);
const JS7 = ['prepare-android-integrity-r1-attempt7.cjs', 'static-gate-attempt7.cjs', 'apk-identity-integrity-r1-attempt7.cjs', 'verify-flows-attempt7.cjs',
  'consolidate-attempt7.cjs', 'gate-selftest-attempt7.cjs'].map(A7);
const PS7 = ['run-android-integrity-r1-attempt7.ps1', 'run-api35-attempt7.ps1'].map(A7);
const TS = ['scripts/phase1a4b/phase1a3bProbes.ts', '__tests__/phase1a4bSqliteErrorClassificationR5.test.ts', '__tests__/phase1a4bSqliteErrorClassification.test.ts'].map(at);
const A6_GATED = ['phaseIntegrityHarness.js', 'verify-lock-attempt6.cjs', 'prepare-android-integrity-r1-attempt6.cjs', 'apk-identity-integrity-r1-attempt6.cjs',
  'static-gate-attempt6.cjs', 'gate/fakeNative.js', 'gate/fakeSqliteDatabase.js', 'gate/fakeModules.js', 'gate/jest.gate.config.js', 'gate/stageManifest.gate.test.js',
  'run-android-integrity-r1-attempt6.ps1', 'run-twostage-integrity-r1-attempt6.ps1', 'PhaseC3AProbe.kt'].map(name => at('scripts/integrity/r1/attempt6/' + name));
const OTHER = ['docs/validacion-integridad-migraciones/android/attempt7/baseline/phase1a3bProbes.attempt6.ts.txt', 'src/database/sqliteDatabase.ts',
  'scripts/phase1a4b/derive-probes.cjs', 'docs/validacion-fase1a4b/node/results.json'].map(at);
const steps = [];
const step = (name, ok, detail) => { steps.push({name, ok: !!ok, detail}); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 2000))); };
const run = (command, argv, options = {}) => spawnSync(command, argv, {cwd: checkout, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, shell: false, ...options});

// 1. The complete attempt 6 gate (dry run).
{
  const gate6 = run(process.execPath, [at('scripts/integrity/r1/attempt6/static-gate-attempt6.cjs'), '--dry-run']);
  const lines = gate6.stdout.split(/\r?\n/).filter(Boolean);
  step('attempt 6 static gate (dry run: syntax, no-undef/scope, manifest rule and canary, 27 offline tests)',
    gate6.status === 0 && lines.includes('STATIC GATE PASSED (dry run, no record written)') && !lines.some(line => line.startsWith('FAIL ')),
    {exit: gate6.status, passes: lines.filter(line => line.startsWith('PASS ')).length, fails: lines.filter(line => line.startsWith('FAIL '))});
}

// 2. Syntax.
for (const file of JS7) {
  try { babel.parse(fs.readFileSync(file, 'utf8'), {sourceType: 'script', errorRecovery: false}); step('syntax ' + rel(file), true); }
  catch (error) { step('syntax ' + rel(file), false, String(error.message)); }
}
for (const file of TS) {
  try { babel.parse(fs.readFileSync(file, 'utf8'), {sourceType: 'module', plugins: ['typescript'], errorRecovery: false}); step('syntax (TypeScript) ' + rel(file), true); }
  catch (error) { step('syntax (TypeScript) ' + rel(file), false, String(error.message)); }
}
{
  // The file list is embedded in the command (single-quoted PowerShell literals): -Command does not bind trailing $args.
  const list = PS7.map(file => "'" + file.replace(/'/g, "''") + "'").join(',');
  const ps = run('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
    '$bad=0; foreach($f in @(' + list + ')){ $e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($f,[ref]$null,[ref]$e); if($e.Count){ $bad++; Write-Output "$f $($e[0].Message)" } }; exit $bad']);
  step('syntax (PowerShell) ' + PS7.map(rel).join(', '), ps.status === 0, {exit: ps.status, output: (ps.stdout + ps.stderr).trim()});
}

// 3. ESLint no-undef / scope on the attempt 7 JavaScript.
const linter = new Linter();
for (const file of JS7) {
  const problems = linter.verify(fs.readFileSync(file, 'utf8'), {parserOptions: {ecmaVersion: 2022, sourceType: 'script'}, env: {es2022: true, node: true},
    rules: {'no-undef': 'error', 'block-scoped-var': 'error', 'no-use-before-define': ['error', {functions: false, classes: true, variables: false}]}}, {filename: file})
    .map(m => ({line: m.line, rule: m.ruleId, message: m.message}));
  step('eslint no-undef/scope ' + rel(file), problems.length === 0, problems);
}

// 4. Classifier tests.
{
  const jest = run(process.execPath, [at('node_modules/jest/bin/jest.js'), '--runInBand', '--json', '__tests__/phase1a4bSqliteErrorClassificationR5.test.ts',
    '__tests__/phase1a4bSqliteErrorClassification.test.ts'], {env: {...process.env, TZ: 'America/Bogota'}});
  let summary = null;
  try { summary = JSON.parse(jest.stdout); } catch { summary = null; }
  const perFile = summary ? Object.fromEntries(summary.testResults.map(r => [path.basename(r.name), {passed: r.assertionResults.filter(a => a.status === 'passed').length,
    other: r.assertionResults.filter(a => a.status !== 'passed').map(a => a.status + ': ' + a.fullName)}])) : null;
  step('classifier tests (R5 123 + r4 27, all passed, none skipped)', jest.status === 0 && summary && summary.success === true && summary.numFailedTests === 0 &&
    summary.numPendingTests === 0 && summary.numTodoTests === 0 && perFile['phase1a4bSqliteErrorClassificationR5.test.ts']?.passed === 123 &&
    perFile['phase1a4bSqliteErrorClassification.test.ts']?.passed === 27, {exit: jest.status, perFile});
}

// 5. TypeScript, ESLint (project configuration) and git diff --check.
{
  const tsc = run(process.execPath, [at('node_modules/typescript/bin/tsc'), '--noEmit', '-p', '.']);
  step('TypeScript (tsc --noEmit -p .)', tsc.status === 0, {exit: tsc.status, output: (tsc.stdout + tsc.stderr).trim().slice(0, 1500)});
  const eslint = run(process.execPath, [at('node_modules/eslint/bin/eslint.js'), ...TS.slice(0, 2).map(rel)]);
  step('ESLint (project configuration) on the classifier and its R5 test', eslint.status === 0, {exit: eslint.status, output: (eslint.stdout + eslint.stderr).trim().slice(0, 1500)});
  const check = run('git', ['-C', checkout, 'diff', '--check']);
  step('git diff --check', check.status === 0 && !check.stdout.trim(), {exit: check.status, output: check.stdout.trim().slice(0, 1500)});
}

const passed = steps.every(s => s.ok);
if (!passed) { console.log('STATIC GATE FAILED: compilation is not allowed'); process.exit(1); }
if (dryRun) { console.log('STATIC GATE PASSED (dry run, no record written)'); process.exit(0); }
fs.mkdirSync(path.dirname(out), {recursive: true});
const gated = [...JS7, ...PS7, ...TS, ...A6_GATED, ...OTHER];
const record = {attempt: 7, passed: true, gatedFiles: Object.fromEntries(gated.map(file => [rel(file), sha(file)])), steps, node: process.version, at: new Date().toISOString()};
fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n', {flag: 'wx'});
console.log('STATIC GATE PASSED: ' + rel(out) + ' (' + gated.length + ' gated files)');
