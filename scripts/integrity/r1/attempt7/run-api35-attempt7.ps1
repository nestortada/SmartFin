# Attempt 7, API 35 only (dedicated AVD SmartFin_Integrity_Synthetic_API35, emulator-5556), with the attempt 7 APK (the runner
# verifies APK and attestation). -Part flows: phase1a3b-flows alone (targeted run first). -Part rest: the other 31 1a.4B
# regressions, in the attempt 6 order. The restart campaigns keep the data of the campaign before them (PreserveData), as in
# run-all-integrity-r1-attempt6.ps1. Any failure throws: no later campaign runs, no retry, no rebuild.
param([Parameter(Mandatory=$true)][ValidateSet('flows','rest')][string]$Part)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-integrity-20261122'){throw 'Run from C:/sf-integrity-20261122'}
$runner='C:/sf-integrity-20261122/scripts/integrity/r1/attempt7/run-android-integrity-r1-attempt7.ps1'
$evidence='C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt7/api35'
$preserved=@('phase1a4b-unknown-restart','phase1a4a-unknown-restart','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3a-unknown-restart','phase6b3-unknown-restart')
$campaigns=if($Part -eq 'flows'){@('phase1a3b-flows')}else{@('phase1a4b-register','phase1a4b-reversal','phase1a4b-guards','phase1a4b-idempotency','phase1a4b-atomicity','phase1a4b-unknown','phase1a4b-unknown-restart','phase1a4a-creation','phase1a4a-lifecycle','phase1a4a-compatibility','phase1a4a-invariants','phase1a4a-atomicity','phase1a4a-unknown','phase1a4a-unknown-restart','phase1a3b-upgrade','phase1a3b-startup-seed','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3b-migration-atomicity','phase1a3b-integrity','phase1a3a-identity','phase1a3a-atomicity','phase1a3a-unknown','phase1a3a-unknown-restart','phase6b3-atomicity','phase1a2-atomicity-historical','phase1a2-statements','phase6b3-probes','phase6b3-unknown','phase6b3-unknown-restart','phase6a-precision')}
foreach($campaign in $campaigns){
  & $runner -Serial emulator-5556 -Campaign $campaign -Output "$evidence/$campaign" -TimeoutMinutes 35 -PreserveData:($campaign -in $preserved)
}
Write-Output "Attempt 7 API 35 part ${Part}: $($campaigns.Count) campaign(s) passed."
