# C3A r10 reboot test: writes the boot observation ALWAYS, even with no lines (attempt 1 lost it: piping an empty array
# into Set-Content writes no file). No adb here: the caller passes the lines it captured and its flags.
#   boot-receiver-observe.txt          synthetic-uid SmartFin5E3 lines (logcat -v epoch -v uid), possibly empty
#   boot-activitymanager-synthetic.txt ActivityManager lines naming the synthetic package, possibly empty
#   observation.json                   version 2, status confirmed | not_observed | unavailable | incomplete
# Status: incomplete when the capture failed; unavailable when the pre-reboot probe showed no visible log lines for the
# synthetic app; confirmed only with receiver.start:BOOT_COMPLETED and receiver.recover: lines written after this boot;
# not_observed otherwise. An empty file is never a positive observation nor proof that the receiver did not run.
param(
  [Parameter(Mandatory=$true)][string]$Directory,
  [string[]]$ReceiverLines=@(),
  [string[]]$ActivityManagerLines=@(),
  [Parameter(Mandatory=$true)][bool]$SourceVisible,
  [Parameter(Mandatory=$true)][bool]$CaptureOk,
  [Parameter(Mandatory=$true)][double]$BootStartEpoch,
  [string]$Uid=''
)
$ErrorActionPreference='Stop'
if(-not (Test-Path -LiteralPath $Directory -PathType Container)){throw 'Observation directory missing'}
foreach($name in 'boot-receiver-observe.txt','boot-activitymanager-synthetic.txt','observation.json'){
  if(Test-Path -LiteralPath (Join-Path $Directory $name)){throw "Observation exists; do not overwrite: $name"}
}
$utf8=[System.Text.UTF8Encoding]::new($false)
$receiver=@($ReceiverLines | Where-Object {$_ -ne $null -and $_.Trim().Length -gt 0})
$activity=@($ActivityManagerLines | Where-Object {$_ -ne $null -and $_.Trim().Length -gt 0})
[System.IO.File]::WriteAllText((Join-Path $Directory 'boot-receiver-observe.txt'),($receiver -join "`n"),$utf8)
[System.IO.File]::WriteAllText((Join-Path $Directory 'boot-activitymanager-synthetic.txt'),($activity -join "`n"),$utf8)
$fresh=@($receiver | Where-Object {$_ -match '^\s*(\d{9,11}\.\d+)\s' -and [double]$Matches[1] -ge $BootStartEpoch})
$started=@($fresh | Where-Object {$_ -match 'receiver\.start:android\.intent\.action\.BOOT_COMPLETED\b'}).Count -gt 0
$recovered=@($fresh | Where-Object {$_ -match 'receiver\.recover:'}).Count -gt 0
$status=if(-not $CaptureOk){'incomplete'}elseif(-not $SourceVisible){'unavailable'}elseif($started -and $recovered){'confirmed'}else{'not_observed'}
$record=[ordered]@{version=2;status=$status;captureOk=$CaptureOk;sourceVisible=$SourceVisible;bootStartEpoch=$BootStartEpoch;uid=$Uid;
  receiverLines=$receiver.Count;freshReceiverLines=$fresh.Count;staleReceiverLines=($receiver.Count-$fresh.Count);activityManagerLines=$activity.Count;
  writtenAt=(Get-Date).ToUniversalTime().ToString('o')}
[System.IO.File]::WriteAllText((Join-Path $Directory 'observation.json'),($record | ConvertTo-Json -Depth 4),$utf8)
Write-Output "Boot observation: $status"
