'use strict';
// Integrity r1 attempt 6: MANDATORY static gate before any compilation (owner authorization of 2026-11-28, section 4).
// 1. Syntax: every JavaScript file of the harness parsed (Babel parser: the harness as an ES module, the rest as scripts).
// 2. ESLint no-undef (plus block-scoped-var and no-use-before-define for variables) on the harness and its helpers.
// 3. Scope of the stage A variables: every identifier passed to buildStageAManifest and saveIntegrityRestart resolves to a
//    declaration that encloses the call (custom rule), and the call exists exactly once.
// 4-7. Offline execution of the REAL harness (gate/stageManifest.gate.test.js): stage A save, read back, stage B consumer,
//    required fields and types, negatives (absent, undefined, mistyped, incomplete, inconsistent), and a canary.
// Canary for 2: the same lint over the attempt 5 harness must find exactly its known scope defect (proof of detection).
// Only if every step passes, docs/validacion-integridad-migraciones/android/attempt6/authorization/static-gate.json is written
// (never overwritten) with the SHA-256 of the gated files; prepare-android-integrity-r1-attempt6.cjs refuses to run without it.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const checkout = path.resolve(__dirname, '../../../..');
const req = name => require(path.join(checkout, 'node_modules', name));
const {Linter} = req('eslint');
const babel = req('@babel/parser');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const here = name => path.join(__dirname, name);
const out = path.join(checkout, 'docs/validacion-integridad-migraciones/android/attempt6/authorization/static-gate.json');
// --dry-run: every step, no record (used before the reviews; the record is written once, by the final run).
const dryRun = process.argv.includes('--dry-run');
if (process.argv.length > 2 + (dryRun ? 1 : 0)) throw Error('Usage: static-gate-attempt6.cjs [--dry-run]');
if (!dryRun && fs.existsSync(out)) throw Error('Static gate record exists; do not overwrite: ' + out);
const HARNESS = here('phaseIntegrityHarness.js');
const SCRIPTS = ['verify-lock-attempt6.cjs', 'prepare-android-integrity-r1-attempt6.cjs', 'apk-identity-integrity-r1-attempt6.cjs', 'static-gate-attempt6.cjs',
  'gate/fakeNative.js', 'gate/fakeSqliteDatabase.js', 'gate/fakeModules.js', 'gate/jest.gate.config.js', 'gate/stageManifest.gate.test.js'].map(here);
const steps = [];
const step = (name, ok, detail) => { steps.push({name, ok: !!ok, detail}); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' ' + JSON.stringify(detail))); };

// 1. Syntax
for (const file of [HARNESS, ...SCRIPTS]) {
  try {
    babel.parse(fs.readFileSync(file, 'utf8'), {sourceType: file === HARNESS ? 'module' : 'script', allowReturnOutsideFunction: false, errorRecovery: false});
    step('syntax ' + path.relative(checkout, file), true);
  } catch (error) { step('syntax ' + path.relative(checkout, file), false, String(error.message)); }
}

