// C3A r10 reboot test on the HONOR (API 35) — PREPARATION ONLY. Derives the API 35 variants from the API 24 reboot tools
// that passed on the emulator, by exact, counted substitution over pinned sources. Orchestration, evidence paths and
// observation only: the harness, its assertions, the APK, production and the driver are untouched.
//  - run-android-c3a-r10-reboot-api35.ps1  <- run-android-c3a-r10-reboot.ps1 (serial pinned to AXCC6R3919012932, evidence dir)
//  - run-c3a-reboot-r10-api35.ps1          <- run-c3a-reboot-r10.ps1 (HONOR identity, two explicit consent switches, wait
//    for the owner's manual unlock (BOOT_COMPLETED is delivered only after it: the receiver is not directBootAware),
//    privacy-filtered boot observation of the synthetic uid only, bounded observation window, API 35 verdict)
//  - verify-reboot-r10-api35.cjs           <- verify-reboot-r10.cjs (HONOR identity; receiver/coordinator observation)
const fs = require('fs');
const crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dir = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
const EVIDENCE = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/android';
function derive(from, to, pinned, steps, forbidden) {
  const bytes = fs.readFileSync(dir + from);
  if (sha(bytes) !== pinned) throw Error('Pinned source changed: ' + from + ' ' + sha(bytes));
  let s = bytes.toString();
  for (const [a, b, n = 1] of steps) {
    const found = s.split(a).length - 1;
    if (found !== n) throw Error(`${to}: anchor found ${found} (expected ${n}): ${a.slice(0, 90)}`);
    s = s.split(a).join(b);
  }
  const code = s.split('\n').filter(line => !/^\s*(#|\/\/)/.test(line)).join('\n');
  for (const pattern of forbidden) if (pattern.test(code)) throw Error(to + ': forbidden content left: ' + pattern);
  if (fs.existsSync(dir + to)) { if (sha(s) === sha(fs.readFileSync(dir + to))) { console.log(to, 'already derived (identical)'); return; } throw Error(to + ' exists and differs'); }
  fs.writeFileSync(dir + to, s, {flag: 'wx'});
  console.log(to, sha(s));
}

derive('run-android-c3a-r10-reboot.ps1', 'run-android-c3a-r10-reboot-api35.ps1', '97f66d41890e36b283b863548f1aa5203892a74025a2926baf7e4f4bdb709cfd', [
  ['# C3A r10 REBOOT runner (derived from', '# C3A r10 REBOOT runner, API 35 (derived from run-android-c3a-r10-reboot.ps1 by a pinned, exact substitution: serial pinned to AXCC6R3919012932, evidence under android/reboot-api35-attempt1; nothing else changes). C3A r10 REBOOT runner (derived from'],
  [`[string]$Output='${EVIDENCE}/reboot-api24-attempt1/phasec3a-restart-stage',`, `[string]$Output='${EVIDENCE}/reboot-api35-attempt1/phasec3a-restart-stage',`],
  [`if($Serial -cne 'emulator-5554'){throw 'The reboot test is authorized only on emulator-5554'}`, `if($Serial -cne 'AXCC6R3919012932'){throw 'The API 35 reboot test is pinned to AXCC6R3919012932'}`],
  [`if($Output -cne "${EVIDENCE}/reboot-api24-attempt1/$Campaign"){throw 'Output path must be exact'}`, `if($Output -cne "${EVIDENCE}/reboot-api35-attempt1/$Campaign"){throw 'Output path must be exact'}`],
], [/reboot-api24-attempt1/, /-cne 'emulator-5554'/]);

derive('run-c3a-reboot-r10.ps1', 'run-c3a-reboot-r10-api35.ps1', '7336d35fbbb1654a62f5b7c0cfdfd3af066e9b44b4722c9ce0266f67065a023e', [
  ['# C3A r10 manual reboot test, API 24 emulator ONLY (derived procedure of the r10',
    `# C3A r10 manual reboot test, HONOR API 35 ONLY (derived from run-c3a-reboot-r10.ps1 by exact substitution; PREPARED, NOT RUN).
# Gate A (stage A) and gate B (the reboot) run only with BOTH -OwnerReady (the phone's owner confirmed that a full reboot
# is acceptable now and no critical task is running) and -RebootAuthorized (the separate written authorization exists).
# After the reboot the owner unlocks the phone by hand (the runner never enters a credential): the recovery receiver is not
# directBootAware, so BOOT_COMPLETED and the app's credential-encrypted storage exist only after that first unlock. Boot
# observation keeps ONLY lines of the synthetic uid (tag SmartFin5E3) and ActivityManager lines naming the synthetic package;
# it never collects general logs of other apps. A bounded observation window waits for the receiver's own completion line;
# its absence is recorded, never inferred or provoked.
# Derived text of the API 24 runner follows. C3A r10 manual reboot test, API 24 emulator ONLY (derived procedure of the r10`],
  [`param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api)`,
    `param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api,[switch]$OwnerReady,[switch]$RebootAuthorized)`],
  [`if($Serial -cne 'emulator-5554' -or $Api -ne 24){throw 'The reboot test is authorized only on emulator-5554 (API 24)'}`,
    `if($Serial -cne 'AXCC6R3919012932' -or $Api -ne 35){throw 'The API 35 reboot test is pinned to AXCC6R3919012932 (API 35)'}
if(-not ($OwnerReady -and $RebootAuthorized)){throw 'Gate: -OwnerReady and -RebootAuthorized are both required (separate written authorization for the physical reboot)'}`],
  [`/reboot-api24-attempt1'`, `/reboot-api35-attempt1'`],
  [`    avd=((& adb -s $Serial emu avd name | ForEach-Object {$_.Trim()} | Where-Object {$_}) -join ':');`,
    `    model=(Adb-Text @('shell','getprop','ro.product.model'));
    userState=(((& adb -s $Serial shell dumpsys user) -split "\`n" | Where-Object {$_ -match '^\\s*State:'} | Select-Object -First 1 | ForEach-Object Trim) -join '');`],
  [`# Stage A: kept alive so that the reboot (not a force-stop) ends the process.`,
    `$identity=Get-Content -LiteralPath 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/authorization/apk-identity.json' -Raw | ConvertFrom-Json
if($identity.sha256 -ne '0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a' -or $identity.attestationSha256 -ne '1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe'){throw 'Not the frozen r10 APK identity'}
if((Adb-Text @('shell','getprop','ro.product.model')) -ne 'CRT-NX3'){throw 'HONOR identity mismatch'}
# Stage A: kept alive so that the reboot (not a force-stop) ends the process.`],
  [`if(-not $booted){throw 'The emulator did not complete its boot'}`,
    `if(-not $booted){throw 'The device did not complete its boot'}
# The owner unlocks the phone by hand; BOOT_COMPLETED (credential-encrypted storage) only follows that first unlock.
Write-Output 'Waiting for the owner to unlock the phone manually (up to 15 minutes)...'
$deadline=(Get-Date).AddMinutes(15); $unlocked=$false
while((Get-Date) -lt $deadline){
  if((((& adb -s $Serial shell dumpsys user 2>$null) -split "\`n") | Where-Object {$_ -match '^\\s*State:\\s*RUNNING_UNLOCKED'})){$unlocked=$true;break}
  Start-Sleep -Seconds 3
}
if(-not $unlocked){throw 'The phone was not unlocked after the reboot'}`],
  [`# Boot-time messages of the synthetic package only (receiver / recovery observation), before stage B starts.
((& adb -s $Serial logcat -d -v threadtime) | Select-String -SimpleMatch 'snapshot5b2','SmartFin','Phase5E3','BOOT_COMPLETED' | ForEach-Object Line) |
  Set-Content -LiteralPath "$evidence/reboot/boot-logcat-synthetic.txt" -Encoding utf8`,
    `# Boot observation, synthetic package only. Its uid (from the package manager) filters the SmartFin5E3 lines; the
# ActivityManager lines are kept only when they name the synthetic package. Bounded window: up to 120 s for the receiver's
# own completion line (receiver.recover:), then the absence is recorded. Nothing is invoked, enabled or disabled.
$appId=[regex]::Match((Adb-Text @('shell','dumpsys','package',$package)),'(?:userId|appId)=(\\d+)').Groups[1].Value
if(-not $appId){throw 'Synthetic uid unknown'}
$uidName='u0_a' + ([int]$appId - 10000)
function Synthetic-Observe { @((& adb -s $Serial logcat -d -v threadtime -v uid -s SmartFin5E3:I) | Where-Object {$_ -match ('\\s(' + $appId + '|' + $uidName + ')\\s')}) }
$deadline=(Get-Date).AddSeconds(120); $observed=@()
while((Get-Date) -lt $deadline){
  $observed=Synthetic-Observe
  if(($observed -join "\`n") -match 'receiver\\.recover:'){break}
  Start-Sleep -Seconds 3
}
$observed | Set-Content -LiteralPath "$evidence/reboot/boot-receiver-observe.txt" -Encoding utf8
@((& adb -s $Serial logcat -d -v threadtime -b main -b system -s ActivityManager:I) | Where-Object {$_ -match [regex]::Escape($package)}) |
  Set-Content -LiteralPath "$evidence/reboot/boot-activitymanager-synthetic.txt" -Encoding utf8
Write-Json "$evidence/reboot/observation.json" ([ordered]@{uid=$appId;uidName=$uidName;receiverStart=(($observed -join "\`n") -match 'receiver\\.start:android\\.intent\\.action\\.BOOT_COMPLETED');
  receiverRecover=(($observed -join "\`n") -match 'receiver\\.recover:');syntheticPidAfterObservation=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim();
  observedAt=(Get-Date).ToUniversalTime().ToString('o')})`],
  [`& node "$tools/verify-reboot-r10.cjs" "$evidence"`, `& node "$tools/verify-reboot-r10-api35.cjs" "$evidence"`],
  [`& "$tools/run-android-c3a-r10-reboot.ps1"`, `& "$tools/run-android-c3a-r10-reboot-api35.ps1"`, 2],
], [/reboot-api24-attempt1/, /'emulator-5554'/, /emu avd name/, /verify-reboot-r10\.cjs/, /Select-String -SimpleMatch 'snapshot5b2','SmartFin'/, /\badb\b[^\n]*\breboot\b[^\n]*-s (?!\$Serial)/]);

derive('verify-reboot-r10.cjs', 'verify-reboot-r10-api35.cjs', '72a140a735fdc8015066e38e117078076317303d79b028f9ca284339ff68f0cc', [
  [`// C3A r10 manual reboot test: host verdict`, `// C3A r10 manual reboot test, HONOR API 35 (derived from verify-reboot-r10.cjs by exact substitution): same rules plus the
// device identity of the HONOR and the observation of the recovery receiver and of the coordinator after the boot. The
// receiver is never required to run: its absence is recorded. When it ran, its database connection must come after a
// coordinator permit. Stage B events are the native coordinator events of the stage B process (Phase5B2Probe), drained by
// the campaign at its end, so a receiver run in that same process appears before the first JS owner.
// C3A r10 manual reboot test: host verdict`],
  [`  check(before.serial === 'emulator-5554' && after.serial === 'emulator-5554' && before.api === '24' && after.api === '24', 'Not the authorized emulator');`,
    `  check(before.serial === 'AXCC6R3919012932' && after.serial === 'AXCC6R3919012932' && before.api === '35' && after.api === '35' &&
    before.model === 'CRT-NX3' && after.model === 'CRT-NX3', 'Not the authorized HONOR');
  check(/RUNNING_UNLOCKED/.test(String(after.userState || '')), 'The phone was not unlocked after the reboot');`],
  [`  return {approved: failures.length === 0, failures,`, `  const receiver = receiverObservation(dir, b, check);
  return {approved: failures.length === 0, failures, receiver,`],
  [`function verdict(dir) {`, `/** Receiver / coordinator observation after the boot. Never infers a run from the boot alone. */
function receiverObservation(dir, b, check) {
  let lines = [];
  try { lines = fs.readFileSync(path.join(dir, 'reboot/boot-receiver-observe.txt'), 'utf8').replace(/^\\uFEFF/, '').split(/\\r?\\n/).filter(Boolean); }
  catch { check(false, 'Boot observation missing'); }
  const started = lines.filter(line => /receiver\\.start:android\\.intent\\.action\\.BOOT_COMPLETED/.test(line));
  const recovered = lines.filter(line => /receiver\\.recover:/.test(line));
  const names = (b && Array.isArray(b.events) ? b.events : []).map(event => String(event.event || ''));
  const owner = names.indexOf('owner.acquired');
  const before = owner < 0 ? names : names.slice(0, owner);
  const nativeConnection = before.findIndex(name => name.startsWith('connection:'));
  const nativePermit = before.findIndex(name => name === 'participant.independent' || name === 'participant.borrowed');
  // A native connection before JS must follow a coordinator permit (no opener outside the coordinator).
  if (nativeConnection >= 0) check(nativePermit >= 0 && nativePermit < nativeConnection, 'A native connection before JS without a coordinator permit');
  for (let i = 0; i < names.length; i++) if (names[i].startsWith('connection:'))
    check(names.slice(0, i).some(name => /^participant\\.|^owner\\.acquired$/.test(name)), 'A database connection without a preceding coordinator permit');
  const ran = started.length > 0 && recovered.length > 0;
  return {bootCompletedReceived: started.length > 0, receiverRecoverLines: recovered.map(line => line.slice(line.indexOf('receiver.recover:'))),
    nativeOpenBeforeJs: nativeConnection >= 0, coordinatorPermitBeforeNativeOpen: nativeConnection >= 0 ? nativePermit >= 0 && nativePermit < nativeConnection : null,
    firstJsOwnerIndex: owner, stageBEventsBeforeJs: before,
    conclusion: ran ? (nativeConnection >= 0 ? (nativePermit >= 0 && nativePermit < nativeConnection ? 'receiver ran after BOOT_COMPLETED and opened through the coordinator before JS' : 'receiver ran after BOOT_COMPLETED and opened WITHOUT a preceding coordinator permit (refused)') : 'receiver ran after BOOT_COMPLETED; its open is not in the stage B process events (other process)')
      : 'receiver run not observed: only the guarantees checked by the campaigns apply'};
}

function verdict(dir) {`],
], [/'emulator-5554'/, /before\.api === '24'/]);
