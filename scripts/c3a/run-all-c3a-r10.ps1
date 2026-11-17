param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api)
$ErrorActionPreference='Stop'
if(-not (($Serial -eq 'emulator-5554' -and $Api -eq 24) -or ($Serial -eq 'AXCC6R3919012932' -and $Api -eq 35))){throw 'Only the two authorized targets are supported'}
# C3A r10 (from run-all-c3a-r8.ps1 by exact substitution): same 61 campaigns, order, pairs and gates; the adoption pairs are
# judged by verify-twostage-r10.cjs (the r8 verdict plus the stage A android_metadata record). Run from C:/sf-c3a-r10-src.
# C3A r8 (from run-all-c3a-r7.ps1): same 61 campaigns, order, pairs and gates; the adoption pairs are judged by verify-twostage-r10.cjs
# and the coverage gate requires their adoption scenario ('js' or 'native-early') in the host verdict.
# C3A r7 (from run-all-c3a-r6.ps1): same campaigns, order and preserved-data pairs, plus phasec3a-driver-open-corrupt right
# after phasec3a-driver-open-existing (its own campaign process: the runner force-stops before every launch), and a C3A
# coverage gate (check-coverage-c3a-r10.cjs <api> c3a) between the 29 C3A campaigns and the 32 regressions: the regressions
# never start unless every C3A campaign passed with exactly its manifest records and the three host verdicts are approved.
# The final check (check-coverage-c3a-r10.cjs <api> all) requires 29/29 C3A, 32/32 regressions, 568/568 cases, 356/356 failure
# points and 0 differences against Node. Any failure throws: no later campaign runs.
# C3A campaigns: init-resume and restart-verify keep the data of the campaign right before them; the device-reboot check is
# manual (phasec3a-restart-stage, adb reboot, phasec3a-reboot-verify with -PreserveData) and is not part of this script.
# C3A r4 pairs (run-c3a-twostage-r10.ps1): adopt, adopt-wal and same-process (negative test + real restart); each pair: one
# am force-stop verified with pidof and one relaunch (am start) with -PreserveData.
# Regressions: the 32 1a.4B r5 campaigns, unchanged, against their unchanged Node references (1a.4B first; each restart
# campaign keeps the data of the one right before it).
$tools='C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a'
$evidence="C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/android/api$Api"
$preserved=@('phasec3a-init-resume','phasec3a-restart-verify','phase1a4b-unknown-restart','phase1a4a-unknown-restart','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3a-unknown-restart','phase6b3-unknown-restart')
function Invoke-Campaign([string]$campaign){
  & "$tools/run-android-c3a-r10.ps1" -Serial $Serial -Campaign $campaign -Output "$evidence/$campaign" -PreserveData:($campaign -in $preserved)
}
foreach($campaign in @('phasec3a-native','phasec3a-js-fresh')){ Invoke-Campaign $campaign }
foreach($pair in @('adopt','adopt-wal','same-process')){
  & "$tools/run-c3a-twostage-r10.ps1" -Serial $Serial -Api $Api -Pair $pair
}
foreach($campaign in @('phasec3a-refused-journal','phasec3a-refused-corrupt','phasec3a-refused-unsupported','phasec3a-refused-incomplete','phasec3a-refused-unrecognized','phasec3a-refused-lost','phasec3a-refused-identity','phasec3a-refused-pointer','phasec3a-refused-legacy-empty','phasec3a-refused-legacy-invalid','phasec3a-refused-legacy-foreign','phasec3a-refused-registered-empty','phasec3a-refused-registered-foreign','phasec3a-driver-open-existing','phasec3a-driver-open-corrupt','phasec3a-stale','phasec3a-capture','phasec3a-init-interrupted','phasec3a-init-resume','phasec3a-restart-stage','phasec3a-restart-verify')){ Invoke-Campaign $campaign }
& node "$tools/check-coverage-c3a-r10.cjs" "$Api" c3a
if($LASTEXITCODE -ne 0){throw "C3A coverage gate failed on API $Api; regressions not started"}
foreach($campaign in @('phase1a4b-register','phase1a4b-reversal','phase1a4b-guards','phase1a4b-idempotency','phase1a4b-atomicity','phase1a4b-unknown','phase1a4b-unknown-restart','phase1a4a-creation','phase1a4a-lifecycle','phase1a4a-compatibility','phase1a4a-invariants','phase1a4a-atomicity','phase1a4a-unknown','phase1a4a-unknown-restart','phase1a3b-upgrade','phase1a3b-startup-seed','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3b-migration-atomicity','phase1a3b-integrity','phase1a3b-flows','phase1a3a-identity','phase1a3a-atomicity','phase1a3a-unknown','phase1a3a-unknown-restart','phase6b3-atomicity','phase1a2-atomicity-historical','phase1a2-statements','phase6b3-probes','phase6b3-unknown','phase6b3-unknown-restart','phase6a-precision')){ Invoke-Campaign $campaign }
& node "$tools/check-coverage-c3a-r10.cjs" "$Api" all
if($LASTEXITCODE -ne 0){throw "Final coverage check failed on API $Api"}
