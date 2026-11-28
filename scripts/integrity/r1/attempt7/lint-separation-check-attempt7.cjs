'use strict';
// Integrity r1 attempt 7 (closing authorization, section 3): proves the routine-lint exception for the attempt 5 historical
// harness is minimal and safe. Read only on the repository; temporary files only under the OS temporary directory.
// 1. `npm run lint` (eslint .) exits 0.
// 2. The historical harness, linted explicitly (--no-ignore, project configuration), still has exactly its three undefined
//    references (stateAfter, stateAfter, journalAfter at line 854); the attempt 6 static gate canary still passes (dry run).
// 3. Active harnesses stay under every check:
//    a. project ESLint on the attempt 6 harness path is not ignored, and an undefined reference injected into its text (stdin,
//       same file name) is reported as no-undef;
//    b. the attempt 6 static gate, run on an isolated mirror whose active harness has an injected undefined reference, FAILS
//       on exactly that harness's no-undef step; the same mirror without the injection passes that step (control).
// 4. The SHA-256 of the historical harness is unchanged (5670669e…).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const checkout = path.resolve(__dirname, '../../../..');
const HISTORICAL = 'scripts/integrity/r1/attempt5/phaseIntegrityHarness.js';
const HISTORICAL_SHA256 = '5670669e5f0acb89b09f29213895b717d01d65a251dcb510622032eb29dcdce1';
const ACTIVE = 'scripts/integrity/r1/attempt6/phaseIntegrityHarness.js';
const INJECTED = 'integrityGateInjectedUndefinedReference';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const eslintBin = path.join(checkout, 'node_modules/eslint/bin/eslint.js');
const run = (argv, options = {}) => spawnSync(process.execPath, argv, {cwd: checkout, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options});
if (process.argv.length !== 2) throw Error('No arguments');
const results = [];
const expect = (name, ok, detail) => { results.push({name, ok: !!ok, detail}); console.log((ok ? 'PASS ' : 'FAIL ') + name + ' ' + JSON.stringify(detail).slice(0, 600)); };
const before = sha(path.join(checkout, HISTORICAL));
expect('4a historical harness hash before', before === HISTORICAL_SHA256, {sha256: before});

// 1. Routine lint.
const lint = run([eslintBin, '.', '--format', 'json'], {timeout: 600000});
const report = JSON.parse(lint.stdout);
const errors = report.flatMap(file => file.messages.filter(m => m.severity === 2).map(m => path.relative(checkout, file.filePath) + ':' + m.line + ' ' + m.ruleId));
expect('1 eslint . exits 0 with no errors', lint.status === 0 && errors.length === 0, {exit: lint.status, errors,
  warnings: report.reduce((sum, file) => sum + file.warningCount, 0), historicalLinted: report.some(file => path.relative(checkout, file.filePath).split(path.sep).join('/') === HISTORICAL)});

// 2. Explicit lint of the historical harness, and the canary of the attempt 6 gate.
const explicit = run([eslintBin, '--no-ignore', '--format', 'json', HISTORICAL]);
const messages = JSON.parse(explicit.stdout)[0].messages.filter(m => m.severity === 2);
const found = messages.map(m => m.ruleId + ' ' + m.line + ':' + m.column + ' ' + m.message);
expect('2a explicit lint of the historical harness: exactly its three undefined references', messages.length === 3 && messages.every(m => m.ruleId === 'no-undef' && m.line === 854) &&
  JSON.stringify(messages.map(m => /'(\w+)'/.exec(m.message)[1])) === JSON.stringify(['stateAfter', 'stateAfter', 'journalAfter']), {found});
const ignored = run([eslintBin, '--format', 'json', HISTORICAL]);
const ignoredReport = JSON.parse(ignored.stdout)[0];
expect('2b routine lint ignores only that file (warning "File ignored")', ignoredReport.messages.length === 1 && /File ignored/.test(ignoredReport.messages[0].message) && ignoredReport.errorCount === 0,
  {message: ignoredReport.messages[0] && ignoredReport.messages[0].message});
