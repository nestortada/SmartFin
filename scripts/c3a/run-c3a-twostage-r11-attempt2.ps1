# C3A r11 attempt 2 (from run-c3a-twostage-r11.ps1: attempt 2 runner and evidence path only).
# C3A r11 two-process runner (derived from run-c3a-twostage-r10.ps1 by exact substitutions; adds the hotjournal pair: stage A holds
# an uncommitted transaction, the verified force-stop kills that process, stage B runs with -PreserveData). The adoption pairs keep
# the r10 joint verdict (verify-twostage-r10.cjs, read only, unchanged). # C3A r10 two-process runner (derived from run-c3a-twostage-r8.ps1; same procedure; the joint verdict is verify-twostage-r10.cjs: the r8 verdict plus the stage A android_metadata record). C3A r8 two-process runner (derived from run-c3a-twostage-r7.ps1; same procedure; the joint verdict is verify-twostage-r8.cjs: the r4 verdict plus the r8 adoption rules). C3A r7 two-process runner (derived from run-c3a-twostage-r6.ps1; same procedure and verifier). C3A r6 two-process runner (derived from run-c3a-twostage-r5.ps1; same procedure and verifier). C3A r5 two-process runner (derived from run-c3a-twostage-r4.ps1; same procedure and verifier). C3A r4 two-process runner (adoption of a pre-C3A installation in two real Android processes). Synthetic package only.
# Run from the LF checkout C:/sf-cifix-20261121. Per pair: stage A (clean synthetic package; the campaign runner clears
# ONLY com.smartfin.snapshot5b2.tests) -> host pulls and hashes the stage A evidence -> am force-stop of the synthetic
# package, verified with pidof and ps (no arbitrary wait) -> host copy pushed back to the app's external files dir ->
# relaunch (am start) for stage B with -PreserveData (no pm clear, no uninstall) -> host joint verdict. Stops at the first
# failure: no retry, no rebuild, no change.
# Effects of force-stop: the process dies, pending alarms and WorkManager work of the synthetic package are cancelled and
# the package is left in the "stopped" state until am start relaunches it. Stage B does not depend on alarms or WorkManager
# (recovery is disabled by the harness, as in every C3A campaign).
param(
  [Parameter(Mandatory=$true)][string]$Serial,
  [Parameter(Mandatory=$true)][int]$Api,
  [Parameter(Mandatory=$true)][ValidateSet('adopt','adopt-wal','same-process','hotjournal')][string]$Pair
)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-cifix-20261121'){throw 'Run from the LF checkout C:/sf-cifix-20261121'}
if(-not (($Serial -eq 'emulator-5554' -and $Api -eq 24) -or ($Serial -eq 'AXCC6R3919012932' -and $Api -eq 35))){throw 'Only the two authorized targets are supported'}
$tools='C:/sf-cifix-20261121/scripts/c3a'
$evidence="C:/sf-cifix-20261121/docs/validacion-resolvedor-c3a-r11/attempt2/android/api$Api"
$pairs=@{
  'adopt'=@('phasec3a-js-adopt-stage','phasec3a-js-adopt-verify')
  'adopt-wal'=@('phasec3a-js-adopt-wal-stage','phasec3a-js-adopt-wal-verify')
  'same-process'=@('phasec3a-js-adopt-same-process','phasec3a-js-adopt-same-process-restart')
  'hotjournal'=@('phasec3a-hotjournal-stage','phasec3a-hotjournal-verify')
}
$stageACampaign=$pairs[$Pair][0]; $stageBCampaign=$pairs[$Pair][1]
$package='com.smartfin.snapshot5b2.tests'
$out="$evidence/$Pair-twostage"
if(Test-Path -LiteralPath $out){throw 'Two-stage evidence exists; do not overwrite'}
New-Item -ItemType Directory -Path $out -Force | Out-Null
function Write-Json([string]$Path,$Value){[System.IO.File]::WriteAllText($Path,($Value | ConvertTo-Json -Depth 6),[System.Text.UTF8Encoding]::new($false))}

# Stage A: the process is kept alive (-KeepRunning) so that its termination is explicit and verified here.
& "$tools/run-android-c3a-r11-attempt2.ps1" -Serial $Serial -Campaign $stageACampaign -Output "$evidence/$stageACampaign" -KeepRunning
$stageA="$evidence/$stageACampaign/result.json"
if(-not (Test-Path -LiteralPath $stageA)){throw 'Stage A evidence missing'}
$stageASha=(Get-FileHash -LiteralPath $stageA -Algorithm SHA256).Hash.ToLowerInvariant()
$stageAMd5=(Get-FileHash -LiteralPath $stageA -Algorithm MD5).Hash.ToLowerInvariant()

# Termination of the synthetic package only, confirmed by its real state.
$pidBefore=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim()
if(-not $pidBefore){throw 'Stage A process not alive before termination'}
& adb -s $Serial shell am force-stop $package
if($LASTEXITCODE -ne 0){throw 'am force-stop failed'}
$pidAfter=$pidBefore
$deadline=(Get-Date).AddSeconds(15)
while((Get-Date) -lt $deadline){
  $pidAfter=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim()
  if(-not $pidAfter){break}
  Start-Sleep -Milliseconds 200
}
if($pidAfter){throw "Stage A process still alive after force-stop: $pidAfter"}
$psList=(& adb -s $Serial shell ps) -join "`n"
if($psList -match [regex]::Escape($package)){throw 'Synthetic package still listed by ps'}

# Host copy of stage A back to the app (external files dir of the synthetic package; never its private storage).
$remote="/sdcard/Android/data/$package/files/phasec3a-stageA.json"
& adb -s $Serial push $stageA $remote | Out-Null
if($LASTEXITCODE -ne 0){throw 'Push of the host stage A evidence failed'}
$pushedMd5=((& adb -s $Serial shell md5sum $remote) -split '\s+')[0]
Write-Json "$out/twostage-manifest.json" ([ordered]@{pair=$Pair;stageA=$stageACampaign;stageB=$stageBCampaign;stageASha256=$stageASha;
  hostStageAMd5=$stageAMd5;pushedMd5=$pushedMd5;pidBeforeForceStop=$pidBefore;pidAfterForceStop='';
  forceStopAt=(Get-Date).ToUniversalTime().ToString('o');dataCleared=$false;relaunch='am start (run-android-c3a-r11-attempt2.ps1 -PreserveData)'})
if($pushedMd5 -ne $stageAMd5){throw 'The pushed copy differs from the host copy'}

# Stage B: new process, same data (no pm clear).
if($Pair -eq 'hotjournal'){
  # C3A r11: stage A held an uncommitted transaction; the force-stop above killed it. Stage B judges itself (its records).
  & "$tools/run-android-c3a-r11-attempt2.ps1" -Serial $Serial -Campaign $stageBCampaign -Output "$evidence/$stageBCampaign" -PreserveData
  Write-Output "Two-stage pair $Pair approved on $Serial."
  return
}
& "$tools/run-android-c3a-r11-attempt2.ps1" -Serial $Serial -Campaign $stageBCampaign -Output "$evidence/$stageBCampaign" -PreserveData
& node "$tools/verify-twostage-r10.cjs" $Pair $stageA "$evidence/$stageBCampaign/result.json" "$out/twostage-manifest.json" "$out/verdict.json"
if($LASTEXITCODE -ne 0){throw "Two-stage verdict not approved for $Pair"}
Write-Output "Two-stage pair $Pair approved on $Serial."
