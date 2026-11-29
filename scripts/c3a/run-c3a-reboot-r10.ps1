# C3A r10 manual reboot test, API 24 emulator ONLY (derived procedure of the r10 two-stage runners; synthetic package only).
# Run from the LF source checkout C:/sf-c3a-r10-src. One attempt: phasec3a-restart-stage (clean synthetic package; the
# campaign runner clears ONLY com.smartfin.snapshot5b2.tests; kept alive with -KeepRunning so the package is never left
# "stopped") -> boot identity before (boot_id, uptime, boot_count, PID) -> ONE `adb -s emulator-5554 reboot` (real guest OS
# reboot: no wipe-data, no snapshot, no adb server restart) -> wait for sys.boot_completed=1 -> boot identity after (a real
# reboot requires a new boot_id, a higher boot_count and a smaller uptime) -> phasec3a-reboot-verify with -PreserveData
# (no pm clear) and -NoForceStop (a process the boot receiver may have started is not killed mid-recovery) -> host verdict
# (verify-reboot-r10.cjs). Stops at the first failure: no retry, no second reboot, no rebuild, no change. Never targets the
# HONOR, never touches com.smartfin.
param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-c3a-r10-src'){throw 'Run from the LF source checkout C:/sf-c3a-r10-src'}
if($Serial -cne 'emulator-5554' -or $Api -ne 24){throw 'The reboot test is authorized only on emulator-5554 (API 24)'}
$tools='C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a'
$evidence='C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/android/reboot-api24-attempt1'
$package='com.smartfin.snapshot5b2.tests'
if(Test-Path -LiteralPath $evidence){throw 'Reboot evidence exists; do not overwrite'}
New-Item -ItemType Directory -Path "$evidence/reboot" -Force | Out-Null
function Write-Json([string]$Path,$Value){[System.IO.File]::WriteAllText($Path,($Value | ConvertTo-Json -Depth 6),[System.Text.UTF8Encoding]::new($false))}
function Adb-Text([string[]]$Arguments){$r=& adb -s $Serial @Arguments 2>&1; if($LASTEXITCODE -ne 0){throw "ADB failed: $($Arguments -join ' '): $r"}; return (($r -join "`n").Trim())}
function Boot-Identity([string]$Label){
  [ordered]@{label=$Label;at=(Get-Date).ToUniversalTime().ToString('o');serial=$Serial;api=(Adb-Text @('shell','getprop','ro.build.version.sdk'));
    avd=((& adb -s $Serial emu avd name | ForEach-Object {$_.Trim()} | Where-Object {$_}) -join ':');
    bootId=(Adb-Text @('shell','cat','/proc/sys/kernel/random/boot_id'));bootCount=(Adb-Text @('shell','settings','get','global','boot_count'));
    uptime=(Adb-Text @('shell','cat','/proc/uptime'));bootCompleted=(Adb-Text @('shell','getprop','sys.boot_completed'));
    syntheticPid=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim()}
}

# Stage A: kept alive so that the reboot (not a force-stop) ends the process.
& "$tools/run-android-c3a-r10-reboot.ps1" -Serial $Serial -Campaign 'phasec3a-restart-stage' -Output "$evidence/phasec3a-restart-stage" -KeepRunning
$stageA="$evidence/phasec3a-restart-stage/result.json"
if(-not (Test-Path -LiteralPath $stageA)){throw 'Stage A evidence missing'}
$before=Boot-Identity 'before-reboot'
$before['stageASha256']=(Get-FileHash -LiteralPath $stageA -Algorithm SHA256).Hash.ToLowerInvariant()
if(-not $before.syntheticPid){throw 'Stage A process not alive before the reboot'}
Write-Json "$evidence/reboot/before.json" $before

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
if(-not $booted){throw 'The emulator did not complete its boot'}
$after=Boot-Identity 'after-reboot'
Write-Json "$evidence/reboot/after.json" $after
if($after.bootId -eq $before.bootId -or [int]$after.bootCount -le [int]$before.bootCount -or [double](($after.uptime -split '\s+')[0]) -ge [double](($before.uptime -split '\s+')[0])){
  throw 'No real system reboot observed (boot_id, boot_count or uptime)'}
# Boot-time messages of the synthetic package only (receiver / recovery observation), before stage B starts.
((& adb -s $Serial logcat -d -v threadtime) | Select-String -SimpleMatch 'snapshot5b2','SmartFin','Phase5E3','BOOT_COMPLETED' | ForEach-Object Line) |
  Set-Content -LiteralPath "$evidence/reboot/boot-logcat-synthetic.txt" -Encoding utf8
$pm=Adb-Text @('shell','pm','path',$package)
if($pm -notmatch 'base\.apk'){throw 'Synthetic package missing after the reboot'}

# Stage B: new boot, same data (no pm clear); the process the boot receiver may have started is kept.
& "$tools/run-android-c3a-r10-reboot.ps1" -Serial $Serial -Campaign 'phasec3a-reboot-verify' -Output "$evidence/phasec3a-reboot-verify" -PreserveData -NoForceStop
& node "$tools/verify-reboot-r10.cjs" "$evidence"
if($LASTEXITCODE -ne 0){throw 'Reboot verdict not approved (see verdict.json)'}
Write-Output "Reboot test approved on $Serial."
