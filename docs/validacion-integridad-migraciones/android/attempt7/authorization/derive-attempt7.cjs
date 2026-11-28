// Integrity r1 attempt 7 (owner authorization of 2026-11-28, "Intento 7: compatibilidad del oráculo SQLite con Android AOSP API 35"):
// derives the attempt 7 runner from the attempt 6 runner by exact substitutions (each anchor must appear exactly once), and writes
// the API 35 sequence. Only: attempt 7 workspace (r1h), identity and evidence paths; only the dedicated API 35 AVD; only the 32
// 1a.4B regressions. Every other check of the runner is unchanged. Never overwrites.
const fs = require('fs');
const dir = 'C:/sf-integrity-20261122/scripts/integrity/r1/';
let t = fs.readFileSync(dir + 'attempt6/run-android-integrity-r1-attempt6.ps1', 'utf8');
const REGRESSIONS = ['phase1a4b-register', 'phase1a4b-reversal', 'phase1a4b-guards', 'phase1a4b-idempotency', 'phase1a4b-atomicity', 'phase1a4b-unknown',
  'phase1a4b-unknown-restart', 'phase1a4a-creation', 'phase1a4a-lifecycle', 'phase1a4a-compatibility', 'phase1a4a-invariants', 'phase1a4a-atomicity',
  'phase1a4a-unknown', 'phase1a4a-unknown-restart', 'phase1a3b-upgrade', 'phase1a3b-startup-seed', 'phase1a3b-startup-upgrade', 'phase1a3b-upgrade-restart',
  'phase1a3b-migration-atomicity', 'phase1a3b-integrity', 'phase1a3b-flows', 'phase1a3a-identity', 'phase1a3a-atomicity', 'phase1a3a-unknown',
  'phase1a3a-unknown-restart', 'phase6b3-atomicity', 'phase1a2-atomicity-historical', 'phase1a2-statements', 'phase6b3-probes', 'phase6b3-unknown',
  'phase6b3-unknown-restart', 'phase6a-precision'];
if (REGRESSIONS.length !== 32 || new Set(REGRESSIONS).size !== 32) throw Error('32 unique regressions expected');
const allowedLine = t.split('\n').find(line => line.startsWith('$allowed=@('));
const before = JSON.parse('[' + allowedLine.slice('$allowed=@('.length, -1).replace(/'/g, '"') + ']');
if (!REGRESSIONS.every(name => before.includes(name))) throw Error('A regression is not allowed by the attempt 6 runner');
const substitutions = [
  ["[string]$Harness='C:/sf-integrity-r1g-20261122',", "[string]$Harness='C:/sf-integrity-r1h-20261128',"],
  ["if($Harness -ne 'C:/sf-integrity-r1g-20261122'){throw 'Only the integrity r1 attempt 6 synthetic workspace is authorized'}",
    "if($Harness -ne 'C:/sf-integrity-r1h-20261128'){throw 'Only the integrity r1 attempt 7 synthetic workspace is authorized'}"],
  ["if(-not (($Serial -eq 'emulator-5554') -or ($Serial -eq 'emulator-5556'))){throw 'Unrecognized serial'}",
    "if($Serial -ne 'emulator-5556'){throw 'Attempt 7: only the dedicated API 35 AVD (emulator-5556) is authorized'}"],
  [allowedLine, '$allowed=@(' + REGRESSIONS.map(name => "'" + name + "'").join(',') + ')'],
  ['if($Output -cne "C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/api$expectedApi/$Campaign"){throw \'Output path must be exact\'}',
    'if($Output -cne "C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt7/api$expectedApi/$Campaign"){throw \'Output path must be exact\'}'],
  ["'C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/authorization/apk-identity.json'",
    "'C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt7/authorization/apk-identity.json'"],
  ["(Get-FileHash -LiteralPath 'C:/sf-integrity-r1g-20261122/android/app/build/outputs/apk/release/app-release.apk' -Algorithm SHA256)",
    "(Get-FileHash -LiteralPath 'C:/sf-integrity-r1h-20261128/android/app/build/outputs/apk/release/app-release.apk' -Algorithm SHA256)"],
  ["(Get-FileHash -LiteralPath 'C:/sf-integrity-r1g-20261122/source-fingerprints.json' -Algorithm SHA256)",
    "(Get-FileHash -LiteralPath 'C:/sf-integrity-r1h-20261128/source-fingerprints.json' -Algorithm SHA256)"],
];
for (const [from, to] of substitutions) {
  const n = t.split(from).length - 1;
  if (n !== 1) throw Error('anchor found ' + n + ' times: ' + from.slice(0, 100));
  t = t.split(from).join(to);
}
if (/r1g-20261122|attempt6/.test(t.replace(/^#.*$/gm, ''))) throw Error('attempt 6 reference left outside comments');
t = '# Attempt 7 (from ../attempt6/run-android-integrity-r1-attempt6.ps1, by exact substitutions in\n' +
  '# C:/sf-cifix-validation-20261121/integrity-android/attempt7/derive-attempt7.cjs): attempt 7 workspace (r1h), identity and evidence\n' +
  '# paths; only emulator-5556 (dedicated AVD SmartFin_Integrity_Synthetic_API35, API 35); only the 32 1a.4B regressions.\n' +
  '# Every other check (isolation, attestation, APK, logcat, ADB failures, production package) is unchanged.\n' + t;
fs.writeFileSync(dir + 'attempt7/run-android-integrity-r1-attempt7.ps1', t, {flag: 'wx'});
const rest = REGRESSIONS.filter(name => name !== 'phase1a3b-flows');
const seq = `# Attempt 7, API 35 only (dedicated AVD SmartFin_Integrity_Synthetic_API35, emulator-5556), with the attempt 7 APK (the runner
# verifies APK and attestation). -Part flows: phase1a3b-flows alone (targeted run first). -Part rest: the other 31 1a.4B
# regressions, in the attempt 6 order. The restart campaigns keep the data of the campaign before them (PreserveData), as in
# run-all-integrity-r1-attempt6.ps1. Any failure throws: no later campaign runs, no retry, no rebuild.
param([Parameter(Mandatory=$true)][ValidateSet('flows','rest')][string]$Part)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\\sf-integrity-20261122'){throw 'Run from C:/sf-integrity-20261122'}
$runner='C:/sf-integrity-20261122/scripts/integrity/r1/attempt7/run-android-integrity-r1-attempt7.ps1'
$evidence='C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt7/api35'
$preserved=@('phase1a4b-unknown-restart','phase1a4a-unknown-restart','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3a-unknown-restart','phase6b3-unknown-restart')
$campaigns=if($Part -eq 'flows'){@('phase1a3b-flows')}else{@(${rest.map(name => "'" + name + "'").join(',')})}
foreach($campaign in $campaigns){
  & $runner -Serial emulator-5556 -Campaign $campaign -Output "$evidence/$campaign" -TimeoutMinutes 35 -PreserveData:($campaign -in $preserved)
}
Write-Output "Attempt 7 API 35 part \${Part}: $($campaigns.Count) campaign(s) passed."
`;
if (rest.length !== 31) throw Error('31 expected');
fs.writeFileSync(dir + 'attempt7/run-api35-attempt7.ps1', seq, {flag: 'wx'});
console.log('written attempt7/run-android-integrity-r1-attempt7.ps1 and attempt7/run-api35-attempt7.ps1');
