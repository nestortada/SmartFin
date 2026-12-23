# Fase 3, stage 3.4 close: runs one Keystore campaign on the isolated synthetic package. Isolation checks follow the
# approved 1a.4B runner (serial, API, AVD/model identity, APK and attestation pins, exact and new evidence path,
# com.smartfin metadata unchanged); results come from one logcat line instead of a file (the harness has no file module).
# Owner request of 2026-12-20: an API 35 synthetic emulator (SmartFin_Integrity_Synthetic_API35) replaces the phone, and
# keystore-at-rest / keystore-corrupt run on the DEBUGGABLE build (C:/sf-3-4-20261220-dbg) so the host can use run-as on
# shared_prefs/smartfin_secrets.xml: the key must not be there in clear or Base64, and a corrupted value must become "no key"
# and disappear from the file. The release build stays the only one allowed for keystore-main / keystore-restart.
param(
  [string]$Serial='emulator-5554',
  [ValidateSet(24,35)][int]$Api=24,
  [string]$Campaign='keystore-main',
  [string]$Output='docs/validacion-fase3-4/android/api24/keystore-main',
  [int]$TimeoutMinutes=5,
  [switch]$PreserveData
)
$ErrorActionPreference='Stop'
$storage=$Campaign -in @('keystore-at-rest','keystore-corrupt')
$Harness=if($storage){'C:/sf-3-4-20261220-dbg'}else{'C:/sf-3-4-20261220-a2'}
$identityFile=if($storage){'docs/validacion-fase3-4/authorization/apk-identity-debuggable.json'}else{'docs/validacion-fase3-4/authorization/apk-identity.json'}
$prefsFile='shared_prefs/smartfin_secrets.xml'
$testPackage='com.smartfin.snapshot5b2.tests'
# Must match scripts/phase3_4/KeystoreHarness.jsx and StorageHarness.jsx; AIza... is the shape of a real Gemini key.
$syntheticKeys=@('synthetic34KeyA0000000000','synthetic34KeyB1111111111','synthetic34RestartKey2222',('S'*256),'synthetic34AtRestKey33333')
$atRestKey='synthetic34AtRestKey33333'
if(-not (($Serial -eq 'emulator-5554') -or ($Serial -eq 'AXCC6R3919012932'))){throw 'Unrecognized serial'}
if($Campaign -notin @('keystore-main','keystore-restart','keystore-at-rest','keystore-corrupt')){throw 'Campaign not authorized'}
if($PreserveData -ne ($Campaign -in @('keystore-restart','keystore-corrupt'))){throw 'PreserveData is required for, and restricted to, keystore-restart and keystore-corrupt'}
if($Serial -eq 'AXCC6R3919012932' -and $Api -ne 35){throw 'The phone is API 35'}
if($storage -and $Serial -ne 'emulator-5554'){throw 'The debuggable build is for synthetic emulators only, never the phone'}
$expectedApi=$Api
if($Output -cne "docs/validacion-fase3-4/android/api$expectedApi/$Campaign"){throw 'Output path must be exact'}
if(Test-Path -LiteralPath $Output){throw 'Evidence exists; do not overwrite'}
$actualApi=(& adb -s $Serial shell getprop ro.build.version.sdk) -join ''
if($LASTEXITCODE -ne 0 -or $actualApi.Trim() -ne [string]$expectedApi){throw 'API mismatch'}
if($Serial -eq 'emulator-5554'){
  $expectedAvd=if($expectedApi -eq 24){'SmartFin_Guard_Synthetic_API24'}else{'SmartFin_Integrity_Synthetic_API35'}
  $avd=((& adb -s $Serial emu avd name) | ForEach-Object {$_.Trim()} | Where-Object {$_}) -join ':'
  if($avd -cne "${expectedAvd}:OK"){throw 'AVD identity mismatch'}
}else{
  $model=(& adb -s $Serial shell getprop ro.product.model) -join ''
  if($LASTEXITCODE -ne 0 -or $model.Trim() -ne 'CRT-NX3'){throw 'HONOR identity mismatch'}
}
$identity=Get-Content -LiteralPath $identityFile -Raw | ConvertFrom-Json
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
if($LASTEXITCODE -ne 0 -or $badging -notmatch "package: name='com\.smartfin\.snapshot5b2\.tests'" -or (($badging -match 'application-debuggable') -ne $storage)){throw 'APK isolation failed (only the storage campaigns use the debuggable build)'}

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
if($PreserveData -and -not $sameApk){throw 'A PreserveData campaign needs the same APK that the previous campaign left installed'}
if(-not $sameApk){Invoke-SyntheticAdb @('install','--no-streaming','-r',$apk) | Write-Output}
$testUid=[regex]::Match((Invoke-SyntheticAdb @('shell','dumpsys','package',$testPackage)),'(?:userId|appId)=(\d+)').Groups[1].Value
$prodUid=[regex]::Match($before,'(?:userId|appId)=(\d+)').Groups[1].Value
if(-not $testUid -or $testUid -eq $prodUid){throw 'UID isolation failed'}
function Read-Prefs {
  # Exit code 1 with 'No such file' means no preferences file yet; anything else stops.
  $text=& adb -s $Serial shell run-as $testPackage cat $prefsFile 2>&1
  $text=($text -join "`n")
  if($LASTEXITCODE -ne 0){if($text -match 'No such file'){return ''}else{throw "run-as failed: $text"}}
  # An adb without exit codes would hand back run-as's error text with code 0; only a real preferences map counts.
  if($text -notmatch '^<\?xml[^>]*>\s*<map(\s*/>|>)'){throw 'run-as did not return a preferences file'}
  return $text
}
function Entry-Value([string]$Xml){
  $m=[regex]::Match($Xml,'<string name="gemini_api_key">([^<]*)</string>')
  if($m.Success){return $m.Groups[1].Value}else{return $null}
}
function Sha([string]$Text){(Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($Text))) -Algorithm SHA256).Hash.ToLowerInvariant()}
@{serial=$Serial;api=$actualApi.Trim();model=(Invoke-SyntheticAdb @('shell','getprop','ro.product.model')).Trim();package=$testPackage;uid=$testUid;productionUid=$prodUid;apkSha256=$identity.sha256;reinstalled=(-not $sameApk)} |
  ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'environment.json') -Encoding utf8

