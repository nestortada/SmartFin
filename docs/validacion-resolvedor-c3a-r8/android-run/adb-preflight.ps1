param([string]$Serial,[int]$Api,[string]$Out)
# Read-only ADB pre-flight: every check records text AND exit code; a correct text with a non-zero exit is a failure.
$ErrorActionPreference='Continue'
if(Test-Path -LiteralPath $Out){throw 'exists'}
function Q([string[]]$a){ $t=(& adb -s $Serial @a 2>&1 | Out-String).Trim(); [ordered]@{cmd=($a -join ' ');text=$t;exit=$LASTEXITCODE} }
$r=[ordered]@{serial=$Serial;expectedApi=$Api;at=(Get-Date).ToUniversalTime().ToString('o')}
$r.devices=(& adb devices -l | Out-String).Trim(); $r.devicesExit=$LASTEXITCODE
$r.getState=Q @('get-state')
$sdk=@(); for($i=0;$i -lt 40;$i++){ $q=Q @('shell','getprop','ro.build.version.sdk'); $sdk+=,@($q.text,$q.exit) }
$r.sdkProbes=$sdk.Count; $r.sdkFailures=@($sdk | Where-Object { $_[0] -ne [string]$Api -or $_[1] -ne 0 }).Count
$nonce=[guid]::NewGuid().ToString('N'); $echo=@(); for($i=0;$i -lt 20;$i++){ $q=Q @('shell','echo',"$nonce-$i"); $echo+=,@(($q.text -eq "$nonce-$i"),$q.exit) }
$r.echoProbes=$echo.Count; $r.echoFailures=@($echo | Where-Object { -not $_[0] -or $_[1] -ne 0 }).Count
$r.exitPropagation=Q @('shell','exit 7')   # independent check that adb reports the device-side exit code
$r.bootCompleted=Q @('shell','getprop','sys.boot_completed')
$r.model=Q @('shell','getprop','ro.product.model')
if($Api -eq 24){ $r.avd=Q @('emu','avd','name') }
$r.uptime=Q @('shell','uptime')
$r.productionPackagePath=Q @('shell','pm','path','com.smartfin')
$r.productionPackageMeta=((& adb -s $Serial shell dumpsys package com.smartfin 2>&1) | Where-Object {$_ -match 'userId=|versionCode=|versionName=|lastUpdateTime=|firstInstallTime='} | ForEach-Object Trim) -join '; '
$r.syntheticPackagePath=Q @('shell','pm','path','com.smartfin.snapshot5b2.tests')
$r.syntheticPid=Q @('shell','pidof','com.smartfin.snapshot5b2.tests')
$r.adbServer=@(Get-Process adb -ErrorAction SilentlyContinue | ForEach-Object { [ordered]@{pid=$_.Id;start=$_.StartTime.ToUniversalTime().ToString('o')} })
$r.adbVersion=(& adb version | Select-Object -First 2) -join ' | '
$r.otherValidation=@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'run-android-|run-all-|run-c3a-twostage|gradlew|jest|maestro' -and $_.CommandLine -notmatch 'adb-preflight' } | ForEach-Object { "$($_.ProcessId) $($_.Name)" })
$m=[System.Threading.Mutex]::new($false,"SmartFinPhase5DTests-$Serial"); $free=$m.WaitOne(0); if($free){$m.ReleaseMutex()}; $m.Dispose(); $r.campaignMutexFree=$free
$r.stable=($r.devicesExit -eq 0 -and $r.getState.text -eq 'device' -and $r.getState.exit -eq 0 -and $r.sdkFailures -eq 0 -and $r.echoFailures -eq 0 -and $r.exitPropagation.exit -eq 7 -and $r.bootCompleted.text -eq '1' -and $r.bootCompleted.exit -eq 0 -and $r.otherValidation.Count -eq 0 -and $free)
[System.IO.File]::WriteAllText($Out,($r | ConvertTo-Json -Depth 6),[System.Text.UTF8Encoding]::new($false))
$r | ConvertTo-Json -Depth 6
