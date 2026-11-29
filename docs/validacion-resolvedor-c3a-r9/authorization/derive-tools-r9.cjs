// C3A r9 (diagnosis): derives identity/inventory/campaign-runner tools from the pinned r8 tools by exact, counted substitution.
const fs = require('fs');
const crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dir = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
const WS9 = 'C:/sf-c3a-r9-20261115';
const R8_APK = '7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8';
const R8_ATT = '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d';
function derive(from, to, pinned, steps) {
  const bytes = fs.readFileSync(dir + from);
  if (sha(bytes) !== pinned) throw Error('Pinned source changed: ' + from + ' ' + sha(bytes));
  let s = bytes.toString();
  for (const [a, b, n = 1] of steps) {
    const found = s.split(a).length - 1;
    if (n === '*' ? found < 1 : found !== n) throw Error(`${to}: anchor found ${found} (expected ${n}): ${a.slice(0, 90)}`);
    s = s.split(a).join(b);
  }
  const code = s.split('docs/validacion-resolvedor-c3a-r8/authorization/').join('').split('\n').filter(line => !/^\s*(#|\/\/)/.test(line)).join('\n');
  if (/sf-c3a-r8|validacion-resolvedor-c3a-r8\/android|c3a-r8\.(ps1|cjs)/.test(code)) throw Error(to + ': r8 path left in code');
  if (fs.existsSync(dir + to)) { if (sha(s) === sha(fs.readFileSync(dir + to))) { console.log(to, 'already derived (identical)'); return; } throw Error(to + ' exists and differs'); }
  fs.writeFileSync(dir + to, s, {flag: 'wx'});
  console.log(to, sha(s));
}

derive('apk-identity-c3a-r8.cjs', 'apk-identity-c3a-r9.cjs', '2d2dc67bde3a461a26719cecfc35bce206cd1d3b593d4bbadfd6fc1a27a7ba6e', [
  [`'use strict';\n`, `'use strict';
// C3A r9 (DIAGNOSIS ONLY; derived from apk-identity-c3a-r8.cjs): synthetic instrumentation to locate the physical writes of
// the early native adoption (PhaseC3APhysical, captures in the synthetic copy of withDatabase, two diagnostic campaigns);
// rejects the C3A r8 APK and attestation; the production checkout and the driver are identical to r8. The DEX is NOT
// identical to r8 (synthetic Kotlin instrumentation was added).
`],
  ['C:/sf-c3a-r8-20261110', WS9], ['sf-c3a-r8-src', 'sf-c3a-r9-src'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r9', 2],
  [`const PREVIOUS_APKS = {\n`, `const PREVIOUS_APKS = {\n  'C3A r8': '${R8_APK}',\n`],
  [`const PREVIOUS_ATTESTATIONS = {`, `const PREVIOUS_ATTESTATIONS = {'C3A r8': '${R8_ATT}', `],
  [`if (record.phase !== 'C3A r8' ||`, `if (record.phase !== 'C3A r9' ||`],
  [`'Lcom/smartfin/PhaseC3APackage;', `, `'Lcom/smartfin/PhaseC3APackage;', 'Lcom/smartfin/PhaseC3APhysical;', `],
  [`const nativeStrings = ['resolveDatabase', `, `const nativeStrings = ['phasec3a-physical-armed', 'withDatabase.afterOpen', 'withDatabase.afterClose', 'physicalExperiment', 'resolveDatabase', `],
  [`  ${"'native-early'"}`, `  'phasec3adiag-stage', 'phasec3adiag-verify', 'Physical capture incomplete: ', 'PhaseC3AControl r9 diagnosis missing',
  'native-early'`],
  [`purpose: 'C3A r8 (harness-only: stage B of the two-process adoption accepts the JS adoption or an earlier traced native adoption; production, driver and DEX identical to r7): synthetic artifact for the later API 24/35 instrumental validation`,
    `purpose: 'C3A r9 (DIAGNOSIS ONLY: physical captures of the early native adoption; production checkout and driver identical to r8, synthetic Kotlin instrumentation added): synthetic artifact for the later API 35 diagnostic run`],
  [`  c3aR7Superseded: record.c3aR7Superseded, r8DifferencesFromR7: record.r8DifferencesFromR7, r8TreeDifferencesFromR7: record.r8TreeDifferencesFromR7,`,
    `  c3aR7Superseded: record.c3aR7Superseded, r8DifferencesFromR7: record.r8DifferencesFromR7, r8TreeDifferencesFromR7: record.r8TreeDifferencesFromR7,
  c3aR8Superseded: record.c3aR8Superseded, r9DifferencesFromR8: record.r9DifferencesFromR8, r9TreeDifferencesFromR8: record.r9TreeDifferencesFromR8, r9Insertions: record.r9Insertions,`],
]);

derive('inventory-c3a-r8.cjs', 'inventory-c3a-r9.cjs', '4989dabb3f88f72bec7c5ae86c56dc6e461465fd6db2ced02aa91cba687bc30c', [
  [`'use strict';\n`, `'use strict';
// C3A r9 (derived from inventory-c3a-r8.cjs; same scope; source checkout C:/sf-c3a-r9-src). The capture classifies the
// differences from the C3A r8 inventory: only the synthetic probe, the r9 diagnostic modules, the r9 tests and tools may differ.
`],
  [`'docs/validacion-resolvedor-c3a-r7/authorization/inputs.sha256.json'`, `'@@PREVIOUS@@'`],
  ['sf-c3a-r8-src', 'sf-c3a-r9-src', '*'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r9', '*'],
  [`'@@PREVIOUS@@'`, `'docs/validacion-resolvedor-c3a-r8/authorization/inputs.sha256.json'`],
  [`  // C3A r8: differences from the C3A r7 inventory (same scope).`, `  // C3A r9: differences from the C3A r8 inventory (same scope).`],
  [`if (c3aR7.phase !== 'C3A r7') throw Error('Not the C3A r7 inventory');`, `if (c3aR7.phase !== 'C3A r8') throw Error('Not the C3A r8 inventory');`],
  [`  const r8Allowed = name => ['scripts/c3a/phaseC3AHarness.js', 'scripts/c3a/phaseC3AAdoptionR8.js', '__tests__/phaseC3AAdoptionR8.test.ts', '__tests__/phaseC3AHarnessR8.test.ts'].includes(name) ||
    /^scripts\\/c3a\\/(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r8\\.(?:cjs|ps1)|run-c3a-twostage-r8\\.ps1|verify-twostage-r8\\.cjs)$/.test(name);`,
  `  const r8Allowed = name => ['scripts/c3a/PhaseC3AProbe.kt', 'scripts/c3a/phaseC3ADiagnosticR9.js', 'scripts/c3a/phaseC3APhysicalR9.cjs', 'scripts/c3a/adaptR9.cjs',
    '__tests__/phaseC3APhysicalR9.test.ts', '__tests__/phaseC3ADiagnosticR9.test.ts'].includes(name) ||
    /^scripts\\/c3a\\/(?:(?:apk-identity|inventory|prepare-android|run-android)-c3a-r9\\.(?:cjs|ps1)|run-c3a-diagnostic-r9\\.ps1)$/.test(name);`],
  [`'Differences from C3A r7 outside the r8 scope: '`, `'Differences from C3A r8 outside the r9 scope: '`],
  [`{phase: 'C3A r8', capturedAt:`, `{phase: 'C3A r9', capturedAt:`],
  ['r8Classification', 'r9Classification', '*'], ['r8Allowed', 'r9Allowed', '*'], ['outsideR8Scope', 'outsideR9Scope'],
  ['C3AR7', 'C3AR8', '*'], ['c3aR7', 'c3aR8', '*'],
]);

derive('run-android-c3a-r8.ps1', 'run-android-c3a-r9.ps1', '74172bf8ba8bfcc3339ecef242c6efc0ccf8f3660761189a94e59c871beabb3c', [
  [`# C3A r8 runner (derived from run-android-c3a-r7.ps1`, `# C3A r9 runner (DIAGNOSIS; derived from run-android-c3a-r8.ps1 by a pinned, exact substitution; adds the phasec3adiag- campaigns). C3A r8 runner (derived from run-android-c3a-r7.ps1`],
  [`'C:/sf-c3a-r8-20261110'`, `'${WS9}'`, 2], [`C:/sf-c3a-r8-20261110/`, `${WS9}/`, 2],
  ['sf-c3a-r8-src', 'sf-c3a-r9-src', '*'], ['validacion-resolvedor-c3a-r8', 'validacion-resolvedor-c3a-r9', '*'],
  [`'Only the C3A r8 synthetic workspace is authorized'`, `'Only the C3A r9 synthetic workspace is authorized'`],
  [`$allowed=@('phasec3a-native',`, `$allowed=@('phasec3adiag-stage','phasec3adiag-verify','phasec3a-native',`],
  [`'phasec3a-reboot-verify','phase6b3-unknown-restart'`, `'phasec3a-reboot-verify','phasec3adiag-verify','phase6b3-unknown-restart'`],
  [`$Campaign -match '^phasec3a-|`, `$Campaign -match '^phasec3a-|^phasec3adiag-stage$|`],
]);