// 2 and 3. ESLint (Linter API, no project configuration involved).
const linter = new Linter();
let manifestCalls = 0;
linter.defineRule('stage-a-manifest-scope', {
  meta: {type: 'problem'},
  create(context) {
    const unresolvedInside = node => {
      const problems = [];
      const visit = scope => {
        for (const ref of scope.references)
          if (ref.identifier.range[0] >= node.range[0] && ref.identifier.range[1] <= node.range[1] && ref.resolved === null && !['JSON', 'Number', 'String'].includes(ref.identifier.name))
            problems.push(ref.identifier.name);
        scope.childScopes.forEach(visit);
      };
      visit(context.getSourceCode().scopeManager.globalScope);
      return problems;
    };
    return {
      CallExpression(node) {
        const callee = node.callee;
        const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' && !callee.computed ? callee.property.name : null;
        if (name !== 'buildStageAManifest' && name !== 'saveIntegrityRestart') return;
        if (name === 'buildStageAManifest') manifestCalls += 1;
        const problems = unresolvedInside(node);
        if (problems.length) context.report({node, message: name + ' uses identifiers with no enclosing declaration: ' + [...new Set(problems)].join(', ')});
      },
    };
  },
});
const lintConfig = (sourceType, extra = {}) => ({
  parserOptions: {ecmaVersion: 2022, sourceType}, env: {es2022: true, node: true, ...extra},
  rules: {'no-undef': 'error', 'block-scoped-var': 'error', 'no-use-before-define': ['error', {functions: false, classes: true, variables: false}], 'stage-a-manifest-scope': 'error'},
});
const lint = (file, sourceType, extra) => linter.verify(fs.readFileSync(file, 'utf8'), lintConfig(sourceType, extra), {filename: file})
  .map(m => ({line: m.line, column: m.column, rule: m.ruleId, message: m.message}));
const harnessProblems = lint(HARNESS, 'module');
step('eslint no-undef/scope ' + path.relative(checkout, HARNESS), harnessProblems.length === 0, harnessProblems);
for (const file of SCRIPTS) {
  const problems = lint(file, 'script', file.endsWith('.test.js') ? {jest: true} : {});
  step('eslint no-undef/scope ' + path.relative(checkout, file), problems.length === 0, problems);
}
step('stage A manifest built exactly once (buildStageAManifest call found)', manifestCalls === 1, {calls: manifestCalls});
// Canary: the attempt 5 harness must be caught (its 3 references to stateAfter/journalAfter outside their block).
manifestCalls = 0;
const canary = lint(path.join(checkout, 'scripts/integrity/r1/attempt5/phaseIntegrityHarness.js'), 'module')
  .filter(m => m.rule === 'no-undef' || m.rule === 'stage-a-manifest-scope');
const undefNames = canary.filter(m => m.rule === 'no-undef').map(m => m.message).sort();
step('canary: attempt 5 scope defect detected', undefNames.length === 3 && undefNames.every(m => /'(stateAfter|journalAfter)' is not defined/.test(m)) &&
  canary.some(m => m.rule === 'stage-a-manifest-scope'), canary);

// 4-7. Offline execution of the real harness, negatives and canary (Jest; same node_modules as the build).
const jest = spawnSync(process.execPath, [path.join(checkout, 'node_modules/jest/bin/jest.js'), '--config', here('gate/jest.gate.config.js'), '--runInBand', '--json'],
  {cwd: checkout, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
let summary = null;
try { summary = JSON.parse(jest.stdout); } catch { summary = null; }
const tests = summary ? summary.testResults.flatMap(r => r.assertionResults.map(a => ({title: a.title, status: a.status}))) : [];
step('offline execution: stage A save/read, stage B consumer, fields/types, negatives, canary (Jest)',
  jest.status === 0 && summary && summary.success === true && summary.numFailedTests === 0 && summary.numPassedTests === 27, {exit: jest.status, tests});

const passed = steps.every(s => s.ok);
if (!passed) { console.log('STATIC GATE FAILED: compilation is not allowed'); process.exit(1); }
if (dryRun) { console.log('STATIC GATE PASSED (dry run, no record written)'); process.exit(0); }
fs.mkdirSync(path.dirname(out), {recursive: true});
const record = {passed: true, sha256: {'phaseIntegrityHarness.js': sha(HARNESS), 'verify-lock-attempt6.cjs': sha(here('verify-lock-attempt6.cjs'))},
  gatedFiles: Object.fromEntries([HARNESS, ...SCRIPTS].map(file => [path.relative(checkout, file).split(path.sep).join('/'), sha(file)])),
  steps, node: process.version, at: new Date().toISOString()};
fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n', {flag: 'wx'});
console.log('STATIC GATE PASSED: ' + path.relative(checkout, out));
