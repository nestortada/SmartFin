# C3A r9 DIAGNOSTIC runner (derived from run-c3a-twostage-r8.ps1; synthetic package only). NOT a C3A validation: it runs
# only the controlled reproduction of the early native adoption and collects its physical captures.
# Run from the LF source checkout C:/sf-c3a-r9-src. Procedure: phasec3adiag-stage (clean synthetic package; the campaign
# runner clears ONLY com.smartfin.snapshot5b2.tests) kept alive -> am force-stop of the synthetic package, verified with
# pidof and ps (no arbitrary wait) -> relaunch (am start) of phasec3adiag-verify with -PreserveData (no pm clear, no
# uninstall) -> adb pull of the synthetic package's external capture directory -> host analysis (phaseC3APhysicalR9.cjs).
# Stops at the first failure: no retry, no rebuild, no change. Never reboots the device, never touches com.smartfin.
# Effects of force-stop: the process dies and the package is left "stopped" until am start relaunches it; on Android 15
# leaving that state may deliver BOOT_COMPLETED to the synthetic recovery receiver, which is exactly what is observed.
param(
  [Parameter(Mandatory=$true)][string]$Serial,
  [Parameter(Mandatory=$true)][int]$Api
)
$ErrorActionPreference='Stop'
if((Get-Location).Path -ne 'C:\sf-c3a-r9-src'){throw 'Run from the LF source checkout C:/sf-c3a-r9-src'}
if(-not (($Serial -eq 'emulator-5554' -and $Api -eq 24) -or ($Serial -eq 'AXCC6R3919012932' -and $Api -eq 35))){throw 'Only the two authorized targets are supported'}
$tools='C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a'
$evidence="C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r9/android/api$Api"
$package='com.smartfin.snapshot5b2.tests'
$out="$evidence/diagnostic"
if(Test-Path -LiteralPath $out){throw 'Diagnostic evidence exists; do not overwrite'}
if(Test-Path -LiteralPath "$evidence/physical"){throw 'Physical evidence exists; do not overwrite'}
New-Item -ItemType Directory -Path $out -Force | Out-Null
function Write-Json([string]$Path,$Value){[System.IO.File]::WriteAllText($Path,($Value | ConvertTo-Json -Depth 6),[System.Text.UTF8Encoding]::new($false))}

# Stage A: kept alive (-KeepRunning) so that its termination is explicit and verified here.
& "$tools/run-android-c3a-r9.ps1" -Serial $Serial -Campaign 'phasec3adiag-stage' -Output "$evidence/phasec3adiag-stage" -KeepRunning
$pidBefore=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim()
if(-not $pidBefore){throw 'Stage A process not alive before termination'}
& adb -s $Serial shell am force-stop $package
if($LASTEXITCODE -ne 0){throw 'am force-stop failed'}
$pidAfter=$pidBefore
$deadline=(Get-Date).AddSeconds(15)
while((Get-Date) -lt $deadline){
  $pidAfter=((& adb -s $Serial shell pidof $package 2>$null) -join '').Trim()
  if(-not $pidAfter){break}
  Start-Sleep -Milliseconds 200
}
if($pidAfter){throw "Stage A process still alive after force-stop: $pidAfter"}
$psList=(& adb -s $Serial shell ps) -join "`n"
if($LASTEXITCODE -ne 0){throw 'ps failed'}
if($psList -match [regex]::Escape($package)){throw 'Synthetic package still listed by ps'}
Write-Json "$out/termination.json" ([ordered]@{stageA='phasec3adiag-stage';stageB='phasec3adiag-verify';pidBeforeForceStop=$pidBefore;pidAfterForceStop='';
  forceStopAt=(Get-Date).ToUniversalTime().ToString('o');dataCleared=$false;relaunch='am start (run-android-c3a-r9.ps1 -PreserveData)'})

# Stage B: new process, same data (no pm clear). The native opener that runs before JS is captured inside withDatabase.
& "$tools/run-android-c3a-r9.ps1" -Serial $Serial -Campaign 'phasec3adiag-verify' -Output "$evidence/phasec3adiag-verify" -PreserveData

# Physical evidence: copies and capture log written by the synthetic package in its own external files dir.
& adb -s $Serial pull "/sdcard/Android/data/$package/files/phasec3a-physical" "$evidence/physical"
if($LASTEXITCODE -ne 0){throw 'Pull of the physical captures failed'}
if(-not (Test-Path -LiteralPath "$evidence/physical/captures.jsonl")){throw 'Capture log missing after pull'}
& node "$tools/phaseC3APhysicalR9.cjs" "$evidence"
if($LASTEXITCODE -ne 0){throw "Diagnostic evidence incomplete on API $Api (see $evidence/analysis.json)"}
Write-Output "Diagnostic run complete on $Serial; analysis in $evidence/analysis.json."