Invoke-SyntheticAdb @('shell','am','force-stop',$testPackage) | Out-Null
if(-not $PreserveData){Invoke-SyntheticAdb @('shell','pm','clear',$testPackage) | Out-Null}
if($Campaign -eq 'keystore-corrupt'){
  # The process is stopped, so no SharedPreferences cache can write the old value back. The garbage keeps the module's
  # "iv:ciphertext" Base64 shape (12-byte IV, 32 bytes), so decryption reaches the GCM tag check and fails there.
  $original=Read-Prefs
  $old=Entry-Value $original
  if(-not $old){throw 'keystore-corrupt needs the entry stored by keystore-at-rest'}
  $garbage=[Convert]::ToBase64String([byte[]]::new(12))+':'+[Convert]::ToBase64String([byte[]](@(0x5A)*32))
  Invoke-SyntheticAdb @('shell','run-as',$testPackage,'sed','-i',"'s#>$old<#>$garbage<#'",$prefsFile) | Out-Null
  $corrupted=Read-Prefs
  if((Entry-Value $corrupted) -ne $garbage){throw 'Corruption was not written'}
  @{entryBefore=$true;valueLengthBefore=$old.Length;garbage=$garbage;fileSha256Before=(Sha $original);fileSha256Corrupted=(Sha $corrupted)} |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'corruption.json') -Encoding utf8
}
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
if($storage){
  $prefs=Read-Prefs
  $value=Entry-Value $prefs
  $bytes=[Text.Encoding]::UTF8.GetBytes($atRestKey)
  # Base64 of the key at the three byte alignments, without the last block (which depends on what follows).
  $encodings=@(0,1,2 | ForEach-Object {$e=[Convert]::ToBase64String($bytes[$_..($bytes.Length-1)]); $e.Substring(0,$e.Length-4)})
  $encodings+=@($encodings | ForEach-Object {$_.Replace('+','-').Replace('/','_')})
  $check=[ordered]@{
    campaign=$Campaign;fileExists=[bool]$prefs;fileSha256=(Sha $prefs);entryPresent=($null -ne $value)
    plaintextKeyFound=$prefs.Contains($atRestKey);base64KeyFound=@($encodings | Where-Object {$prefs.Contains($_)}).Count
    syntheticKeysFound=@($syntheticKeys | Where-Object {$prefs.Contains($_)}).Count
  }
  if($value){
    $parts=$value.Split(':')
    $check.valueShape=($parts.Count -eq 2 -and $parts[0] -match '^[A-Za-z0-9+/]+=*$' -and $parts[1] -match '^[A-Za-z0-9+/]+=*$')
    $check.ivBytes=if($check.valueShape){[Convert]::FromBase64String($parts[0]).Length}else{0}
    $check.ciphertextBytes=if($check.valueShape){[Convert]::FromBase64String($parts[1]).Length}else{0}
  }
  $check | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Output 'storage-check.json') -Encoding utf8
  if($check.plaintextKeyFound -or $check.base64KeyFound -or $check.syntheticKeysFound){throw 'The key is readable in the preferences file'}
  if($Campaign -eq 'keystore-at-rest' -and -not ($check.entryPresent -and $check.valueShape -and $check.ivBytes -eq 12 -and $check.ciphertextBytes -eq ($bytes.Length+16))){throw 'Stored entry does not have the AES-GCM shape'}
  if($Campaign -eq 'keystore-corrupt' -and $check.entryPresent){throw 'The corrupt entry was not removed'}
}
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
