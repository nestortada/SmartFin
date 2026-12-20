# Fase 3, stage 3.4 close: runs one Keystore campaign on the isolated synthetic package. Isolation checks follow the
# approved 1a.4B runner (serial, API, AVD/model identity, APK and attestation pins, exact and new evidence path,
# com.smartfin metadata unchanged); results come from one logcat line instead of a file (the harness has no file module).
param(
  [string]$Serial='emulator-5554',
  [string]$Campaign='keystore-main',
  [string]$Output='docs/validacion-fase3-4/android/api24/keystore-main',
  [int]$TimeoutMinutes=5,
  [switch]$PreserveData
)
$ErrorActionPreference='Stop'
$Harness='C:/sf-3-4-20261220-a2'
$testPackage='com.smartfin.snapshot5b2.tests'
# Must match scripts/phase3_4/KeystoreHarness.jsx; AIza... is the shape of a real Gemini key.
$syntheticKeys=@('synthetic34KeyA0000000000','synthetic34KeyB1111111111','synthetic34RestartKey2222',('S'*256))
if(-not (($Serial -eq 'emulator-5554') -or ($Serial -eq 'AXCC6R3919012932'))){throw 'Unrecognized serial'}
if($Campaign -notin @('keystore-main','keystore-restart')){throw 'Campaign not authorized'}
if($PreserveData -ne ($Campaign -eq 'keystore-restart')){throw 'PreserveData is required for, and restricted to, keystore-restart'}
$expectedApi=if($Serial -eq 'emulator-5554'){24}else{35}
if($Output -cne "docs/validacion-fase3-4/android/api$expectedApi/$Campaign"){throw 'Output path must be exact'}
if(Test-Path -LiteralPath $Output){throw 'Evidence exists; do not overwrite'}
$actualApi=(& adb -s $Serial shell getprop ro.build.version.sdk) -join ''
if($LASTEXITCODE -ne 0 -or $actualApi.Trim() -ne [string]$expectedApi){throw 'API mismatch'}
if($expectedApi -eq 24){
  $avd=((& adb -s $Serial emu avd name) | ForEach-Object {$_.Trim()} | Where-Object {$_}) -join ':'
  if($avd -cne 'SmartFin_Guard_Synthetic_API24:OK'){throw 'AVD identity mismatch'}
}else{
  $model=(& adb -s $Serial shell getprop ro.product.model) -join ''
  if($LASTEXITCODE -ne 0 -or $model.Trim() -ne 'CRT-NX3'){throw 'HONOR identity mismatch'}
}
$identity=Get-Content -LiteralPath 'docs/validacion-fase3-4/authorization/apk-identity.json' -Raw | ConvertFrom-Json
$apk=Join-Path $Harness 'android/app/build/outputs/apk/release/app-release.apk'
if($identity.packageId -ne $testPackage){throw 'APK package pin missing'}
if((Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant() -ne $identity.sha256){throw 'APK hash mismatch'}
if((Get-FileHash -LiteralPath (Join-Path $Harness 'source-fingerprints.json') -Algorithm SHA256).Hash.ToLowerInvariant() -ne $identity.attestationSha256){throw 'Attestation hash mismatch'}
$fingerprints=Get-Content -LiteralPath (Join-Path $Harness 'source-fingerprints.json') -Raw | ConvertFrom-Json
foreach($source in $fingerprints.originalHashes.PSObject.Properties){
  if((Get-FileHash -LiteralPath $source.Name -Algorithm SHA256).Hash.ToLowerInvariant() -ne $source.Value){throw "Source changed: $($source.Name). Reprepare and rebuild."}
}

$campaignMutex=[System.Threading.Mutex]::new($false,"SmartFinPhase5DTests-$Serial")
if(-not $campaignMutex.WaitOne(0)){throw 'Another synthetic campaign is active on this device'}
try {
function Invoke-SyntheticAdb {
  param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Arguments)
  $response=& adb -s $Serial @Arguments 2>&1
  if($LASTEXITCODE -ne 0){throw "ADB failed: $($Arguments -join ' '): $response"}
  return ($response -join "`n")
}
function Production-Metadata {
  # dumpsys exits 0 and prints no package section when com.smartfin is absent; that empty answer must also stay equal.
  $data=Invoke-SyntheticAdb @('shell','dumpsys','package','com.smartfin')
  return (($data -split "`n" | Where-Object {$_ -match 'userId=|appId=|versionCode=|versionName=|lastUpdateTime=|firstInstallTime='}) -join "`n")
}
$aapt=Join-Path $env:LOCALAPPDATA 'Android/Sdk/build-tools/36.0.0/aapt.exe'
$badging=(& $aapt dump badging $apk) -join "`n"
if($LASTEXITCODE -ne 0 -or $badging -notmatch "package: name='com\.smartfin\.snapshot5b2\.tests'" -or $badging -match 'application-debuggable'){throw 'APK isolation failed'}

New-Item -ItemType Directory -Path $Output -Force | Out-Null
$badging | Set-Content -LiteralPath (Join-Path $Output 'apk-badging.txt') -Encoding utf8
$before=Production-Metadata
$pathResponse=& adb -s $Serial shell pm path $testPackage 2>&1
if($LASTEXITCODE -ne 0 -and ($pathResponse -join '').Trim()){throw "ADB failed: shell pm path ${testPackage}: $pathResponse"}
$installedPath=if($LASTEXITCODE -eq 0){($pathResponse -join "`n").Replace('package:','').Trim()}else{''}
$sameApk=$false
if($installedPath){
  $remoteDigest=Invoke-SyntheticAdb @('shell','md5sum',$installedPath)
  $sameApk=($remoteDigest -split '\s+')[0] -eq (Get-FileHash -LiteralPath $apk -Algorithm MD5).Hash.ToLowerInvariant()
}
if($PreserveData -and -not $sameApk){throw 'keystore-restart needs the same APK that keystore-main left installed'}
if(-not $sameApk){Invoke-SyntheticAdb @('install','--no-streaming','-r',$apk) | Write-Output}
$testUid=[regex]::Match((Invoke-SyntheticAdb @('shell','dumpsys','package',$testPackage)),'(?:userId|appId)=(\d+)').Groups[1].Value
$prodUid=[regex]::Match($before,'(?:userId|appId)=(\d+)').Groups[1].Value
if(-not $testUid -or $testUid -eq $prodUid){throw 'UID isolation failed'}
@{serial=$Serial;api=$actualApi.Trim();model=(Invoke-SyntheticAdb @('shell','getprop','ro.product.model')).Trim();package=$testPackage;uid=$testUid;productionUid=$prodUid;apkSha256=$identity.sha256;reinstalled=(-not $sameApk)} |
  ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'environment.json') -Encoding utf8

