'use strict';
// C3A: mechanical, reviewable derivatives of the 1a.4B r5 runners (pinned by the r5 inventory). Writes files only; never
// launches adb, Gradle or a runner. Same two devices (emulator-5554 API 24, AXCC6R3919012932 API 35), same isolation checks
// (APK and attestation hashes, embedded attestation, aapt package/non-debuggable, UID isolation, runtime database path
// phase5b2_synthetic.db, com.smartfin metadata unchanged), same pm clear of com.smartfin.snapshot5b2.tests before every
// non-restart campaign. Changes: workspace, APK identity, evidence root (this worktree), the C3A campaigns and their
// PreserveData restart campaigns, the check of the C3A harness sources and the requirement to run from the checkout root.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const tools = path.resolve(__dirname, '../..').split(path.sep).join('/');
const checkout = 'C:/Users/nesto/Proyectos/SmartFin';
if (process.argv.length !== 2) throw Error('No arguments');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const evidence = tools + '/docs/validacion-resolvedor-c3a';
const C3A = ['phasec3a-native', 'phasec3a-js-fresh', 'phasec3a-js-adopt', 'phasec3a-refused-journal', 'phasec3a-refused-corrupt',
  'phasec3a-refused-unsupported', 'phasec3a-refused-incomplete', 'phasec3a-refused-unrecognized', 'phasec3a-refused-lost',
  'phasec3a-refused-identity', 'phasec3a-refused-pointer', 'phasec3a-stale', 'phasec3a-capture', 'phasec3a-init-interrupted',
  'phasec3a-init-resume', 'phasec3a-restart-stage', 'phasec3a-restart-verify', 'phasec3a-reboot-verify'];
const PRESERVE = ['phasec3a-init-resume', 'phasec3a-restart-verify', 'phasec3a-reboot-verify'];
const list = items => items.map(item => `'${item}'`).join(',');
const inventory = JSON.parse(fs.readFileSync(path.join(checkout, 'docs/validacion-fase1a4b/r5/authorization/inputs.sha256.json'), 'utf8'));
function derive(source, replacements, destination) {
  const bytes = fs.readFileSync(path.join(checkout, source));
  if (sha(bytes) !== inventory.sources[source]) throw Error('r5 runner differs from the r5 inventory: ' + source);
  let text = bytes.toString();
  for (const [from, to, count] of replacements) {
    const found = text.split(from).length - 1;
    if (found !== count) throw Error(`Anchor found ${found} times (expected ${count}) in ${source}: ${from}`);
    text = text.split(from).join(to);
  }
  if (/sf-1a4b-r5-|validacion-fase1a4b\/r5\/|run-android-r5/.test(text)) throw Error('r5 path left in ' + destination);
  const target = path.join(tools, destination);
  if (fs.existsSync(target)) throw Error(destination + ' already written; review and delete it explicitly before regenerating');
  fs.writeFileSync(target, text);
  return sha(text);
}
const runner = derive('scripts/phase1a4b/r5/run-android-r5.ps1', [
  ['# 1a.4B r5 runner (derived by scripts/phase1a4b/r5/make-runner-r5.cjs from the 1a.4B r4 runner); isolated synthetic package only.',
    '# C3A runner (derived by scripts/c3a/make-runner-c3a.cjs from the 1a.4B r5 runner); isolated synthetic package only.\n' +
    '# Run from the checkout root C:/Users/nesto/Proyectos/SmartFin (attested sources are checkout-relative); evidence goes to\n' +
    `# ${evidence}.`, 1],
  ['C:/sf-1a4b-r5-20261107', 'C:/sf-c3a-20261107', 4],
  ["[string]$Output='docs/validacion-fase1a4b/r5/android/api24/probes'", `[string]$Output='${evidence}/android/api24/phasec3a-native'`, 1],
  ['if($Output -cne "docs/validacion-fase1a4b/r5/android/api$expectedApi/$Campaign")', `if($Output -cne "${evidence}/android/api$expectedApi/$Campaign")`, 1],
  ["'docs/validacion-fase1a4b/r5/authorization/apk-identity.json'", `'${evidence}/authorization/apk-identity.json'`, 1],
  ['Only the 1a.4B r5 synthetic workspace is authorized', 'Only the C3A synthetic workspace is authorized', 1],
  ["$allowed=@('phase1a4b-register',", `$allowed=@(${list(C3A)},'phase1a4b-register',`, 1],
  ["-notin @('phase6b3-unknown-restart',", `-notin @(${list(PRESERVE)},'phase6b3-unknown-restart',`, 1],
  ["($Campaign -match '^phase1a4b-|", "($Campaign -match '^phasec3a-|^phase1a4b-|", 1],
  ["$ErrorActionPreference='Stop'\n", "$ErrorActionPreference='Stop'\nif((Get-Location).Path -ne 'C:\\Users\\nesto\\Proyectos\\SmartFin'){throw 'Run from the checkout root C:/Users/nesto/Proyectos/SmartFin'}\n", 1],
  ['New-Item -ItemType Directory -Path $Output -Force | Out-Null\n',
    "foreach($source in $fingerprints.harnessSources.PSObject.Properties){\n  if((Get-FileHash -LiteralPath $source.Name -Algorithm SHA256).Hash.ToLowerInvariant() -ne $source.Value){throw \"C3A harness source changed: $($source.Name)\"}\n}\nNew-Item -ItemType Directory -Path $Output -Force | Out-Null\n", 1],
], 'scripts/c3a/run-android-c3a.ps1');
const runAll = derive('scripts/phase1a4b/r5/run-all-r5.ps1', [
  ["foreach($campaign in @('phase1a4b-register',", `# C3A campaigns first (init-resume and restart-verify keep the data of the campaign right before them; the device-reboot\n# check is manual: phasec3a-restart-stage, adb reboot, then phasec3a-reboot-verify with -PreserveData). Then the 32 1a.4B r5\n# regression campaigns, unchanged, against their unchanged Node references.\nforeach($campaign in @(${list(C3A.filter(c => c !== 'phasec3a-reboot-verify'))},'phase1a4b-register',`, 1],
  ["$preserve=$campaign -in @('phase1a4b-unknown-restart',", "$preserve=$campaign -in @('phasec3a-init-resume','phasec3a-restart-verify','phase1a4b-unknown-restart',", 1],
  ['./scripts/phase1a4b/r5/run-android-r5.ps1', `${tools}/scripts/c3a/run-android-c3a.ps1`, 1],
  ['docs/validacion-fase1a4b/r5/android', `${evidence}/android`, 1],
], 'scripts/c3a/run-all-c3a.ps1');
console.log(JSON.stringify({runner: {file: 'scripts/c3a/run-android-c3a.ps1', sha256: runner}, runAll: {file: 'scripts/c3a/run-all-c3a.ps1', sha256: runAll},
  c3aCampaigns: C3A.length, regressionCampaigns: 32, androidOperations: 'none'}));
