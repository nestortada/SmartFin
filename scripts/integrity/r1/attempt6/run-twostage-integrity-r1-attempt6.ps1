# Attempt 6 (from ../attempt5/run-twostage-integrity-r1-attempt5.ps1): attempt 6 runner and evidence path only.
# Attempt 5 (from ../attempt3/run-twostage-integrity-r1-attempt3.ps1): attempt 5 runner and evidence path; new pair
# 'quarantine-recovery' (phaseint-quarantine-stage ends quarantined with the lock released and is kept alive; the verified
# force-stop of the synthetic package stops it; phaseint-quarantine-recovery runs in a NEW process with the data preserved
# and judges itself, reading the pushed host copy of the stage A result). Android is not rebooted.
# Attempt 3 (from ../attempt2/run-twostage-integrity-r1-attempt2.ps1): attempt 3 runner and evidence path only.
# Attempt 2 (from ../run-twostage-integrity-r1.ps1): attempt 2 runner and evidence path only.
# Integrity before migrations r1 two-process runner, derived from scripts/c3a/run-c3a-twostage-r11-attempt2.ps1: same
# procedure (stage A kept alive, verified am force-stop of the synthetic package only, host copy of stage A pushed back,
# stage B relaunched with -PreserveData), through run-android-integrity-r1.ps1 and the integrity r1 evidence folder.
# Pairs: 'integrity-hotjournal' (phaseint-hotjournal-stage holds an UNCOMMITTED migration-like transaction; the force-stop
# kills it; phaseint-hotjournal-verify judges itself), plus the C3A r11 pairs reused as regressions ('hotjournal' judges
# itself; 'adopt', 'adopt-wal', 'same-process' keep the r10 joint verdict verify-twostage-r10.cjs, read only, unchanged).
# Run from the LF checkout C:/sf-integrity-20261122. Stops at the first failure: no retry, no rebuild, no change.
param(
  [Parameter(Mandatory=$true)][string]$Serial,
  [Parameter(Mandatory=$true)][int]$Api,
  [Parameter(Mandatory=$true)][ValidateSet('integrity-hotjournal','quarantine-recovery','hotjournal','adopt','adopt-wal','same-process')][string]$Pair
)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-integrity-20261122'){throw 'Run from the LF checkout C:/sf-integrity-20261122'}
if(-not (($Serial -eq 'emulator-5554' -and $Api -eq 24) -or ($Serial -eq 'emulator-5556' -and $Api -eq 35))){throw 'Only the two authorized AVDs are supported'}
$runner='C:/sf-integrity-20261122/scripts/integrity/r1/attempt6/run-android-integrity-r1-attempt6.ps1'
$verifier='C:/sf-integrity-20261122/scripts/c3a/verify-twostage-r10.cjs'
$evidence="C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/api$Api"
$pairs=@{
  'integrity-hotjournal'=@('phaseint-hotjournal-stage','phaseint-hotjournal-verify')
  'quarantine-recovery'=@('phaseint-quarantine-stage','phaseint-quarantine-recovery')
  'hotjournal'=@('phasec3a-hotjournal-stage','phasec3a-hotjournal-verify')
  'adopt'=@('phasec3a-js-adopt-stage','phasec3a-js-adopt-verify')
  'adopt-wal'=@('phasec3a-js-adopt-wal-stage','phasec3a-js-adopt-wal-verify')
  'same-process'=@('phasec3a-js-adopt-same-process','phasec3a-js-adopt-same-process-restart')
}
$stageACampaign=$pairs[$Pair][0]; $stageBCampaign=$pairs[$Pair][1]
$package='com.smartfin.snapshot5b2.tests'
$out="$evidence/$Pair-twostage"
if(Test-Path -LiteralPath $out){throw 'Two-stage evidence exists; do not overwrite'}
New-Item -ItemType Directory -Path $out -Force | Out-Null
function Write-Json([string]$Path,$Value){[System.IO.File]::WriteAllText($Path,($Value | ConvertTo-Json -Depth 6),[System.Text.UTF8Encoding]::new($false))}

& $runner -Serial $Serial -Campaign $stageACampaign -Output "$evidence/$stageACampaign" -KeepRunning
$stageA="$evidence/$stageACampaign/result.json"
if(-not (Test-Path -LiteralPath $stageA)){throw 'Stage A evidence missing'}
$stageASha=(Get-FileHash -LiteralPath $stageA -Algorithm SHA256).Hash.ToLowerInvariant()
$stageAMd5=(Get-FileHash -LiteralPath $stageA -Algorithm MD5).Hash.ToLowerInvariant()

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
# API 26+: plain ps lists only the shell session's processes; ps -A lists all (android-native-reviewer obs. 4).
$psList=if($Api -ge 26){(& adb -s $Serial shell ps -A) -join "`n"}else{(& adb -s $Serial shell ps) -join "`n"}
if($psList -match [regex]::Escape($package)){throw 'Synthetic package still listed by ps'}

$remote="/sdcard/Android/data/$package/files/phasec3a-stageA.json"
& adb -s $Serial push $stageA $remote | Out-Null
if($LASTEXITCODE -ne 0){throw 'Push of the host stage A evidence failed'}
$pushedMd5=((& adb -s $Serial shell md5sum $remote) -split '\s+')[0]
Write-Json "$out/twostage-manifest.json" ([ordered]@{pair=$Pair;stageA=$stageACampaign;stageB=$stageBCampaign;stageASha256=$stageASha;
  hostStageAMd5=$stageAMd5;pushedMd5=$pushedMd5;pidBeforeForceStop=$pidBefore;pidAfterForceStop='';
  forceStopAt=(Get-Date).ToUniversalTime().ToString('o');dataCleared=$false;relaunch='am start (run-android-integrity-r1-attempt6.ps1 -PreserveData)'})
if($pushedMd5 -ne $stageAMd5){throw 'The pushed copy differs from the host copy'}

& $runner -Serial $Serial -Campaign $stageBCampaign -Output "$evidence/$stageBCampaign" -PreserveData
if($Pair -in @('integrity-hotjournal','quarantine-recovery','hotjournal')){ Write-Output "Two-stage pair $Pair approved on $Serial."; return }
& node $verifier $Pair $stageA "$evidence/$stageBCampaign/result.json" "$out/twostage-manifest.json" "$out/verdict.json"
if($LASTEXITCODE -ne 0){throw "Two-stage verdict not approved for $Pair"}
Write-Output "Two-stage pair $Pair approved on $Serial."
