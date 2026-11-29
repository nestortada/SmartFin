# Attempt 6 API 35 resume 1 (from run-android-integrity-r1-attempt6.ps1): ONLY the required evidence path changes, to
# attempt6/api<API>-resume1/<campaign> (the interrupted run's folders are never reused). Every other check is unchanged.
# Attempt 6 (from ../attempt5/run-android-integrity-r1-attempt5.ps1): attempt 6 workspace, identity and evidence paths only.
# Attempt 5 (from ../attempt4/run-android-integrity-r1-attempt4.ps1): attempt 5 workspace, identity and evidence paths; the
# recovery pair phaseint-quarantine-stage / phaseint-quarantine-recovery (PreserveData for the recovery only); the dbinfo
# samples, final snapshot and tag logcat of attempt 4 are taken for phaseint-lock AND phaseint-quarantine-stage (native
# side of the lock oracle). Read only; nothing else changes.
# Attempt 4 (from ../attempt3/run-android-integrity-r1-attempt3.ps1): attempt 4 workspace, identity and evidence paths; for
# phaseint-lock only, `dumpsys dbinfo` of the synthetic package is captured about every second while the campaign runs
# (native view of the statement each Android SQLite connection is executing), plus a final snapshot and a tag-filtered
# logcat (diagnosis events, SQLite and driver logs) taken before any process check. Read only; nothing else changes.
# Attempt 3 (from ../attempt2/run-android-integrity-r1-attempt2.ps1): attempt 3 workspace, identity and evidence paths only.
# Attempt 2 (from ../run-android-integrity-r1.ps1): attempt 2 workspace, identity and evidence paths only.
# Integrity before migrations r1 runner, derived from scripts/c3a/run-android-c3a-r11-attempt2.ps1 by exact substitutions:
# integrity r1 workspace, checkout and evidence paths; the phaseint- campaigns (and their preserved-data stages); targets:
# emulator-5554 = AVD SmartFin_Guard_Synthetic_API24 (API 24) and emulator-5556 = dedicated AVD SmartFin_Integrity_Synthetic_API35
# (API 35). The HONOR and the general AVD Pixel_10_Pro_XL are not accepted. Same isolation checks and procedure as r11.
param(
  [string]$Harness='C:/sf-integrity-r1g-20261122',
  [string]$Serial='emulator-5554',
  [string]$Campaign='phase1a4b-register',
  [string]$Output='',
  [int]$TimeoutMinutes=35,
  [switch]$PreserveData,
  [switch]$DenyNotifications,
  [switch]$KeepRunning,
  [switch]$NoForceStop
)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-integrity-20261122'){throw 'Run from the LF checkout C:/sf-integrity-20261122'}
if($Harness -ne 'C:/sf-integrity-r1g-20261122'){throw 'Only the integrity r1 attempt 6 synthetic workspace is authorized'}
if(-not (($Serial -eq 'emulator-5554') -or ($Serial -eq 'emulator-5556'))){throw 'Unrecognized serial'}
$allowed=@('phaseint-healthy','phaseint-damaged-index-pending','phaseint-damaged-index-current','phaseint-damaged-table-pending','phaseint-damaged-table-current','phaseint-hotjournal-stage','phaseint-hotjournal-verify','phaseint-wal-healthy','phaseint-wal-damaged','phaseint-concurrent','phaseint-concurrent-damaged','phaseint-generation','phaseint-lost','phaseint-readonly','phaseint-lock','phaseint-iofault','phaseint-migration-interrupted','phaseint-migration-resume','phaseint-quarantine-stage','phaseint-quarantine-recovery','phaseint-perf-1000-stage','phaseint-perf-1000-cold-1','phaseint-perf-1000-cold-2','phaseint-perf-1000-cold-3','phaseint-perf-10000-stage','phaseint-perf-10000-cold-1','phaseint-perf-10000-cold-2','phaseint-perf-10000-cold-3','phaseint-perf-100000-stage','phaseint-perf-100000-cold-1','phaseint-perf-100000-cold-2','phaseint-perf-100000-cold-3','phasec3a-native','phasec3a-js-fresh','phasec3a-js-adopt-stage','phasec3a-js-adopt-verify','phasec3a-js-adopt-wal-stage','phasec3a-js-adopt-wal-verify','phasec3a-js-adopt-same-process','phasec3a-js-adopt-same-process-restart','phasec3a-refused-journal','phasec3a-refused-corrupt','phasec3a-refused-unsupported','phasec3a-refused-incomplete','phasec3a-refused-unrecognized','phasec3a-refused-lost','phasec3a-refused-identity','phasec3a-refused-pointer','phasec3a-refused-legacy-empty','phasec3a-refused-legacy-invalid','phasec3a-refused-legacy-foreign','phasec3a-refused-registered-empty','phasec3a-refused-registered-foreign','phasec3a-driver-open-existing','phasec3a-driver-open-corrupt','phasec3a-stale','phasec3a-capture','phasec3a-init-interrupted','phasec3a-init-resume','phasec3a-restart-stage','phasec3a-restart-verify','phasec3a-reboot-verify','phasec3a-hotjournal-stage','phasec3a-hotjournal-verify','phase1a4b-register','phase1a4b-reversal','phase1a4b-guards','phase1a4b-idempotency','phase1a4b-atomicity','phase1a4b-unknown','phase1a4b-unknown-restart','phase1a4a-creation','phase1a4a-lifecycle','phase1a4a-compatibility','phase1a4a-invariants','phase1a4a-atomicity','phase1a4a-unknown','phase1a4a-unknown-restart','phase1a3b-upgrade','phase1a3b-startup-seed','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3b-migration-atomicity','phase1a3b-integrity','phase1a3b-flows','phase1a3a-identity','phase1a3a-atomicity','phase1a3a-unknown','phase1a3a-unknown-restart','phase1a2-statements','phase1a2-atomicity-historical','phase6b3-probes','phase6b3-atomicity','phase6b3-unknown','phase6b3-unknown-restart','phase6a-precision')
if($Campaign -notin $allowed){throw 'Campaign not authorized'}
$expectedApi=if($Serial -eq 'emulator-5554'){24}else{35}
$expectedAvd=if($Serial -eq 'emulator-5554'){'SmartFin_Guard_Synthetic_API24'}else{'SmartFin_Integrity_Synthetic_API35'}
if($Output -cne "C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/api$expectedApi-resume1/$Campaign"){throw 'Output path must be exact'}
if(Test-Path -LiteralPath $Output){throw 'Evidence exists; do not overwrite'}
$actualApi=(& adb -s $Serial shell getprop ro.build.version.sdk) -join ''
if($LASTEXITCODE -ne 0 -or $actualApi.Trim() -ne [string]$expectedApi){throw 'API mismatch'}
$avdLines=& adb -s $Serial emu avd name
if($LASTEXITCODE -ne 0){throw 'AVD identity query failed'}
$avd=($avdLines | ForEach-Object {$_.Trim()} | Where-Object {$_}) -join ':'
if($avd -cne "${expectedAvd}:OK"){throw 'AVD identity mismatch'}
$identity=Get-Content -LiteralPath 'C:/sf-integrity-20261122/docs/validacion-integridad-migraciones/android/attempt6/authorization/apk-identity.json' -Raw | ConvertFrom-Json
if($identity.packageId -ne 'com.smartfin.snapshot5b2.tests'){throw 'APK package pin missing'}
if((Get-FileHash -LiteralPath 'C:/sf-integrity-r1g-20261122/android/app/build/outputs/apk/release/app-release.apk' -Algorithm SHA256).Hash.ToLowerInvariant() -ne $identity.sha256){throw 'APK hash mismatch'}
if((Get-FileHash -LiteralPath 'C:/sf-integrity-r1g-20261122/source-fingerprints.json' -Algorithm SHA256).Hash.ToLowerInvariant() -ne $identity.attestationSha256){throw 'Attestation hash mismatch'}
if($PreserveData -and $Campaign -notin @('phaseint-hotjournal-verify','phaseint-migration-resume','phaseint-quarantine-recovery','phaseint-perf-1000-cold-1','phaseint-perf-1000-cold-2','phaseint-perf-1000-cold-3','phaseint-perf-10000-cold-1','phaseint-perf-10000-cold-2','phaseint-perf-10000-cold-3','phaseint-perf-100000-cold-1','phaseint-perf-100000-cold-2','phaseint-perf-100000-cold-3','phasec3a-hotjournal-verify','phasec3a-js-adopt-verify','phasec3a-js-adopt-wal-verify','phasec3a-js-adopt-same-process-restart','phasec3a-init-resume','phasec3a-restart-verify','phasec3a-reboot-verify','phase6b3-unknown-restart','phase1a3a-unknown-restart','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a4a-unknown-restart','phase1a4b-unknown-restart')){throw 'PreserveData is restricted to restart campaigns'}

