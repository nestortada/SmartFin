# C3A r11 attempt 2 (from run-all-c3a-r11.ps1: attempt 2 runners and evidence path only).
param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api)
$ErrorActionPreference='Stop'
if(-not ($Serial -eq 'emulator-5554' -and $Api -eq 24)){throw 'C3A r11 is authorized on the API 24 synthetic AVD only (no API 27 image installed; the HONOR is not used)'}
# C3A r11 (from run-all-c3a-r10.ps1): the same 29 C3A campaigns, order and preserved-data pairs, plus the hot-journal pair FIRST
# (run-c3a-twostage-r11-attempt2.ps1 -Pair hotjournal: stage A holds an uncommitted transaction, verified force-stop, stage B with
# -PreserveData). Not included: the 32 1a.4B regressions and the r10 coverage gate (its manifest is pinned to r10); every
# campaign still judges itself (result.json passed) and any failure throws: no later campaign runs, no retry.
# Run from C:/sf-cifix-20261121.
$tools='C:/sf-cifix-20261121/scripts/c3a'
$evidence="C:/sf-cifix-20261121/docs/validacion-resolvedor-c3a-r11/attempt2/android/api$Api"
$preserved=@('phasec3a-init-resume','phasec3a-restart-verify')
function Invoke-Campaign([string]$campaign){
  & "$tools/run-android-c3a-r11-attempt2.ps1" -Serial $Serial -Campaign $campaign -Output "$evidence/$campaign" -PreserveData:($campaign -in $preserved)
}
# The fix under test first: a failure stops before the existing C3A campaigns.
& "$tools/run-c3a-twostage-r11-attempt2.ps1" -Serial $Serial -Api $Api -Pair hotjournal
foreach($campaign in @('phasec3a-native','phasec3a-js-fresh')){ Invoke-Campaign $campaign }
foreach($pair in @('adopt','adopt-wal','same-process')){
  & "$tools/run-c3a-twostage-r11-attempt2.ps1" -Serial $Serial -Api $Api -Pair $pair
}
foreach($campaign in @('phasec3a-refused-journal','phasec3a-refused-corrupt','phasec3a-refused-unsupported','phasec3a-refused-incomplete','phasec3a-refused-unrecognized','phasec3a-refused-lost','phasec3a-refused-identity','phasec3a-refused-pointer','phasec3a-refused-legacy-empty','phasec3a-refused-legacy-invalid','phasec3a-refused-legacy-foreign','phasec3a-refused-registered-empty','phasec3a-refused-registered-foreign','phasec3a-driver-open-existing','phasec3a-driver-open-corrupt','phasec3a-stale','phasec3a-capture','phasec3a-init-interrupted','phasec3a-init-resume','phasec3a-restart-stage','phasec3a-restart-verify')){ Invoke-Campaign $campaign }
Write-Output "C3A r11: 29 C3A campaigns and the hot-journal pair passed on API $Api."
