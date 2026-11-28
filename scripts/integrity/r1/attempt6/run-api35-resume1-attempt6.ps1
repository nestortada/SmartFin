# Attempt 6 API 35 resume 1: exactly the 14 authorized campaigns, in order, on the dedicated API 35 AVD only, with the attempt 6
# APK (the runner verifies APK and attestation). The restart campaigns keep the data of the campaign before them (PreserveData),
# as in run-all-integrity-r1-attempt6.ps1. Any failure throws: no later campaign runs, no retry.
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-integrity-20261122'){throw 'Run from C:/sf-integrity-20261122'}
$runner='C:/sf-integrity-20261122/scripts/integrity/r1/attempt6/run-android-integrity-r1-attempt6-resume1.ps1'
$evidence='C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/api35-resume1'
$campaigns=@('phase1a3b-migration-atomicity','phase1a3b-integrity','phase1a3b-flows','phase1a3a-identity','phase1a3a-atomicity','phase1a3a-unknown',
  'phase1a3a-unknown-restart','phase6b3-atomicity','phase1a2-atomicity-historical','phase1a2-statements','phase6b3-probes','phase6b3-unknown',
  'phase6b3-unknown-restart','phase6a-precision')
$preserved=@('phase1a3a-unknown-restart','phase6b3-unknown-restart')
foreach($campaign in $campaigns){
  & $runner -Serial emulator-5556 -Campaign $campaign -Output "$evidence/$campaign" -TimeoutMinutes 35 -PreserveData:($campaign -in $preserved)
}
Write-Output 'API 35 resume 1: the 14 campaigns passed.'
