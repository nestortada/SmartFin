param([Parameter(Mandatory=$true)][string]$Serial,[Parameter(Mandatory=$true)][int]$Api)
$ErrorActionPreference='Stop'
if(-not (($Serial -eq 'emulator-5554' -and $Api -eq 24) -or ($Serial -eq 'AXCC6R3919012932' -and $Api -eq 35))){throw 'Only the two authorized targets are supported'}
# 1a.4B campaigns first (phase1a4b-unknown-restart keeps the data of phase1a4b-unknown). Then the 25 regression campaigns
# of 1a.4A r2 in the same order, against the 1a.4B Node reference (real 1a.4B logic; derived 1a.3B probes), and the
# 1a.2/6B.3/6A regressions with their original oracles (each restart campaign keeps the data of the one right before it).
# C3A r6 (derived from run-all-c3a-r5.ps1; same campaigns, order and preserved-data pairs).
# C3A campaigns first (init-resume and restart-verify keep the data of the campaign right before them; the device-reboot
# check is manual: phasec3a-restart-stage, adb reboot, then phasec3a-reboot-verify with -PreserveData). Then the 32 1a.4B r5
# regression campaigns, unchanged, against their unchanged Node references.
# C3A r4: the single-process phasec3a-js-adopt of r3 is replaced by three two-process pairs (run-c3a-twostage-r4.ps1):
# adopt, adopt-wal and same-process (negative test + real restart). Each pair: one am force-stop, verified with pidof,
# and one relaunch (am start) with -PreserveData. Every other campaign keeps its r3 order.
foreach($campaign in @('phasec3a-native','phasec3a-js-fresh')){
  $preserve=$campaign -in @('phasec3a-init-resume','phasec3a-restart-verify','phase1a4b-unknown-restart','phase1a4a-unknown-restart','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3a-unknown-restart','phase6b3-unknown-restart')
  C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-android-c3a-r6.ps1 -Serial $Serial -Campaign $campaign -Output "C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r6/android/api$Api/$campaign" -PreserveData:$preserve
}
foreach($pair in @('adopt','adopt-wal','same-process')){
  C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-c3a-twostage-r6.ps1 -Serial $Serial -Api $Api -Pair $pair
}
foreach($campaign in @('phasec3a-refused-journal','phasec3a-refused-corrupt','phasec3a-refused-unsupported','phasec3a-refused-incomplete','phasec3a-refused-unrecognized','phasec3a-refused-lost','phasec3a-refused-identity','phasec3a-refused-pointer','phasec3a-refused-legacy-empty','phasec3a-refused-legacy-invalid','phasec3a-refused-legacy-foreign','phasec3a-refused-registered-empty','phasec3a-refused-registered-foreign','phasec3a-driver-open-existing','phasec3a-stale','phasec3a-capture','phasec3a-init-interrupted','phasec3a-init-resume','phasec3a-restart-stage','phasec3a-restart-verify','phase1a4b-register','phase1a4b-reversal','phase1a4b-guards','phase1a4b-idempotency','phase1a4b-atomicity','phase1a4b-unknown','phase1a4b-unknown-restart','phase1a4a-creation','phase1a4a-lifecycle','phase1a4a-compatibility','phase1a4a-invariants','phase1a4a-atomicity','phase1a4a-unknown','phase1a4a-unknown-restart','phase1a3b-upgrade','phase1a3b-startup-seed','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3b-migration-atomicity','phase1a3b-integrity','phase1a3b-flows','phase1a3a-identity','phase1a3a-atomicity','phase1a3a-unknown','phase1a3a-unknown-restart','phase6b3-atomicity','phase1a2-atomicity-historical','phase1a2-statements','phase6b3-probes','phase6b3-unknown','phase6b3-unknown-restart','phase6a-precision')){
  $preserve=$campaign -in @('phasec3a-init-resume','phasec3a-restart-verify','phase1a4b-unknown-restart','phase1a4a-unknown-restart','phase1a3b-startup-upgrade','phase1a3b-upgrade-restart','phase1a3a-unknown-restart','phase6b3-unknown-restart')
  C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-android-c3a-r6.ps1 -Serial $Serial -Campaign $campaign -Output "C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r6/android/api$Api/$campaign" -PreserveData:$preserve
}