Invoke-SyntheticAdb @('shell','am','force-stop',$testPackage) | Out-Null
if(-not $PreserveData){Invoke-SyntheticAdb @('shell','pm','clear',$testPackage) | Out-Null}
Invoke-SyntheticAdb @('logcat','-c') | Out-Null
Invoke-SyntheticAdb @('shell','input','keyevent','224') | Out-Null
Invoke-SyntheticAdb @('shell','wm','dismiss-keyguard') | Out-Null
Invoke-SyntheticAdb @('shell','am','start','-W','-a','android.intent.action.VIEW','-n',"$testPackage/com.smartfin.MainActivity",'-d',"smartfin34://campaign/$Campaign") | Write-Output
$deadline=(Get-Date).AddMinutes($TimeoutMinutes)
$line=$null
while(-not $line -and (Get-Date) -lt $deadline){
  Start-Sleep -Seconds 2
  $line=(& adb -s $Serial logcat -d -s ReactNativeJS:V 2>$null) | Where-Object {$_ -match 'SMARTFIN34_RESULT '} | Select-Object -First 1
}
$testProcess=(& adb -s $Serial shell pidof $testPackage 2>$null) -join ''
# The whole-device logcat since the launch is scanned here and never saved (the phone is personal and the repo public):
# the key check must also see native and system tags. Only the test process's own lines are kept as evidence.
$fullLog=Invoke-SyntheticAdb @('logcat','-d','-v','threadtime')
$keysFound=@($syntheticKeys | Where-Object {$fullLog.Contains($_)}).Count
$realKeyShapes=([regex]::Matches($fullLog,'AIza[0-9A-Za-z_-]{35}')).Count
@{lines=($fullLog -split "`n").Count;coversResult=$fullLog.Contains('SMARTFIN34_RESULT');syntheticKeysFound=$keysFound;realKeyShapesFound=$realKeyShapes} |
  ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'logcat-key-scan.json') -Encoding utf8
Remove-Variable fullLog
if($testProcess){Invoke-SyntheticAdb @('logcat','-d','-v','threadtime','--pid',$testProcess) | Set-Content -LiteralPath (Join-Path $Output 'logcat.txt') -Encoding utf8}
if($keysFound -or $realKeyShapes){throw 'A key appears in the device logcat'}
Invoke-SyntheticAdb @('shell','am','force-stop',$testPackage) | Out-Null
$after=Production-Metadata
@{unchanged=$before -eq $after;before=$before;after=$after} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'production-package-unchanged.json') -Encoding utf8
if($before -ne $after){throw 'Production package metadata changed'}
if(-not $line){throw 'Keystore campaign timed out. Inspect logcat.txt.'}
$json=$line.Substring($line.IndexOf('SMARTFIN34_RESULT ')+18)
$json | Set-Content -LiteralPath (Join-Path $Output 'result.json') -Encoding utf8
$report=$json | ConvertFrom-Json
if($report.campaign -ne $Campaign -or -not $report.passed){throw "Keystore campaign failed: $($report.failure) $(($report.cases | Where-Object {-not $_.passed} | ForEach-Object {$_.name + ': ' + $_.failure}) -join '; ')"}
Write-Output "Passed $($report.cases.Count) cases in $Campaign on $Serial (pid $testProcess)."
} finally { $campaignMutex.ReleaseMutex(); $campaignMutex.Dispose() }
