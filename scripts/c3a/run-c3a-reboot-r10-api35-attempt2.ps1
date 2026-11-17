# C3A r10 manual reboot test, HONOR API 35, ATTEMPT 2 (derived from run-c3a-reboot-r10-api35.ps1 by exact substitution;
# PREPARED, NOT RUN). Corrections after attempt 1: pre-reboot observability gate (stops before the reboot when the log
# source is not visible for the synthetic app, unless -ConclusionAOnly), boot observation always written with a structured
# status (write-boot-observation-r10.ps1), boot-correlated lines (-v epoch), verdict v2 (conclusions A and B separate).
# Attempt-1 text follows. C3A r10 manual reboot test, HONOR API 35 ONLY (derived from run-c3a-reboot-r10.ps1 by exact substitution; PREPARED, NOT RUN).
# Gate A (stage A) and gate B (the reboot) run only with BOTH -OwnerReady (the phone's owner confirmed that a full reboot
# is acceptable now and no critical task is running) and -RebootAuthorized (the separate written authorization exists).
# After the reboot the owner unlocks the phone by hand (the runner never enters a credential): the recovery receiver is not
# directBootAware, so BOOT_COMPLETED and the app's credential-encrypted storage exist only after that first unlock. Boot
# observation keeps ONLY lines of the synthetic uid (tag SmartFin5E3) and ActivityManager lines naming the synthetic package;
# it never collects general logs of other apps. A bounded observation window waits for the receiver's own completion line;
# its absence is recorded, never inferred or provoked.
# Derived text of the API 24 runner follows. C3A r10 manual reboot test, API 24 emulator ONLY (derived procedure of the r10 two-stage runners; synthetic package only).
# Run from the LF source checkout C:/sf-c3a-r10-src. One attempt: phasec3a-restart-stage (clean synthetic package; the
# campaign runner clears ONLY com.smartfin.snapshot5b2.tests; kept alive with -KeepRunning so the package is never left
# "stopped") -> boot identity before (boot_id, uptime, boot_count, PID) -> ONE `adb -s emulator-5554 reboot` (real guest OS
# reboot: no wipe-data, no snapshot, no adb server restart) -> wait for sys.boot_completed=1 -> boot identity after (a real
# reboot requires a new boot_id, a higher boot_count and a smaller uptime) -> phasec3a-reboot-verify with -PreserveData
# (no pm clear) and -NoForceStop (a process the boot receiver may have started is not killed mid-recovery) -> host verdict
# (verify-reboot-r10.cjs). Stops at the first failure: no retry, no second reboot, no rebuild, no change. Never targets the
# HONOR, never touches com.smartfin.
param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api,[switch]$OwnerReady,[switch]$RebootAuthorized,[switch]$ConclusionAOnly)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-c3a-r10-src'){throw 'Run from the LF source checkout C:/sf-c3a-r10-src'}
if($Serial -cne 'AXCC6R3919012932' -or $Api -ne 35){throw 'The API 35 reboot test is pinned to AXCC6R3919012932 (API 35)'}
if(-not ($OwnerReady -and $RebootAuthorized)){throw 'Gate: -OwnerReady and -RebootAuthorized are both required (separate written authorization for the physical reboot)'}
$tools='C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a'
$evidence='C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/android/reboot-api35-attempt2'
$package='com.smartfin.snapshot5b2.tests'
if(Test-Path -LiteralPath $evidence){throw 'Reboot evidence exists; do not overwrite'}
New-Item -ItemType Directory -Path "$evidence/reboot" -Force | Out-Null
function Write-Json([string]$Path,$Value){[System.IO.File]::WriteAllText($Path,($Value | ConvertTo-Json -Depth 6),[System.Text.UTF8Encoding]::new($false))}
function Adb-Text([string[]]$Arguments){$r=& adb -s $Serial @Arguments 2>&1; if($LASTEXITCODE -ne 0){throw "ADB failed: $($Arguments -join ' '): $r"}; return (($r -join "`n").Trim())}
function Boot-Identity([string]$Label){
  [ordered]@{label=$Label;at=(Get-Date).ToUniversalTime().ToString('o');serial=$Serial;api=(Adb-Text @('shell','getprop','ro.build.version.sdk'));
    model=(Adb-Text @('shell','getprop','ro.product.model'));
    userState=(((& adb -s $Serial shell dumpsys user) -split "`n" | Where-Object {$_ -match '^\s*State:'} | Select-Object -First 1 | ForEach-Object Trim) -join '');
    bootId=(Adb-Text @('shell','cat','/proc/sys/kernel/random/boot_id'));bootCount=(Adb-Text @('shell','settings','get','global','boot_count'));
    uptime=(Adb-Text @('shell','cat','/proc/uptime'));bootCompleted=(Adb-Text @('shell','getprop','sys.boot_completed'));
    syntheticPid=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim()}
}