for (const sibling of ['scripts/integrity/r1/attempt4/phaseIntegrityHarness.js', 'scripts/integrity/r1/attempt5/verify-lock-attempt5.cjs', ACTIVE]) {
  const r = JSON.parse(run([eslintBin, '--format', 'json', sibling]).stdout)[0];
  expect('2c not ignored: ' + sibling, !r.messages.some(m => /File ignored/.test(m.message)), {errors: r.errorCount, warnings: r.warningCount});
}
const gate6 = run([path.join(checkout, 'scripts/integrity/r1/attempt6/static-gate-attempt6.cjs'), '--dry-run']);
const canaryLine = gate6.stdout.split(/\r?\n/).find(line => line.includes('canary: attempt 5 scope defect detected')) || '';
expect('2d attempt 6 static gate canary still detects the attempt 5 defect (dry run)', gate6.status === 0 && canaryLine.startsWith('PASS '), {exit: gate6.status, canaryLine: canaryLine.slice(0, 200)});

// 3a. Project ESLint on the active harness path, with an injected undefined reference.
const activeText = fs.readFileSync(path.join(checkout, ACTIVE), 'utf8');
const injectedText = activeText + `\nexport function gateNegativeProbe() { return ${INJECTED}; }\n`;
const stdin = run([eslintBin, '--format', 'json', '--stdin', '--stdin-filename', ACTIVE], {input: injectedText});
const stdinMessages = JSON.parse(stdin.stdout)[0].messages;
expect('3a project ESLint reports the injected undefined reference in the active harness', stdin.status === 1 &&
  stdinMessages.some(m => m.ruleId === 'no-undef' && m.message.includes(INJECTED)) && !stdinMessages.some(m => /File ignored/.test(m.message)),
  {exit: stdin.status, noUndef: stdinMessages.filter(m => m.ruleId === 'no-undef').map(m => m.message)});

// 3b. The attempt 6 static gate on an isolated mirror (copied scripts, node_modules junction), with and without the injection.
function mirror(inject) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-gate-negative-'));
  const junction = path.join(root, 'node_modules');
  try {
    for (const dir of ['scripts/integrity/r1/attempt6', 'scripts/integrity/r1/attempt5']) fs.cpSync(path.join(checkout, dir), path.join(root, dir), {recursive: true});
    fs.symlinkSync(path.join(checkout, 'node_modules'), junction, 'junction');
    if (inject) fs.writeFileSync(path.join(root, ACTIVE), injectedText);
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/integrity/r1/attempt6/static-gate-attempt6.cjs'), '--dry-run'], {cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
    const step = r.stdout.split(/\r?\n/).find(line => line.includes('eslint no-undef/scope ' + ACTIVE.split('/').join(path.sep)) || line.includes('eslint no-undef/scope ' + ACTIVE)) || '';
    return {exit: r.status, step: step.slice(0, 400), failedLine: /STATIC GATE FAILED/.test(r.stdout)};
  } finally {
    // Order matters: remove the junction itself (never recursively) BEFORE the recursive removal of the mirror, so that the
    // recursive removal can never follow it into the real node_modules.
    if (fs.existsSync(junction)) fs.rmSync(junction);
    fs.rmSync(root, {recursive: true, force: true});
  }
}
const control = mirror(false), negative = mirror(true);
expect('3b control mirror: the active harness no-undef step passes', control.step.startsWith('PASS '), control);
expect('3b negative mirror: the gate fails on the injected undefined reference of the active harness', negative.exit === 1 && negative.failedLine &&
  negative.step.startsWith('FAIL ') && negative.step.includes(INJECTED), negative);

// 4. Hash unchanged.
const after = sha(path.join(checkout, HISTORICAL));
expect('4b historical harness hash after', after === HISTORICAL_SHA256, {sha256: after});
const failed = results.filter(r => !r.ok);
console.log(failed.length ? 'LINT SEPARATION CHECK FAILED' : 'LINT SEPARATION CHECK PASSED: ' + results.length + ' expectations');
process.exit(failed.length ? 1 : 0);
