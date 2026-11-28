# Attempt 6 (from ../attempt5/run-all-integrity-r1-attempt5.ps1): attempt 6 runners, verdict and evidence path only.
# Attempt 5 (from ../attempt3/run-all-integrity-r1-attempt3.ps1): attempt 5 runners and evidence path. New parts:
# 'lock' = phaseint-lock, then the quarantine-recovery pair, then the joint verdict verify-lock-attempt6.cjs (phaseint-lock
# is approved only with all three); 'targeted-rest' = phaseint-iofault, -migration-interrupted, -migration-resume (API 24:
# the rest of the targeted set already passed in attempt 3); 'targeted' = the whole targeted set with the lock part (API 35).
# Attempt 3 (from ../attempt2/run-all-integrity-r1-attempt2.ps1): attempt 3 runners and evidence path only.
# Attempt 2 (from ../run-all-integrity-r1.ps1): attempt 2 runners and evidence path only.
# Integrity before migrations r1: complete sequence on ONE authorized AVD (emulator-5554 API 24, or emulator-5556 API 35).
# Order: the targeted campaigns (A healthy, B damaged, C hot journal, D regressions), then the performance campaigns, then
# the existing coverage reused unchanged through this APK: the C3A r11 hot-journal pair, the 29 C3A campaigns and the
# 32 1a.4B regressions (same sets, order and preserved pairs as run-regressions-r11-api35.ps1). Every campaign judges itself
# (result.json passed) and any failure throws: no later campaign runs, no retry, no rebuild. -Part selects one block.
param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api,
  [ValidateSet('lock','targeted-rest','targeted','performance','regressions')][string]$Part='targeted')
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-integrity-20261122'){throw 'Run from C:/sf-integrity-20261122'}
if(-not (($Serial -eq 'emulator-5554' -and $Api -eq 24) -or ($Serial -eq 'emulator-5556' -and $Api -eq 35))){throw 'Only the two authorized AVDs'}
$tools='C:/sf-integrity-20261122/scripts/integrity/r1/attempt6'
$evidence="C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/api$Api"
$preserved=@('phaseint-migration-resume','phasec3a-init-resume','phasec3a-restart-verify','phase1a4b-unknown-restart','phase1a4a-unknown-restart',
  'phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3a-unknown-restart','phase6b3-unknown-restart')
function Invoke-Campaign([string]$campaign,[int]$Minutes=35){
  & "$tools/run-android-integrity-r1-attempt6.ps1" -Serial $Serial -Campaign $campaign -Output "$evidence/$campaign" -TimeoutMinutes $Minutes -PreserveData:($campaign -in $preserved -or $campaign -match '^phaseint-perf-\d+-cold-\d$')
}
function Invoke-LockPart {
  Invoke-Campaign 'phaseint-lock' 10
  & "$tools/run-twostage-integrity-r1-attempt6.ps1" -Serial $Serial -Api $Api -Pair quarantine-recovery
  & node "$tools/verify-lock-attempt6.cjs" $Api
  if($LASTEXITCODE -ne 0){throw "phaseint-lock joint verdict not approved on API $Api"}
  Write-Output "Integrity r1: phaseint-lock approved (oracle, native dbinfo proof and recovery after restart) on API $Api."
}
function Invoke-TargetedRest { foreach($campaign in @('phaseint-iofault','phaseint-migration-interrupted','phaseint-migration-resume')){ Invoke-Campaign $campaign } }
if($Part -eq 'lock'){ Invoke-LockPart }
if($Part -eq 'targeted-rest'){ Invoke-TargetedRest; Write-Output "Integrity r1: iofault and interrupted/resumed migration passed on API $Api." }
if($Part -eq 'targeted'){
  Invoke-Campaign 'phaseint-healthy'
  foreach($campaign in @('phaseint-damaged-index-pending','phaseint-damaged-index-current','phaseint-damaged-table-pending','phaseint-damaged-table-current')){ Invoke-Campaign $campaign }
  & "$tools/run-twostage-integrity-r1-attempt6.ps1" -Serial $Serial -Api $Api -Pair integrity-hotjournal
  foreach($campaign in @('phaseint-wal-healthy','phaseint-wal-damaged','phaseint-concurrent','phaseint-concurrent-damaged','phaseint-generation','phaseint-lost',
    'phaseint-readonly')){ Invoke-Campaign $campaign }
  Invoke-LockPart
  Invoke-TargetedRest
  Write-Output "Integrity r1: targeted campaigns passed on API $Api."
}
if($Part -eq 'performance'){
  foreach($size in @(1000,10000,100000)){
    Invoke-Campaign "phaseint-perf-$size-stage" 60
    foreach($k in 1..3){ Invoke-Campaign "phaseint-perf-$size-cold-$k" 30 }
  }
  Write-Output "Integrity r1: performance campaigns passed on API $Api."
}
if($Part -eq 'regressions'){
  & "$tools/run-twostage-integrity-r1-attempt6.ps1" -Serial $Serial -Api $Api -Pair hotjournal
  foreach($campaign in @('phasec3a-native','phasec3a-js-fresh')){ Invoke-Campaign $campaign }
  foreach($pair in @('adopt','adopt-wal','same-process')){ & "$tools/run-twostage-integrity-r1-attempt6.ps1" -Serial $Serial -Api $Api -Pair $pair }
  foreach($campaign in @('phasec3a-refused-journal','phasec3a-refused-corrupt','phasec3a-refused-unsupported','phasec3a-refused-incomplete','phasec3a-refused-unrecognized','phasec3a-refused-lost','phasec3a-refused-identity','phasec3a-refused-pointer','phasec3a-refused-legacy-empty','phasec3a-refused-legacy-invalid','phasec3a-refused-legacy-foreign','phasec3a-refused-registered-empty','phasec3a-refused-registered-foreign','phasec3a-driver-open-existing','phasec3a-driver-open-corrupt','phasec3a-stale','phasec3a-capture','phasec3a-init-interrupted','phasec3a-init-resume','phasec3a-restart-stage','phasec3a-restart-verify')){ Invoke-Campaign $campaign }
  Write-Output "C3A: hot-journal pair and 29 campaigns passed on API $Api."
  foreach($campaign in @('phase1a4b-register','phase1a4b-reversal','phase1a4b-guards','phase1a4b-idempotency','phase1a4b-atomicity','phase1a4b-unknown','phase1a4b-unknown-restart','phase1a4a-creation','phase1a4a-lifecycle','phase1a4a-compatibility','phase1a4a-invariants','phase1a4a-atomicity','phase1a4a-unknown','phase1a4a-unknown-restart','phase1a3b-upgrade','phase1a3b-startup-seed','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3b-migration-atomicity','phase1a3b-integrity','phase1a3b-flows','phase1a3a-identity','phase1a3a-atomicity','phase1a3a-unknown','phase1a3a-unknown-restart','phase6b3-atomicity','phase1a2-atomicity-historical','phase1a2-statements','phase6b3-probes','phase6b3-unknown','phase6b3-unknown-restart','phase6a-precision')){ Invoke-Campaign $campaign }
  Write-Output "Regressions: 32 1a.4B campaigns passed on API $Api."
}