$identity=Get-Content -LiteralPath 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/authorization/apk-identity.json' -Raw | ConvertFrom-Json
if($identity.sha256 -ne '0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a' -or $identity.attestationSha256 -ne '1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe'){throw 'Not the frozen r10 APK identity'}
if((Adb-Text @('shell','getprop','ro.product.model')) -ne 'CRT-NX3'){throw 'HONOR identity mismatch'}
# Stage A: kept alive so that the reboot (not a force-stop) ends the process.
& "$tools/run-android-c3a-r10-reboot-api35-attempt2.ps1" -Serial $Serial -Campaign 'phasec3a-restart-stage' -Output "$evidence/phasec3a-restart-stage" -KeepRunning
$stageA="$evidence/phasec3a-restart-stage/result.json"
if(-not (Test-Path -LiteralPath $stageA)){throw 'Stage A evidence missing'}
$before=Boot-Identity 'before-reboot'
$before['stageASha256']=(Get-FileHash -LiteralPath $stageA -Algorithm SHA256).Hash.ToLowerInvariant()
if(-not $before.syntheticPid){throw 'Stage A process not alive before the reboot'}
Write-Json "$evidence/reboot/before.json" $before
# Pre-reboot observability gate: does adb logcat return lines of the live synthetic process at all? (On attempt 1 every
# HONOR capture had a single header line.) Decided BEFORE the reboot, never discovered after it.
$probeOk=$true
try { $probe=@((& adb -s $Serial logcat -d -v epoch -v uid --pid $before.syntheticPid) | Where-Object {$_ -match ('\s' + $before.syntheticPid + '\s')}) } catch { $probeOk=$false; $probe=@() }
$sourceVisible=($probeOk -and $probe.Count -gt 0)
Write-Json "$evidence/reboot/observation-preflight.json" ([ordered]@{probe='adb logcat -d -v epoch -v uid --pid <stage A pid>';pid=$before.syntheticPid;
  commandOk=$probeOk;linesOfPid=$probe.Count;sourceVisible=$sourceVisible;conclusionAOnly=[bool]$ConclusionAOnly;at=(Get-Date).ToUniversalTime().ToString('o')})
if(-not $sourceVisible -and -not $ConclusionAOnly){throw 'Observation source unavailable for the synthetic app: stopping BEFORE the reboot (conclusion B cannot be observed with this APK; -ConclusionAOnly requires an authorization that accepts it)'}

# The single reboot of the authorized emulator.
& adb -s $Serial reboot
if($LASTEXITCODE -ne 0){throw 'adb reboot failed'}
& adb -s $Serial wait-for-device
if($LASTEXITCODE -ne 0){throw 'wait-for-device failed'}
$deadline=(Get-Date).AddMinutes(8); $booted=$false
while((Get-Date) -lt $deadline){
  if((((& adb -s $Serial shell getprop sys.boot_completed 2>$null) -join '').Trim()) -eq '1'){$booted=$true;break}
  Start-Sleep -Seconds 3
}
if(-not $booted){throw 'The device did not complete its boot'}
# The owner unlocks the phone by hand; BOOT_COMPLETED (credential-encrypted storage) only follows that first unlock.
Write-Output 'Waiting for the owner to unlock the phone manually (up to 15 minutes)...'
$deadline=(Get-Date).AddMinutes(15); $unlocked=$false
while((Get-Date) -lt $deadline){
  if((((& adb -s $Serial shell dumpsys user 2>$null) -split "`n") | Where-Object {$_ -match '^\s*State:\s*RUNNING_UNLOCKED'})){$unlocked=$true;break}
  Start-Sleep -Seconds 3
}
if(-not $unlocked){throw 'The phone was not unlocked after the reboot'}
$after=Boot-Identity 'after-reboot'
Write-Json "$evidence/reboot/after.json" $after
if($after.bootId -eq $before.bootId -or [int]$after.bootCount -le [int]$before.bootCount -or [double](($after.uptime -split '\s+')[0]) -ge [double](($before.uptime -split '\s+')[0])){
  throw 'No real system reboot observed (boot_id, boot_count or uptime)'}
# Boot observation, synthetic package only. Its uid (from the package manager) filters the SmartFin5E3 lines; the
# ActivityManager lines are kept only when they name the synthetic package. Bounded window: up to 120 s for the receiver's
# own completion line (receiver.recover:), then the absence is recorded. Nothing is invoked, enabled or disabled.
$appId=[regex]::Match((Adb-Text @('shell','dumpsys','package',$package)),'(?:userId|appId)=(\d+)').Groups[1].Value
if(-not $appId){throw 'Synthetic uid unknown'}
$uidName='u0_a' + ([int]$appId - 10000)
function Synthetic-Observe { @((& adb -s $Serial logcat -d -v epoch -v uid -s SmartFin5E3:I) | Where-Object {$_ -match ('\s(' + $appId + '|' + $uidName + ')\s')}) }
$bootStartEpoch=[DateTimeOffset]::Parse($after.at).ToUnixTimeMilliseconds()/1000.0 - [double](($after.uptime -split '\s+')[0])
$captureOk=$true; $observed=@(); $activity=@()
try {
  $deadline=(Get-Date).AddSeconds(120)
  while((Get-Date) -lt $deadline){
    $observed=Synthetic-Observe
    if(-not $sourceVisible -or (($observed -join "`n") -match 'receiver\.recover:')){break}
    Start-Sleep -Seconds 3
  }
  $activity=@((& adb -s $Serial logcat -d -v epoch -b main -b system -s ActivityManager:I) | Where-Object {$_ -match [regex]::Escape($package)})
} catch { $captureOk=$false }
& "$tools/write-boot-observation-r10.ps1" -Directory "$evidence/reboot" -ReceiverLines $observed -ActivityManagerLines $activity -SourceVisible $sourceVisible -CaptureOk $captureOk -BootStartEpoch $bootStartEpoch -Uid $appId
$pm=Adb-Text @('shell','pm','path',$package)
if($pm -notmatch 'base\.apk'){throw 'Synthetic package missing after the reboot'}

# Stage B: new boot, same data (no pm clear); the process the boot receiver may have started is kept.
& "$tools/run-android-c3a-r10-reboot-api35-attempt2.ps1" -Serial $Serial -Campaign 'phasec3a-reboot-verify' -Output "$evidence/phasec3a-reboot-verify" -PreserveData -NoForceStop
& node "$tools/verify-reboot-r10-api35-v2.cjs" "$evidence"
if($LASTEXITCODE -ne 0){throw 'Reboot verdict v2 not approved (see verdict-v2.json)'}
Write-Output "Reboot test approved on $Serial."
