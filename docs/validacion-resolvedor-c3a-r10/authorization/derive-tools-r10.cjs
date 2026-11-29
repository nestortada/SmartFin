// C3A r10 (fixture correction): derives the identity/inventory/campaign/coverage tools from the pinned r8 tools by exact,
// counted substitution. r10 = r8 workspace + the corrected synthetic legacy builder (phaseC3ALegacyR4.ts); the r9 diagnostic
// instrumentation is NOT part of r10 (kept as r9 evidence only). The two-process verdict becomes verify-twostage-r10.cjs
// (r8 verdict unchanged + the stage A android_metadata requirement).
const fs = require('fs');
const crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dir = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
const WS10 = 'C:/sf-c3a-r10-20261115';
const R8_APK = '7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8';
const R8_ATT = '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d';
const R9_APK = '5fc41fd2ab16d4a15813a2728f999a75646c8bc7df8716e5459a5e7afbe49054';
const R9_ATT = 'fc4c04424058f1548b0bffbad7b9b471a86b0b82fdb0fb71b7414d462aae364a';
function derive(from, to, pinned, steps) {
  const bytes = fs.readFileSync(dir + from);
  if (sha(bytes) !== pinned) throw Error('Pinned source changed: ' + from + ' ' + sha(bytes));
  let s = bytes.toString();
  for (const [a, b, n = 1] of steps) {
    const found = s.split(a).length - 1;
    if (n === '*' ? found < 1 : found !== n) throw Error(`${to}: anchor found ${found} (expected ${n}): ${a.slice(0, 90)}`);
    s = s.split(a).join(b);
  }
  const code = s.split('docs/validacion-resolvedor-c3a-r8/authorization/inputs.sha256.json').join('').split('\n').filter(line => !/^\s*(#|\/\/)/.test(line)).join('\n');
  if (/sf-c3a-r8|validacion-resolvedor-c3a-r8\/android|c3a-r8\.(ps1|cjs)|twostage-r8\.cjs/.test(code)) throw Error(to + ': r8 path left in code');
  if (fs.existsSync(dir + to)) { if (sha(s) === sha(fs.readFileSync(dir + to))) { console.log(to, 'already derived (identical)'); return; } throw Error(to + ' exists and differs'); }
  fs.writeFileSync(dir + to, s, {flag: 'wx'});
  console.log(to, sha(s));
}

derive('apk-identity-c3a-r8.cjs', 'apk-identity-c3a-r10.cjs', '2d2dc67bde3a461a26719cecfc35bce206cd1d3b593d4bbadfd6fc1a27a7ba6e', [
  [`'use strict';\n`, `'use strict';
// C3A r10 (derived from apk-identity-c3a-r8.cjs): r8 workspace plus the corrected synthetic legacy builder
// (phaseC3ALegacyR4.ts keeps android_metadata during the synthetic cleanup). Rejects the C3A r8 and r9 APKs and
// attestations; production, driver and Kotlin identical to r8; the r9 diagnostic instrumentation must be absent.
`],
  ['C:/sf-c3a-r8-20261110', WS10], ['sf-c3a-r8-src', 'sf-c3a-r10-src'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r10', 2],
  [`const PREVIOUS_APKS = {\n`, `const PREVIOUS_APKS = {\n  'C3A r9': '${R9_APK}', 'C3A r8': '${R8_APK}',\n`],
  [`const PREVIOUS_ATTESTATIONS = {`, `const PREVIOUS_ATTESTATIONS = {'C3A r9': '${R9_ATT}', 'C3A r8': '${R8_ATT}', `],
  [`if (record.phase !== 'C3A r8' ||`, `if (record.phase !== 'C3A r10' ||`],
  [`  'Resolver metadata predates the stage B process (it appeared before or between the stages)', ' | diagnostic '];`,
    `  'Resolver metadata predates the stage B process (it appeared before or between the stages)', ' | diagnostic ',
  // C3A r10: the corrected synthetic legacy builder (phaseC3ALegacyR4.ts bundled with the harness).
  'c3a_preserve_android_metadata', 'android_metadata changed during the synthetic legacy build: ',
  'android_metadata was dropped during the synthetic legacy build', 'SELECT rowid AS rowid, * FROM android_metadata ORDER BY rowid'];`],
  [`// The resolver regex of the production build accepts`, `// C3A r10: the r9 diagnostic instrumentation is not part of this artifact.
for (const text of ['Lcom/smartfin/PhaseC3APhysical;', 'phasec3a-physical-armed', 'withDatabase.afterOpen', 'physicalExperiment'])
  if (inDex(text)) throw Error('r9 diagnostic instrumentation present in the r10 DEX: ' + text);
for (const text of ['phasec3adiag-stage', 'phasec3adiag-verify']) if (bundle.includes(Buffer.from(text))) throw Error('r9 diagnostic campaign in the r10 bundle: ' + text);
// The resolver regex of the production build accepts`],
  [`purpose: 'C3A r8 (harness-only: stage B of the two-process adoption accepts the JS adoption or an earlier traced native adoption; production, driver and DEX identical to r7): synthetic artifact for the later API 24/35 instrumental validation`,
    `purpose: 'C3A r10 (fixture-only: the synthetic legacy builder keeps android_metadata during the synthetic cleanup; production, driver and Kotlin identical to r8; strict r8 assertions unchanged): synthetic artifact for the later API 24/35 instrumental validation`],
  [`  c3aR7Superseded: record.c3aR7Superseded, r8DifferencesFromR7: record.r8DifferencesFromR7, r8TreeDifferencesFromR7: record.r8TreeDifferencesFromR7,`,
    `  c3aR7Superseded: record.c3aR7Superseded, r8DifferencesFromR7: record.r8DifferencesFromR7, r8TreeDifferencesFromR7: record.r8TreeDifferencesFromR7,
  c3aR8Superseded: record.c3aR8Superseded, c3aR9Superseded: record.c3aR9Superseded, r10DifferencesFromR8: record.r10DifferencesFromR8,
  r10TreeDifferencesFromR8: record.r10TreeDifferencesFromR8,`],
]);

derive('inventory-c3a-r8.cjs', 'inventory-c3a-r10.cjs', '4989dabb3f88f72bec7c5ae86c56dc6e461465fd6db2ced02aa91cba687bc30c', [
  [`'use strict';\n`, `'use strict';
// C3A r10 (derived from inventory-c3a-r8.cjs; same scope; source checkout C:/sf-c3a-r10-src, copied from C:/sf-c3a-r8-src).
// The capture classifies the differences from the C3A r8 inventory: only the synthetic legacy builder, its r10 test and the
// r10 tools may differ.
`],
  [`'docs/validacion-resolvedor-c3a-r7/authorization/inputs.sha256.json'`, `'@@PREVIOUS@@'`],
  ['sf-c3a-r8-src', 'sf-c3a-r10-src', '*'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r10', '*'],
  [`'@@PREVIOUS@@'`, `'docs/validacion-resolvedor-c3a-r8/authorization/inputs.sha256.json'`],
  [`  // C3A r8: differences from the C3A r7 inventory (same scope).`, `  // C3A r10: differences from the C3A r8 inventory (same scope).`],
  [`if (c3aR7.phase !== 'C3A r7') throw Error('Not the C3A r7 inventory');`, `if (c3aR7.phase !== 'C3A r8') throw Error('Not the C3A r8 inventory');`],
  [`  const r8Allowed = name => ['scripts/c3a/phaseC3AHarness.js', 'scripts/c3a/phaseC3AAdoptionR8.js', '__tests__/phaseC3AAdoptionR8.test.ts', '__tests__/phaseC3AHarnessR8.test.ts'].includes(name) ||
    /^scripts\\/c3a\\/(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r8\\.(?:cjs|ps1)|run-c3a-twostage-r8\\.ps1|verify-twostage-r8\\.cjs)$/.test(name);`,
  `  const r8Allowed = name => ['scripts/c3a/phaseC3ALegacyR4.ts', '__tests__/phaseC3AFixtureR10.test.ts'].includes(name) ||
    /^scripts\\/c3a\\/(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r10\\.(?:cjs|ps1)|run-c3a-twostage-r10\\.ps1|verify-twostage-r10\\.cjs)$/.test(name);`],
  [`'Differences from C3A r7 outside the r8 scope: '`, `'Differences from C3A r8 outside the r10 scope: '`],
  [`{phase: 'C3A r8', capturedAt:`, `{phase: 'C3A r10', capturedAt:`],
  ['r8Classification', 'r10Classification', '*'], ['r8Allowed', 'r10Allowed', '*'], ['outsideR8Scope', 'outsideR10Scope'],
  ['C3AR7', 'C3AR8', '*'], ['c3aR7', 'c3aR8', '*'],
]);

derive('run-android-c3a-r8.ps1', 'run-android-c3a-r10.ps1', '74172bf8ba8bfcc3339ecef242c6efc0ccf8f3660761189a94e59c871beabb3c', [
  [`# C3A r8 runner (derived from run-android-c3a-r7.ps1`, `# C3A r10 runner (derived from run-android-c3a-r8.ps1 by a pinned, exact substitution; same campaigns and procedure). C3A r8 runner (derived from run-android-c3a-r7.ps1`],
  [`'C:/sf-c3a-r8-20261110'`, `'${WS10}'`, 2], [`C:/sf-c3a-r8-20261110/`, `${WS10}/`, 2],
  ['sf-c3a-r8-src', 'sf-c3a-r10-src', '*'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r10', '*'],
  [`'Only the C3A r8 synthetic workspace is authorized'`, `'Only the C3A r10 synthetic workspace is authorized'`],
]);

derive('run-all-c3a-r8.ps1', 'run-all-c3a-r10.ps1', '1221b21eaacaf1ce8972f4cbaf95bc0a0bec59d81dceebf4d3f61c3a5fe8bec7', [
  [`# C3A r8 (from run-all-c3a-r7.ps1)`, `# C3A r10 (from run-all-c3a-r8.ps1 by exact substitution): same 61 campaigns, order, pairs and gates; the adoption pairs are
# judged by verify-twostage-r10.cjs (the r8 verdict plus the stage A android_metadata record). Run from C:/sf-c3a-r10-src.
# C3A r8 (from run-all-c3a-r7.ps1)`],
  ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r10'], ['run-android-c3a-r8.ps1', 'run-android-c3a-r10.ps1'],
  ['run-c3a-twostage-r8.ps1', 'run-c3a-twostage-r10.ps1', '*'], ['check-coverage-c3a-r8.cjs', 'check-coverage-c3a-r10.cjs', '*'],
  ['verify-twostage-r8.cjs', 'verify-twostage-r10.cjs'],
]);

derive('run-c3a-twostage-r8.ps1', 'run-c3a-twostage-r10.ps1', 'c3bfdf8dff329b813f0861b7be689cca62c86bcc0170d3c07047a7ac30e230f5', [
  [`# C3A r8 two-process runner (derived from`, `# C3A r10 two-process runner (derived from run-c3a-twostage-r8.ps1; same procedure; the joint verdict is verify-twostage-r10.cjs: the r8 verdict plus the stage A android_metadata record). C3A r8 two-process runner (derived from`],
  ['sf-c3a-r8-src', 'sf-c3a-r10-src', '*'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r10'],
  ['run-android-c3a-r8.ps1', 'run-android-c3a-r10.ps1', '*'],
  [`& node "$tools/verify-twostage-r8.cjs"`, `& node "$tools/verify-twostage-r10.cjs"`],
]);

derive('check-coverage-c3a-r8.cjs', 'check-coverage-c3a-r10.cjs', 'f3de0527e94de94c2283a90fb5dcaf163e7011c7a02b4feb8fb9737f7a138e86', [
  [`'use strict';\n`, `'use strict';
// C3A r10 (derived from check-coverage-c3a-r8.cjs by exact substitution): same manifest and rules; the adoption verdicts are
// written by verify-twostage-r10.cjs (r8 verdict plus the stage A android_metadata record).
`],
  ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r10', 2], [`'Use: check-coverage-c3a-r8.cjs 24|35 c3a|all'`, `'Use: check-coverage-c3a-r10.cjs 24|35 c3a|all'`],
]);
