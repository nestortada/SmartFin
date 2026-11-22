#Requires -Version 7
# Real Gradle tests of android/smartfin-sqlite-driver-guard.gradle (C3A r11), in isolated clones only (synthetic; no device).
# - C:\sf-guard-20261121: npm ci WITH scripts (approved driver). Each negative installs a deviation in THIS clone's
#   node_modules (or a Gradle option), runs a real Gradle build and requires: failure, the guard message, no new APK/AAB and
#   the deviated bytes unchanged by Gradle; the approved files are restored in a finally block and proven by SHA-256.
# - C:\sf-guard-noscripts-20261121: npm ci --ignore-scripts (unpatched driver).
# Positives last: each must produce its own artifact, written after the build started. Stops at the first unexpected result.
param([string]$Evidence = 'C:\sf-cifix-validation-20261121\guard-logs-v3')
$ErrorActionPreference = 'Stop'
$clone = 'C:\sf-guard-20261121'; $noScripts = 'C:\sf-guard-noscripts-20261121'
$driver = "$clone\node_modules\react-native-sqlite-storage"
$android = "$driver\platforms\android"
$java = "$android\src\main\java\org\pgsqlite\SQLitePlugin.java"
$variants = 'C:\sf-cifix-validation-20261121\guard-variants'
$approved = @{
  "$android\src\main\java\org\pgsqlite\SQLitePlugin.java" = '196e56b60e731347f39f2f53c978c3bf279842475a6c202e29fcb6d1365d4359'
  "$android\src\main\java\org\pgsqlite\SQLitePluginPackage.java" = 'c05b558702eb85057d6f1c4ca85526f56e05b065c7feabc5fda5f18c9c5a176b'
  "$android\src\main\AndroidManifest.xml" = '4fc6f66d7ebaa971cbdc862617b658d53947d9aaf1782d8977a87b3c991bdfe9'
  "$android\build.gradle" = 'c7fe92908415458652dd1893beabafbbfa5685784d8889ae8ce36d63439a17c6'
}
New-Item -ItemType Directory -Force -Path $Evidence | Out-Null
$backup = "$Evidence\approved-backup"; New-Item -ItemType Directory -Force -Path $backup | Out-Null
$summary = [System.Collections.ArrayList]::new()
function Sha([string]$path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Artifacts([string]$root) { @(Get-ChildItem "$root\android\app\build\outputs" -Recurse -Include *.apk, *.aab -ErrorAction SilentlyContinue) }
function Approved-State { foreach ($entry in $approved.GetEnumerator()) { if ((Sha $entry.Key) -ne $entry.Value) { return $false } }
  return (-not (Test-Path "$android\src\main\java\org\pgsqlite\Extra.java")) -and ((Get-Content "$driver\package.json" -Raw) -match '"version":\s*"6\.0\.1"') }
function Gradle([string]$root, [string]$name, [string[]]$arguments) {
  $log = "$Evidence\$name.log"; $started = Get-Date
  Push-Location "$root\android"
  try { & .\gradlew.bat @arguments --console=plain *> $log; $code = $LASTEXITCODE } finally { Pop-Location }
  $text = Get-Content -LiteralPath $log -Raw
  $reason = ([regex]::Match($text, '(?m)^\s*Reason: (.*)$')).Groups[1].Value
  return [ordered]@{ name = $name; args = ($arguments -join ' '); exit = $code; started = $started.ToString('o'); log = $log; reason = $reason
    guardRefused = $text.Contains('SmartFin build stopped: react-native-sqlite-storage is not the approved patched driver')
    guardVerified = $text.Contains('SmartFin SQLite driver verified')
    appOrDriverTasksRun = ([regex]::Matches($text, '(?m)^> Task :(app|react-native-sqlite-storage):')).Count
    newArtifacts = @(Artifacts $root | Where-Object { $_.LastWriteTime -ge $started } | ForEach-Object FullName) }
}
function Record($result) { [void]$summary.Add($result); $result | ConvertTo-Json -Compress -Depth 4 | Write-Output }
function Negative([string]$name, [scriptblock]$deviate, [scriptblock]$restore, [string[]]$tasks, [string]$watched, [string]$root = $clone) {
  & $deviate
  $before = if ($watched -and (Test-Path -LiteralPath $watched)) { Sha $watched } else { '-' }
  try { $r = Gradle $root $name $tasks }
  finally {
    $after = if ($watched -and (Test-Path -LiteralPath $watched)) { Sha $watched } else { '-' }
    & $restore
  }
  $r.expect = 'blocked'; $r.watchedBefore = $before; $r.watchedAfter = $after
  # The deviation must really be in place for file deviations (never the approved bytes when a file is watched).
  if ($watched -and $root -eq $clone -and $approved.ContainsKey($watched) -and $before -eq $approved[$watched] -and $name -match 'java-(original|recovery|partial|duplicated|modified|crlf)|other-java|manifest|build-gradle') {
    Record $r; throw "${name}: the deviation was not applied" }
  $r.approvedRestored = if ($root -eq $clone) { Approved-State } else { 'n/a' }
  Record $r
  if ($r.exit -eq 0 -or -not $r.guardRefused -or $r.appOrDriverTasksRun -ne 0 -or $r.newArtifacts.Count -ne 0 -or $before -ne $after -or $r.approvedRestored -eq $false) {
    throw "$name did not block as required" }
}

if (-not (Approved-State)) { throw 'The clone driver is not the approved set before the tests' }
foreach ($entry in $approved.GetEnumerator()) { Copy-Item -LiteralPath $entry.Key -Destination "$backup\$(Split-Path $entry.Key -Leaf)" -Force }
Copy-Item -LiteralPath "$driver\package.json" -Destination "$backup\package.json" -Force
$restoreAll = {
  foreach ($entry in $approved.GetEnumerator()) { Copy-Item -LiteralPath "$backup\$(Split-Path $entry.Key -Leaf)" -Destination $entry.Key -Force }
  Copy-Item -LiteralPath "$backup\package.json" -Destination "$driver\package.json" -Force
  Remove-Item -LiteralPath "$android\src\main\java\org\pgsqlite\Extra.java" -ErrorAction SilentlyContinue
}
Remove-Item -LiteralPath "$clone\android\app\build\outputs" -Recurse -Force -ErrorAction SilentlyContinue

# 1. Positive verification and task-graph coverage.
$r = Gradle $clone 'v3-g0-verify-task' @('verifySmartFinSqliteDriver'); $r.expect = 'pass'; Record $r
if ($r.exit -ne 0 -or -not $r.guardVerified) { throw 'g0 failed' }
foreach ($task in @('assembleDebug', 'assembleRelease', 'bundleRelease', 'bundleDebug', 'installDebug', ':react-native-sqlite-storage:compileReleaseJavaWithJavac', ':app:lintRelease')) {
  $r = Gradle $clone ('v3-g1-dryrun-' + ($task -replace ':', '_')) @($task, '--dry-run'); $r.expect = 'pass, guard in graph'
  $r.guardInGraph = (Get-Content -LiteralPath $r.log -Raw) -match ':verifySmartFinSqliteDriver SKIPPED'; Record $r
  if ($r.exit -ne 0 -or -not $r.guardVerified -or -not $r.guardInGraph) { throw "dry run $task failed" }
}

# 2. Negatives.
foreach ($case in @(@('original', 'assembleDebug'), @('recovery-only', 'assembleDebug'), @('recovery-only', 'assembleRelease'), @('recovery-only', 'bundleRelease'),
    @('recovery-only', 'assembleDebug|-x|verifySmartFinSqliteDriver'), @('recovery-only', ':react-native-sqlite-storage:compileReleaseJavaWithJavac'),
    @('recovery-only', 'clean'), @('partial', 'assembleDebug'), @('duplicated', 'assembleDebug'), @('modified', 'assembleDebug'), @('crlf', 'assembleDebug'))) {
  $tasks = $case[1] -split '\|'
  # Explicit deviation (the variant file is copied over the approved one); proven by watchedBefore below.
  $deviate = [scriptblock]::Create("Copy-Item -LiteralPath '$variants\$($case[0]).java' -Destination '$java' -Force")
  if ((Sha "$variants\$($case[0]).java") -eq $approved[$java]) { throw "Variant $($case[0]) is the approved file" }
  Negative ("v3-g2-java-$($case[0])-" + (($tasks -join '_') -replace ':', '_')) $deviate $restoreAll $tasks $java
}
Negative 'v3-g2-java-missing' { Remove-Item -LiteralPath $java -Force } $restoreAll @('assembleDebug') $null
Negative 'v3-g2-other-java-modified' { Add-Content -LiteralPath "$android\src\main\java\org\pgsqlite\SQLitePluginPackage.java" -Value '// changed' -NoNewline } $restoreAll @('assembleDebug') "$android\src\main\java\org\pgsqlite\SQLitePluginPackage.java"
Negative 'v3-g2-manifest-modified' { Add-Content -LiteralPath "$android\src\main\AndroidManifest.xml" -Value '<!-- changed -->' } $restoreAll @('assembleDebug') "$android\src\main\AndroidManifest.xml"
Negative 'v3-g2-extra-source-file' { Set-Content -LiteralPath "$android\src\main\java\org\pgsqlite\Extra.java" -Value 'package org.pgsqlite; class Extra {}' } $restoreAll @('assembleDebug') $java
Negative 'v3-g2-build-gradle-srcdirs-redirected' { Add-Content -LiteralPath "$android\build.gradle" -Value "`nandroid { sourceSets { main { java.srcDirs = ['redirected/java'] } } }" } $restoreAll @('assembleDebug') "$android\build.gradle"
Negative 'v3-g2-version-mismatch' { (Get-Content "$driver\package.json" -Raw) -replace '"version":\s*"6\.0\.1"', '"version": "6.0.2"' | Set-Content -LiteralPath "$driver\package.json" -NoNewline } $restoreAll @('assembleDebug') $java
$lock = $null
Negative 'v3-g2-java-unreadable-locked' { $script:lock = [System.IO.File]::Open($java, 'Open', 'Read', 'None') } { if ($script:lock) { $script:lock.Dispose(); $script:lock = $null }; & $restoreAll } @('assembleDebug') $null
Negative 'v3-g2-configuration-cache-requested' { } $restoreAll @('assembleDebug', '--configuration-cache') $java
Negative 'v3-g2-configure-on-demand' { } $restoreAll @('assembleDebug', '--configure-on-demand') $java
Negative 'v3-g4-ignore-scripts-assembleDebug' { } { } @('assembleDebug') "$noScripts\node_modules\react-native-sqlite-storage\platforms\android\src\main\java\org\pgsqlite\SQLitePlugin.java" $noScripts

# 3. Positives: each produces its own artifact, written after the build started.
foreach ($pair in @(@('assembleDebug', 'apk\debug\app-debug.apk'), @('assembleRelease', 'apk\release\app-release.apk'), @('bundleRelease', 'bundle\release\app-release.aab'))) {
  $r = Gradle $clone "v3-g3-positive-$($pair[0])" @($pair[0]); $r.expect = 'pass'
  $artifact = "$clone\android\app\build\outputs\$($pair[1])"
  $r.artifact = $artifact; $r.artifactNew = (Test-Path -LiteralPath $artifact) -and ((Get-Item -LiteralPath $artifact).LastWriteTime -ge [datetime]$r.started)
  $r.approvedAfter = Approved-State; Record $r
  if ($r.exit -ne 0 -or -not $r.guardVerified -or -not $r.artifactNew -or -not $r.approvedAfter) { throw "positive $($pair[0]) failed" }
}
Push-Location "$clone\android"; try { & .\gradlew.bat --stop *> $null } finally { Pop-Location }
Push-Location "$noScripts\android"; try { & .\gradlew.bat --stop *> $null } finally { Pop-Location }
$summary | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$Evidence\summary.json" -Encoding utf8
Write-Output "GUARD TESTS PASSED ($($summary.Count) cases)"
