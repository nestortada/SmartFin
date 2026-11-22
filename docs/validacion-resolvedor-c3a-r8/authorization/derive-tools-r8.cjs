// C3A r8: derives the preparation/identity/inventory/runner/coverage tools from the pinned r7 tools by exact, counted
// substitution ('*' = at least once). Nothing is executed here; existing r8 files are never overwritten.
const fs = require('fs');
const crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dir = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
const WS8 = 'C:/sf-c3a-r8-20261110';
const R7_APK = 'a388eba66cc7723d3593b71f59b054f69e5e73b6f05c0a1962be7369b4244123';
const R7_ATT = '4080b75c263498dc1187fe7820d4fdaf2ca45f61e314dd74556c73c193484cd0';
function derive(from, to, pinned, steps) {
  const bytes = fs.readFileSync(dir + from);
  if (sha(bytes) !== pinned) throw Error('Pinned source changed: ' + from + ' ' + sha(bytes));
  let s = bytes.toString();
  for (const step of steps) {
    if (typeof step === 'function') { s = step(s); continue; }
    const [a, b, n = 1] = step;
    const found = s.split(a).length - 1;
    if (n === '*' ? found < 1 : found !== n) throw Error(`${to}: anchor found ${found} (expected ${n}): ${a.slice(0, 90)}`);
    s = s.split(a).join(b);
  }
  const code = s.split('docs/validacion-resolvedor-c3a-r7/authorization/').join('').split('\n').filter(line => !/^\s*(#|\/\/)/.test(line)).join('\n');
  if (to !== 'prepare-android-c3a-r8.cjs' && /sf-c3a-r7|validacion-resolvedor-c3a-r7|c3a-r7\.(ps1|cjs)|twostage-r7/.test(code)) throw Error(to + ': r7 path left in code');
  if (fs.existsSync(dir + to)) { if (sha(s) === sha(fs.readFileSync(dir + to))) { console.log(to, 'already derived (identical)'); return; } throw Error(to + ' exists and differs'); }
  fs.writeFileSync(dir + to, s, {flag: 'wx'});
  console.log(to, sha(s));
}
const R8_STRINGS = `'native-early', 'No trace of the native opener that adopted before JavaScript', 'JS executed a second adoption after the native one',
  'A native recovery overlapped the JS adoption window: the adoption cannot be attributed', 'The early native opener changed the database bytes',
  'Resolver metadata predates the stage B process (it appeared before or between the stages)', ' | diagnostic '`;

derive('apk-identity-c3a-r7.cjs', 'apk-identity-c3a-r8.cjs', '968c66a64f3496e7fe64b8b0e7b45d0403cb6a3f65a652efce74a456519b38d9', [
  [`'use strict';\n`, `'use strict';
// C3A r8 (derived from apk-identity-c3a-r7.cjs): harness-only change (two-process adoption: stage B accepts the adoption by
// JS or by an earlier, traced production native opener; rules in phaseC3AAdoptionR8.js); rejects the C3A r7 APK and
// attestation; production, driver and Kotlin (DEX) identical to r7.
`],
  ['C:/sf-c3a-r7-20261108', WS8], ['sf-c3a-r7-src', 'sf-c3a-r8-src'], ['validacion-resolvedor-c3a-r7', 'validacion-resolvedor-c3a-r8', 2],
  [`const PREVIOUS_APKS = {\n`, `const PREVIOUS_APKS = {\n  'C3A r7': '${R7_APK}',\n`],
  [`const PREVIOUS_ATTESTATIONS = {`, `const PREVIOUS_ATTESTATIONS = {'C3A r7': '${R7_ATT}', `],
  [`if (record.phase !== 'C3A r7' ||`, `if (record.phase !== 'C3A r8' ||`],
  [`  'phasec3a-driver-open-corrupt', 'Campaign process is not fresh: ', 'Native open state inherited: ', 'Synthetic package not clean: '];`,
    `  'phasec3a-driver-open-corrupt', 'Campaign process is not fresh: ', 'Native open state inherited: ', 'Synthetic package not clean: ',
  // C3A r8: the two accepted adoption scenarios of stage B (phaseC3AAdoptionR8.js bundled with the harness).
  ${R8_STRINGS}];`],
  [`purpose: 'C3A r7 (harness-only: phasec3a-driver-open-corrupt in its own campaign process; production, driver and driver runtime identical to r6): synthetic artifact`,
    `purpose: 'C3A r8 (harness-only: stage B of the two-process adoption accepts the JS adoption or an earlier traced native adoption; production, driver and DEX identical to r7): synthetic artifact`],
  [`  c3aR6Superseded: record.c3aR6Superseded, r7DifferencesFromR6: record.r7DifferencesFromR6, r7TreeDifferencesFromR6: record.r7TreeDifferencesFromR6,`,
    `  c3aR6Superseded: record.c3aR6Superseded, r7DifferencesFromR6: record.r7DifferencesFromR6, r7TreeDifferencesFromR6: record.r7TreeDifferencesFromR6,
  c3aR7Superseded: record.c3aR7Superseded, r8DifferencesFromR7: record.r8DifferencesFromR7, r8TreeDifferencesFromR7: record.r8TreeDifferencesFromR7,`],
]);

derive('inventory-c3a-r7.cjs', 'inventory-c3a-r8.cjs', 'e3620b67e67b69c0db54771fd588f4abd4e91a4baf328c3ededd1f3e5ef7d181', [
  [`'use strict';\n`, `'use strict';
// C3A r8 (derived from inventory-c3a-r7.cjs; same scope; source checkout C:/sf-c3a-r8-src). The capture classifies the
// differences from the C3A r7 inventory: only the harness, its adoption rules module, the r8 tests and the r8 tools may differ.
`],
  [`'docs/validacion-resolvedor-c3a-r6/authorization/inputs.sha256.json'`, `'@@PREVIOUS@@'`],
  ['sf-c3a-r7-src', 'sf-c3a-r8-src', '*'], ['validacion-resolvedor-c3a-r7', 'validacion-resolvedor-c3a-r8', '*'],
  [`'@@PREVIOUS@@'`, `'docs/validacion-resolvedor-c3a-r7/authorization/inputs.sha256.json'`],
  [`  // C3A r7: differences from the C3A r6 inventory (same scope).`, `  // C3A r8: differences from the C3A r7 inventory (same scope).`],
  [`if (c3aR6.phase !== 'C3A r6') throw Error('Not the C3A r6 inventory');`, `if (c3aR6.phase !== 'C3A r7') throw Error('Not the C3A r7 inventory');`],
  [`  const r7Allowed = name => ['scripts/c3a/phaseC3AHarness.js', '__tests__/phaseC3AHarnessR7.test.ts', '__tests__/generationChangeBeforeOpenC3AR7.test.ts'].includes(name) ||
    /^scripts\\/c3a\\/(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r7\\.(?:cjs|ps1)|run-c3a-twostage-r7\\.ps1)$/.test(name);`,
  `  const r7Allowed = name => ['scripts/c3a/phaseC3AHarness.js', 'scripts/c3a/phaseC3AAdoptionR8.js', '__tests__/phaseC3AAdoptionR8.test.ts', '__tests__/phaseC3AHarnessR8.test.ts'].includes(name) ||
    /^scripts\\/c3a\\/(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r8\\.(?:cjs|ps1)|run-c3a-twostage-r8\\.ps1|verify-twostage-r8\\.cjs)$/.test(name);`],
  [`'Differences from C3A r6 outside the r7 scope: '`, `'Differences from C3A r7 outside the r8 scope: '`],
  [`{phase: 'C3A r7', capturedAt:`, `{phase: 'C3A r8', capturedAt:`],
  ['r7Classification', 'r8Classification', '*'], ['r7Allowed', 'r8Allowed', '*'], ['outsideR7Scope', 'outsideR8Scope'],
  ['C3AR6', 'C3AR7', '*'], ['c3aR6', 'c3aR7', '*'],
]);

derive('run-android-c3a-r7.ps1', 'run-android-c3a-r8.ps1', 'd0fcd0a02d6e32090618f6fd89d71286ba48ef8643ea2705489be930d1f71cee', [
  [`# C3A r7 runner (derived from run-android-c3a-r6.ps1`, `# C3A r8 runner (derived from run-android-c3a-r7.ps1 by a pinned, exact substitution; same campaigns and procedure). C3A r7 runner (derived from run-android-c3a-r6.ps1`],
  [`'C:/sf-c3a-r7-20261108'`, `'${WS8}'`, 2], [`C:/sf-c3a-r7-20261108/`, `${WS8}/`, 2],
  ['sf-c3a-r7-src', 'sf-c3a-r8-src', '*'], ['validacion-resolvedor-c3a-r7', 'validacion-resolvedor-c3a-r8', '*'],
  [`'Only the C3A r7 synthetic workspace is authorized'`, `'Only the C3A r8 synthetic workspace is authorized'`],
]);

derive('run-c3a-twostage-r7.ps1', 'run-c3a-twostage-r8.ps1', '0d02978a5f8edbc4cac0d2b10bdc290852d3583a7eb1b8e75a922e393502218a', [
  [`# C3A r7 two-process runner (derived from run-c3a-twostage-r6.ps1; same procedure and verifier).`,
    `# C3A r8 two-process runner (derived from run-c3a-twostage-r7.ps1; same procedure; the joint verdict is verify-twostage-r8.cjs: the r4 verdict plus the r8 adoption rules). C3A r7 two-process runner (derived from run-c3a-twostage-r6.ps1; same procedure and verifier).`],
  ['sf-c3a-r7-src', 'sf-c3a-r8-src', '*'], ['validacion-resolvedor-c3a-r7', 'validacion-resolvedor-c3a-r8', '*'], ['run-android-c3a-r7.ps1', 'run-android-c3a-r8.ps1', 3],
  [`& node "$tools/verify-twostage-r4.cjs" $Pair`, `& node "$tools/verify-twostage-r8.cjs" $Pair`],
]);

derive('run-all-c3a-r7.ps1', 'run-all-c3a-r8.ps1', 'b76eb532c7f409b61c72e08c4139578b8dd2d0195fd5cfdd4132ef07853c6390', [
  [`# C3A r7 (from run-all-c3a-r6.ps1): same campaigns, order and preserved-data pairs, plus`,
    `# C3A r8 (from run-all-c3a-r7.ps1): same 61 campaigns, order, pairs and gates; the adoption pairs are judged by verify-twostage-r8.cjs
# and the coverage gate requires their adoption scenario ('js' or 'native-early') in the host verdict.
# C3A r7 (from run-all-c3a-r6.ps1): same campaigns, order and preserved-data pairs, plus`],
  ['validacion-resolvedor-c3a-r7', 'validacion-resolvedor-c3a-r8', '*'], ['run-android-c3a-r7.ps1', 'run-android-c3a-r8.ps1', '*'],
  ['run-c3a-twostage-r7.ps1', 'run-c3a-twostage-r8.ps1', '*'], ['check-coverage-c3a-r7.cjs', 'check-coverage-c3a-r8.cjs', '*'],
]);

derive('check-coverage-c3a-r7.cjs', 'check-coverage-c3a-r8.cjs', 'cb998ec08b0d8af29a63445b00fa27a84b8b83da155feda5ecb45b36c1ff9248', [
  [`// C3A r7: passive coverage check of one device run`, `// C3A r8 (derived from check-coverage-c3a-r7.cjs): same manifest and rules; additionally the two adoption pairs must carry, in
// their host verdict (verify-twostage-r8.cjs), an approved adoption scenario ('js' or 'native-early') over the 43 tables.
// C3A r7: passive coverage check of one device run`],
  ['check-coverage-c3a-r7.cjs', 'check-coverage-c3a-r8.cjs', '*'], ['validacion-resolvedor-c3a-r7', 'validacion-resolvedor-c3a-r8', '*'],
  [`const TWO_STAGE = {'adopt-twostage': 'adopt', 'adopt-wal-twostage': 'adopt-wal', 'same-process-twostage': 'same-process'};`,
    `const TWO_STAGE = {'adopt-twostage': 'adopt', 'adopt-wal-twostage': 'adopt-wal', 'same-process-twostage': 'same-process'};
// C3A r8: pairs whose verdict must state how the adoption happened.
const ADOPTION_PAIRS = ['adopt', 'adopt-wal'];
const ADOPTION_SCENARIOS = ['js', 'native-early'];`],
  [`  const twoStage = {};\n`, `  const twoStage = {};\n  const adoptionScenarios = {};\n`],
  [`    twoStage[folder] = verdict.approved === true;`,
    `    if (ADOPTION_PAIRS.includes(pair)) {
      const adoption = verdict.adoption;
      if (!adoption || !ADOPTION_SCENARIOS.includes(adoption.scenario) || adoption.tables !== 43 || !/^[0-9a-f]{64}$/.test(String(adoption.financialFingerprintSha256)))
        problems.push(folder + ': adoption scenario not established by the host verdict');
      else if (adoption.scenario === 'native-early' && !(adoption.trace && adoption.trace.component)) problems.push(folder + ': early native adoption without trace');
      else adoptionScenarios[folder] = adoption.scenario;
    }
    twoStage[folder] = verdict.approved === true;`],
  [`    nativeKotlinCases: '113 expected', twoStageApproved: twoStage, perC3ACampaign: c3a};`,
    `    nativeKotlinCases: '113 expected', twoStageApproved: twoStage, adoptionScenarios, perC3ACampaign: c3a};`],
  [`module.exports = {check, C3A_RECORDS, NATIVE_MATRICES, TWO_STAGE, CASES, POINTS};`, `module.exports = {check, C3A_RECORDS, NATIVE_MATRICES, TWO_STAGE, CASES, POINTS, ADOPTION_PAIRS, ADOPTION_SCENARIOS};`],
]);

// ─── prepare: r7 becomes the audited base, r8 the new workspace ────────────────
derive('prepare-android-c3a-r7.cjs', 'prepare-android-c3a-r8.cjs', 'fd66ca357a55f874287419e03ebc35454ad907ec313a078fcf60263c54c7cec3', [
  s => {
    const from = s.indexOf('// C3A r7: harness-only correction.'), to = s.indexOf(`const fs = require('node:fs');`);
    if (from < 0 || to < 0) throw Error('prepare header not found');
    return s.slice(0, from) + `// C3A r8: harness-only correction (derived from prepare-android-c3a-r7.cjs). r7 passed API 24 (61/61, attempt 2) and stopped
// on API 35 in phasec3a-js-adopt-verify: a production native opener (financial-deletion recovery) had adopted the legacy
// installation before the stage B JS check, which assumed nothing resolves before JavaScript. r8 makes stage B accept the
// two legitimate orders (rules in the new harness module phaseC3AAdoptionR8.js) and adds nothing to production or Kotlin.
// Prepares a NEW isolated synthetic workspace FROM THE AUDITED C3A r7 WORKSPACE:
// - verifies the r7 attestation, APK (hash, size, embedded attestation) and every r7 attested workspace file;
// - verifies that the r8 LF source tree C:/sf-c3a-r8-src keeps every r7 attested checkout source byte for byte (production
//   identical to r7) and differs from the r7 LF tree only in phaseC3AHarness.js, phaseC3AAdoptionR8.js (new), the r8 tests
//   and the r8 tools;
// - copies the r7 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores; refuses files
//   written after the r7 attestation), replaces phaseC3AHarness.js and adds phaseC3AAdoptionR8.js; nothing else;
// - proves that the whole r8 workspace tree equals the r7 tree except those two files and the attestation itself;
// - writes the new attestation (and its APK asset copy) without overwriting anything. No Gradle, adb or install.
` + s.slice(to);
  },
  // Generic renames: every r7 token becomes r8 (marked), then every r6 token becomes r7.
  s => s.replace(/r7/g, 'r\u00018').replace(/R7/g, 'R\u00018').replace(/r6/g, 'r7').replace(/R6/g, 'R7').replace(/\u0001/g, ''),
  [`size: 33935048,`, `size: 33936904,`],
  [`attestationSha256: '96ffbe916294fc276c9182f479540ae7960d4e7e5d24cc75cf4efac3cb8ceda4'`, `attestationSha256: '${R7_ATT}'`],
  [`apkSha256: 'eb2f02d1bbdc31bf5d46c6ae773c903950877aa8f2518571cec6277c8a043712'`, `apkSha256: '${R7_APK}'`],
  [`const workspace = 'C:/sf-c3a-r8-20261108';`, `const workspace = '${WS8}';`],
  [`const HARNESS = 'scripts/c3a/phaseC3AHarness.js', RUNTIME = 'scripts/c3a/phaseC3ADriverRuntime.js';`,
    `const HARNESS = 'scripts/c3a/phaseC3AHarness.js', RUNTIME = 'scripts/c3a/phaseC3ADriverRuntime.js', ADOPTION = 'scripts/c3a/phaseC3AAdoptionR8.js';`],
  [`const TESTS = ['__tests__/phaseC3AHarnessR8.test.ts', '__tests__/generationChangeBeforeOpenC3AR8.test.ts'];`,
    `const TESTS = ['__tests__/phaseC3AAdoptionR8.test.ts', '__tests__/phaseC3AHarnessR8.test.ts'];`],
  [`const R8_FILES = {'phaseC3AHarness.js': HARNESS};`, `const R8_FILES = {'phaseC3AHarness.js': HARNESS, 'phaseC3AAdoptionR8.js': ADOPTION};`],
  [`|run-c3a-twostage-r8\\.ps1)$/;`, `|run-c3a-twostage-r8\\.ps1|verify-twostage-r8\\.cjs)$/;`],
  [`const allowedDelta = [...TESTS, ...fs.readdirSync`, `const allowedDelta = [ADOPTION, ...TESTS, ...fs.readdirSync`],
  [`for (const name of [HARNESS, RUNTIME, ...TESTS]) if`, `for (const name of [HARNESS, RUNTIME, ADOPTION, ...TESTS]) if`],
  [`const harnessJs = read(checkout, HARNESS);\n`, `const harnessJs = read(checkout, HARNESS);\nconst adoptionJs = read(checkout, ADOPTION);
if (/require\\(|^import |fetch\\(|NativeModules/m.test(adoptionJs.toString())) throw Error('The adoption rules module must stay pure (no imports, no I/O)');\n`],
  [`fs.writeFileSync(path.join(workspace, 'phaseC3AHarness.js'), harnessJs);\n`,
    `fs.writeFileSync(path.join(workspace, 'phaseC3AHarness.js'), harnessJs);\nfs.writeFileSync(path.join(workspace, 'phaseC3AAdoptionR8.js'), adoptionJs, {flag: 'wx'});\n`],
  [`record.adaptations['phaseC3AHarness.js'] = 'C3A campaigns on the real production resolver and driver (r8: phasec3a-driver-open-corrupt in its own campaign process)';`,
    `record.hashes['phaseC3AAdoptionR8.js'] = sha(adoptionJs);
record.adaptations['phaseC3AHarness.js'] = 'C3A campaigns on the real production resolver and driver (r8: stage B of the two-process adoption accepts the JS adoption or an earlier traced native adoption)';
record.adaptations['phaseC3AAdoptionR8.js'] = 'C3A r8: pure rules of the two-process adoption verdict (same module on the device, on the host verifier and in Jest)';`],
  [`record.harnessSources[path.join(tools, HARNESS).split(path.sep).join('/')] = sha(harnessJs);\n`,
    `record.harnessSources[path.join(tools, HARNESS).split(path.sep).join('/')] = sha(harnessJs);\nrecord.harnessSources[path.join(tools, ADOPTION).split(path.sep).join('/')] = sha(adoptionJs);\n`],
  [`'Attested files differ from C3A r7 beyond the harness: '`, `'Attested files differ from C3A r7 beyond the harness and its adoption rules: '`],
  [`  if (!harnessText.includes(text)) throw Error('r8 harness correction missing: ' + text);\n`,
    `  if (!harnessText.includes(text)) throw Error('r7 harness correction missing: ' + text);
for (const text of ["import {classifyAdoption, parseObserveLog, recoveryRuns, verifyAdoption} from './phaseC3AAdoptionR8';",
  "const settled = await settleNativeRecovery(d, proc);", "if (decision.scenario === 'js') {", "adoption = JSON.parse(await c3a.adoptOnly());",
  "verifyAdoption(a, evidence, {fileName: SYNTHETIC, walRows: WAL_PENDING_ROWS});", "const settledAtEnd = await settleNativeRecovery(d, proc);"])
  if (!harnessText.includes(text)) throw Error('r8 harness correction missing: ' + text);
if (harnessText.includes("check(before.metadata === null, 'Resolver metadata appeared before adoption');")) throw Error('The r7 stage B assertion is still in the harness');
if (harnessText.split('c3a.adoptOnly()').length - 1 !== 2) throw Error('Unexpected number of adoptOnly calls (adopt-verify scenario js and same-process only)');\n`],
  [`note: 'C3A r7 LF tree + the r8 harness change (phaseC3AHarness.js), its tests and the r8 tools; production identical to r7'`,
    `note: 'C3A r7 LF tree + the r8 harness change (phaseC3AHarness.js and the new phaseC3AAdoptionR8.js), its tests and the r8 tools; production identical to r7'`],
  [`  stop: 'API 24, phasec3a-driver-open-existing record 3 (campaign 22/28): second positive generation seeded in the same process, refused by design (obsolete database generation)'};`,
    `  result: 'API 24 attempt 2: 61/61 (29 C3A, 32 regressions, 568 cases, 356 failure points, 0 differences)',
  stop: 'API 35, phasec3a-js-adopt-verify (campaign 4/29): Resolver metadata appeared before adoption; a production native opener (financial-deletion recovery) adopted the legacy installation before the stage B JS check'};`],
]);