$campaignMutex=[System.Threading.Mutex]::new($false,"SmartFinPhase5DTests-$Serial")
if(-not $campaignMutex.WaitOne(0)){throw 'Another synthetic campaign is active on this device'}
try {
$testPackage='com.smartfin.snapshot5b2.tests'
function Invoke-SyntheticAdb {
  param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Arguments)
  $response=& adb -s $Serial @Arguments 2>&1
  if($LASTEXITCODE -ne 0){throw "ADB failed: $($Arguments -join ' '): $response"}
  return ($response -join "`n")
}
function Production-Metadata {
  $data=Invoke-SyntheticAdb @('shell','dumpsys','package','com.smartfin')
  return (($data -split "`n" | Where-Object {$_ -match 'userId=|appId=|versionCode=|versionName=|lastUpdateTime=|firstInstallTime='}) -join "`n")
}
$fingerprints=Get-Content -LiteralPath (Join-Path $Harness 'source-fingerprints.json') -Raw | ConvertFrom-Json
if($fingerprints.packageId -ne $testPackage){throw 'Synthetic package required'}
foreach($source in $fingerprints.originalHashes.PSObject.Properties){
  if((Get-FileHash -LiteralPath $source.Name -Algorithm SHA256).Hash.ToLowerInvariant() -ne $source.Value){throw "Source changed: $($source.Name). Reprepare and rebuild."}
}
foreach($source in $fingerprints.hashes.PSObject.Properties){
  if((Get-FileHash -LiteralPath (Join-Path $Harness $source.Name) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $source.Value){throw "Prepared source changed: $($source.Name)"}
}
foreach($source in $fingerprints.harnessSources.PSObject.Properties){
  if((Get-FileHash -LiteralPath $source.Name -Algorithm SHA256).Hash.ToLowerInvariant() -ne $source.Value){throw "Harness source changed: $($source.Name)"}
}
New-Item -ItemType Directory -Path $Output -Force | Out-Null
$before=Production-Metadata
$apk=Join-Path $Harness 'android/app/build/outputs/apk/release/app-release.apk'
$aapt=Join-Path $env:ANDROID_HOME 'build-tools/36.0.0/aapt.exe'
$badging=& $aapt dump badging $apk
if($LASTEXITCODE -ne 0 -or ($badging -join "`n") -notmatch "package: name='com\.smartfin\.snapshot5b2\.tests'" -or ($badging -join "`n") -match 'application-debuggable'){throw 'APK isolation failed'}
$badging | Set-Content -LiteralPath (Join-Path $Output 'apk-badging.txt') -Encoding utf8
$apkHash=(Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant()
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[System.IO.Compression.ZipFile]::OpenRead($apk)
try {
  $entry=$archive.GetEntry('assets/phase5b2-source-fingerprints.json')
  if(-not $entry){throw 'APK lacks source attestation'}
  $reader=[System.IO.StreamReader]::new($entry.Open())
  try {$embedded=$reader.ReadToEnd()} finally {$reader.Dispose()}
  if($embedded -cne [System.IO.File]::ReadAllText((Join-Path $Harness 'source-fingerprints.json'))){throw 'APK embeds stale source fingerprints'}
} finally {$archive.Dispose()}
# pm path exits 1 with no output when the package is absent (first install on a fresh AVD); any other ADB failure still stops.
$pathResponse=& adb -s $Serial shell pm path $testPackage 2>&1
if($LASTEXITCODE -ne 0 -and ($pathResponse -join '').Trim()){throw "ADB failed: shell pm path ${testPackage}: $pathResponse"}
$installedPath=if($LASTEXITCODE -eq 0){($pathResponse -join "`n").Replace('package:','').Trim()}else{''}
$sameApk=$false
if($installedPath){
  $remoteDigest=Invoke-SyntheticAdb @('shell','md5sum',$installedPath)
  $sameApk=($remoteDigest -split '\s+')[0] -eq (Get-FileHash -LiteralPath $apk -Algorithm MD5).Hash.ToLowerInvariant()
}
if(-not $sameApk){Invoke-SyntheticAdb @('install','--no-streaming','-r',$apk) | Write-Output}
$testMetadata=Invoke-SyntheticAdb @('shell','dumpsys','package',$testPackage)
$testUid=[regex]::Match($testMetadata,'(?:userId|appId)=(\d+)').Groups[1].Value
$prodUid=[regex]::Match($before,'(?:userId|appId)=(\d+)').Groups[1].Value
if(-not $testUid -or $testUid -eq $prodUid){throw 'UID isolation failed'}
$environment=@{serial=$Serial;api=(Invoke-SyntheticAdb @('shell','getprop','ro.build.version.sdk')).Trim();model=(Invoke-SyntheticAdb @('shell','getprop','ro.product.model')).Trim();package=$testPackage;uid=$testUid;productionUid=$prodUid;apkSha256=$apkHash;productionMetadata=$before}
$environment | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'environment.json') -Encoding utf8
Copy-Item -LiteralPath (Join-Path $Harness 'source-fingerprints.json') -Destination (Join-Path $Output 'source-fingerprints.json') -Force
if(-not $NoForceStop){Invoke-SyntheticAdb @('shell','am','force-stop',$testPackage) | Out-Null}
if(-not $PreserveData -and ($Campaign -match '^phaseint-|^phasec3a-|^phase1a4b-|^phase1a4a-|^phase1a3b-|^phase1a3a-|^phase1a2-|^phase6b3-|^phase6b2-|^phase6b1-|^phase6b-|^phase6a-|^phase5e1-|^phase5e2-|^phase5e3-(history|dashboard|auto-stage|fifty)|^phase5e4-|^phase5e5-|^phase5e6-probe$' -or $Campaign -match '^acceptance-seed-|^phase5d-(kill-|stage-restart$|epoch$|recovery$|reboot-stage$)' -or $Campaign -in @('ui-prepare','core','publication','phase5d-matrix','phase5e-integrated','phase5e-performance','phase5c-matrix','phase5c-main','phase5c-lost-before','phase5c-lost-after','phase5c-cleanup-matrix'))){
  if($testPackage -ne 'com.smartfin.snapshot5b2.tests'){throw 'Synthetic reset guard failed'}
  Invoke-SyntheticAdb @('shell','pm','clear',$testPackage) | Out-Null
}
if([int]$environment.api -ge 33){
  $notificationAction=if($DenyNotifications){'revoke'}else{'grant'}
  Invoke-SyntheticAdb @('shell','pm',$notificationAction,$testPackage,'android.permission.POST_NOTIFICATIONS') | Out-Null
}else{
  $notificationMode=if($DenyNotifications){'ignore'}else{'allow'}
  Invoke-SyntheticAdb @('shell','appops','set',$testPackage,'POST_NOTIFICATION',$notificationMode) | Out-Null
}
$remote="/sdcard/Android/data/$testPackage/files/snapshot5b2-results/result.json"
Invoke-SyntheticAdb @('shell','rm','-f',$remote) | Out-Null
Invoke-SyntheticAdb @('shell','input','keyevent','224') | Out-Null
Invoke-SyntheticAdb @('shell','wm','dismiss-keyguard') | Out-Null
function Device-Conditions([string]$Label) {
  $power=(Invoke-SyntheticAdb @('shell','dumpsys','power')) -split "`n" | Where-Object {$_ -match 'mWakefulness=|mStayOn=|mIsPowered=|mBatteryLevel=|mScreenOffTimeoutSetting=|mHoldingDisplaySuspendBlocker='}
  $battery=(Invoke-SyntheticAdb @('shell','dumpsys','battery')) -split "`n" | Where-Object {$_ -match 'level:|temperature:|AC powered:|USB powered:|status:'}
  $thermal=(& adb -s $Serial shell dumpsys thermalservice 2>$null) -split "`n" | Where-Object {$_ -match 'Thermal Status|mStatus|Temperature{' } | Select-Object -First 12
  [ordered]@{label=$Label;at=(Get-Date).ToUniversalTime().ToString('o');power=@($power|ForEach-Object Trim);battery=@($battery|ForEach-Object Trim);thermal=@($thermal|ForEach-Object Trim);pid=((& adb -s $Serial shell pidof $testPackage 2>$null) -join '')}
}
$conditions=[System.Collections.ArrayList]::new()
[void]$conditions.Add((Device-Conditions 'before-launch'))
Invoke-SyntheticAdb @('shell','am','start','-W','-a','android.intent.action.VIEW','-n',"$testPackage/com.smartfin.MainActivity",'-d',"snapshot5b2://campaign/$Campaign") | Write-Output
$deadline=(Get-Date).AddMinutes($TimeoutMinutes)
$lastPing=Get-Date
$completed=$false
$dbinfo=if($Campaign -in @('phaseint-lock','phaseint-quarantine-stage')){Join-Path $Output 'dbinfo-snapshots.txt'}else{$null}
# Read-only native view; a failed sample is recorded and never stops the runner. Device clock (epoch and local time, the
# clock of the dbinfo operation stamps and of the PHASEINT_EVENT wall field) in every header.
function Save-DbInfo([string]$Label){
  try {
    $deviceTime=((& adb -s $Serial shell 'date +%s.%N; date' 2>$null) -join ' | ')
    $snapshot=& adb -s $Serial shell dumpsys dbinfo $testPackage 2>$null
    $code=$LASTEXITCODE
    Add-Content -LiteralPath $dbinfo -Value ("===== $Label host " + (Get-Date).ToUniversalTime().ToString('o') + " device $deviceTime exit=$code =====`n" + ($snapshot -join "`n")) -Encoding utf8
  } catch { Add-Content -LiteralPath $dbinfo -Value ("===== $Label sample failed: $($_.Exception.Message) =====") -Encoding utf8 }
}
while((Get-Date) -lt $deadline){
  if($dbinfo){
    Start-Sleep -Seconds 1
    Save-DbInfo 'during'
  }else{ Start-Sleep -Seconds 3 }
  if(((Get-Date)-$lastPing).TotalSeconds -ge 20){
    & adb -s $Serial shell input keyevent 224 2>$null | Out-Null
    [void]$conditions.Add((Device-Conditions 'during'))
    $lastPing=Get-Date
  }
  $response=& adb -s $Serial shell cat $remote 2>$null
  if($LASTEXITCODE -eq 0 -and $response){$completed=$true;break}
}
if($dbinfo){
  # Final native view after the campaign (the release of the lock and any late completion of the integrity check).
  Save-DbInfo 'final'
  # The diagnosis events and the SQLite/driver logs by tag, kept even if the process is gone (no --pid needed).
  try { & adb -s $Serial logcat -d -v threadtime -s ReactNativeJS:I SQLiteConnection:V SQLiteLog:V SQLiteDatabase:V SQLitePlugin:V AndroidRuntime:E 2>$null | Set-Content -LiteralPath (Join-Path $Output 'logcat-tags.txt') -Encoding utf8 }
  catch { Set-Content -LiteralPath (Join-Path $Output 'logcat-tags.txt') -Value "logcat capture failed: $($_.Exception.Message)" -Encoding utf8 }
}
[void]$conditions.Add((Device-Conditions 'after-completion'))
$conditions | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $Output 'device-conditions.json') -Encoding utf8
$testProcess=(& adb -s $Serial shell pidof $testPackage 2>$null) -join ''
if(-not $testProcess){
  if($Campaign -notmatch '^publication-kill-(before|after|captured)$|^phase5d-kill-'){throw 'Synthetic process unexpectedly absent'}
  $testProcess=(($response -join "`n") | ConvertFrom-Json).config.pid
}
Invoke-SyntheticAdb @('logcat','-d','-v','threadtime','--pid',$testProcess) | Set-Content -LiteralPath (Join-Path $Output 'logcat.txt') -Encoding utf8
if(-not $KeepRunning){Invoke-SyntheticAdb @('shell','am','force-stop',$testPackage) | Out-Null}
$after=Production-Metadata
@{unchanged=$before -eq $after;before=$before;after=$after} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'production-package-unchanged.json') -Encoding utf8
if($before -ne $after){throw 'Production package metadata changed'}
if(-not $completed){throw 'Synthetic campaign timed out. Inspect logcat.'}
Invoke-SyntheticAdb @('pull',$remote,(Join-Path $Output 'result.json')) | Write-Output
$report=Get-Content -LiteralPath (Join-Path $Output 'result.json') -Raw | ConvertFrom-Json
if($report.campaign -ne $Campaign -or -not $report.passed){throw "Synthetic campaign failed: $($report.failure)"}
if($report.config.uid -ne [int]$testUid -or $report.config.database -notmatch '^/data/(user/0|data)/com\.smartfin\.snapshot5b2\.tests/databases/phase5b2_synthetic\.db$'){throw 'Runtime path/UID isolation failed'}
Write-Output "Passed $($report.cases.Count) cases in $Campaign on $Serial."

} finally { $campaignMutex.ReleaseMutex(); $campaignMutex.Dispose() }
