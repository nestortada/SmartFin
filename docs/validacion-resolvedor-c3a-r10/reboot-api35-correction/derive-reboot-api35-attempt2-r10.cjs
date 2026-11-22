// C3A r10 reboot test on the HONOR (API 35), attempt 2 — PREPARATION ONLY (tools corrected after attempt 1; nothing run).
// Exact, counted substitutions over the pinned attempt-1 tools. Orchestration and verification only.
//  - run-android-c3a-r10-reboot-api35-attempt2.ps1 <- run-android-c3a-r10-reboot-api35.ps1: evidence dir attempt2.
//  - run-c3a-reboot-r10-api35-attempt2.ps1         <- run-c3a-reboot-r10-api35.ps1:
//      * evidence dir attempt2; campaign runner attempt2; verdict v2 (A and B separate);
//      * PRE-REBOOT observability gate: with the stage A process alive, `logcat -d --pid <pid>` must return lines of that
//        pid; otherwise the source is 'unavailable' and the runner STOPS BEFORE THE REBOOT, unless -ConclusionAOnly (an
//        authorization that accepts conclusion B as unavailable) is passed;
//      * boot observation with `-v epoch -v uid` (boot-correlated lines) written ALWAYS by write-boot-observation-r10.ps1
//        (attempt 1 lost its files: an empty array piped into Set-Content writes nothing); capture failures -> incomplete.
const fs = require('fs');
const crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dir = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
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

derive('run-android-c3a-r10-reboot-api35.ps1', 'run-android-c3a-r10-reboot-api35-attempt2.ps1', '579d400a582f5185152ea51076706afeeff67eeb757a7e7114ecde9ef576d23a', [
  ['# C3A r10 REBOOT runner, API 35 (derived from', '# C3A r10 REBOOT runner, API 35, ATTEMPT 2 (derived from run-android-c3a-r10-reboot-api35.ps1 by exact substitution: evidence under android/reboot-api35-attempt2; nothing else changes). C3A r10 REBOOT runner, API 35 (derived from'],
  ['/reboot-api35-attempt1/', '/reboot-api35-attempt2/', 2],
], [/reboot-api35-attempt1/]);

derive('run-c3a-reboot-r10-api35.ps1', 'run-c3a-reboot-r10-api35-attempt2.ps1', '75e572c3718bad0a1ad256c451665739975f52c832b329a6ea3ad165766db4f0', [
  ['# C3A r10 manual reboot test, HONOR API 35 ONLY (derived from run-c3a-reboot-r10.ps1 by',
    `# C3A r10 manual reboot test, HONOR API 35, ATTEMPT 2 (derived from run-c3a-reboot-r10-api35.ps1 by exact substitution;
# PREPARED, NOT RUN). Corrections after attempt 1: pre-reboot observability gate (stops before the reboot when the log
# source is not visible for the synthetic app, unless -ConclusionAOnly), boot observation always written with a structured
# status (write-boot-observation-r10.ps1), boot-correlated lines (-v epoch), verdict v2 (conclusions A and B separate).
# Attempt-1 text follows. C3A r10 manual reboot test, HONOR API 35 ONLY (derived from run-c3a-reboot-r10.ps1 by`],
  [`[switch]$OwnerReady,[switch]$RebootAuthorized)`, `[switch]$OwnerReady,[switch]$RebootAuthorized,[switch]$ConclusionAOnly)`],
  [`/reboot-api35-attempt1'`, `/reboot-api35-attempt2'`],
  [`& "$tools/run-android-c3a-r10-reboot-api35.ps1"`, `& "$tools/run-android-c3a-r10-reboot-api35-attempt2.ps1"`, 2],
  [`Write-Json "$evidence/reboot/before.json" $before
`, `Write-Json "$evidence/reboot/before.json" $before
# Pre-reboot observability gate: does adb logcat return lines of the live synthetic process at all? (On attempt 1 every
# HONOR capture had a single header line.) Decided BEFORE the reboot, never discovered after it.
$probeOk=$true
try { $probe=@((& adb -s $Serial logcat -d -v epoch -v uid --pid $before.syntheticPid) | Where-Object {$_ -match ('\\s' + $before.syntheticPid + '\\s')}) } catch { $probeOk=$false; $probe=@() }
$sourceVisible=($probeOk -and $probe.Count -gt 0)
Write-Json "$evidence/reboot/observation-preflight.json" ([ordered]@{probe='adb logcat -d -v epoch -v uid --pid <stage A pid>';pid=$before.syntheticPid;
  commandOk=$probeOk;linesOfPid=$probe.Count;sourceVisible=$sourceVisible;conclusionAOnly=[bool]$ConclusionAOnly;at=(Get-Date).ToUniversalTime().ToString('o')})
if(-not $sourceVisible -and -not $ConclusionAOnly){throw 'Observation source unavailable for the synthetic app: stopping BEFORE the reboot (conclusion B cannot be observed with this APK; -ConclusionAOnly requires an authorization that accepts it)'}
`],
  [`function Synthetic-Observe { @((& adb -s $Serial logcat -d -v threadtime -v uid -s SmartFin5E3:I) | Where-Object {$_ -match ('\\s(' + $appId + '|' + $uidName + ')\\s')}) }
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
  observedAt=(Get-Date).ToUniversalTime().ToString('o')})`,
    `function Synthetic-Observe { @((& adb -s $Serial logcat -d -v epoch -v uid -s SmartFin5E3:I) | Where-Object {$_ -match ('\\s(' + $appId + '|' + $uidName + ')\\s')}) }
$bootStartEpoch=[DateTimeOffset]::Parse($after.at).ToUnixTimeMilliseconds()/1000.0 - [double](($after.uptime -split '\\s+')[0])
$captureOk=$true; $observed=@(); $activity=@()
try {
  $deadline=(Get-Date).AddSeconds(120)
  while((Get-Date) -lt $deadline){
    $observed=Synthetic-Observe
    if(-not $sourceVisible -or (($observed -join "\`n") -match 'receiver\\.recover:')){break}
    Start-Sleep -Seconds 3
  }
  $activity=@((& adb -s $Serial logcat -d -v epoch -b main -b system -s ActivityManager:I) | Where-Object {$_ -match [regex]::Escape($package)})
} catch { $captureOk=$false }
& "$tools/write-boot-observation-r10.ps1" -Directory "$evidence/reboot" -ReceiverLines $observed -ActivityManagerLines $activity -SourceVisible $sourceVisible -CaptureOk $captureOk -BootStartEpoch $bootStartEpoch -Uid $appId`],
  [`& node "$tools/verify-reboot-r10-api35.cjs" "$evidence"
if($LASTEXITCODE -ne 0){throw 'Reboot verdict not approved (see verdict.json)'}`,
    `& node "$tools/verify-reboot-r10-api35-v2.cjs" "$evidence"
if($LASTEXITCODE -ne 0){throw 'Reboot verdict v2 not approved (see verdict-v2.json)'}`],
], [/reboot-api35-attempt1/, /verify-reboot-r10-api35\.cjs/, /\| Set-Content -LiteralPath "\$evidence\/reboot\/boot-/, /'emulator-5554'/]);
