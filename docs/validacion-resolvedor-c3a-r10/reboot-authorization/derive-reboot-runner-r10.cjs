// C3A r10 manual reboot test (API 24 emulator only): derives run-android-c3a-r10-reboot.ps1 from the pinned
// run-android-c3a-r10.ps1 by exact, counted substitution. Orchestration and evidence paths only: the serial is pinned to
// emulator-5554, only phasec3a-restart-stage and phasec3a-reboot-verify are accepted, and evidence goes to
// docs/validacion-resolvedor-c3a-r10/android/reboot-api24-attempt1/<campaign>. Every other line (identity, attestation,
// source checks, isolation, reset, launch, result checks) is the r10 runner byte for byte.
const fs = require('fs');
const crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dir = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
const FROM = 'run-android-c3a-r10.ps1', TO = 'run-android-c3a-r10-reboot.ps1';
const PINNED = 'd564454a778fdc9f5dacc61c808eaf699331b55b1c6163923ffe524e5d4e26cf';
const EVIDENCE = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/docs/validacion-resolvedor-c3a-r10/android';
const bytes = fs.readFileSync(dir + FROM);
if (sha(bytes) !== PINNED) throw Error('Pinned source changed: ' + sha(bytes));
let s = bytes.toString();
const allowedLine = s.split('\n').find(line => line.startsWith('$allowed=@('));
const steps = [
  ['# C3A r10 runner (derived from', '# C3A r10 REBOOT runner (derived from run-android-c3a-r10.ps1 by a pinned, exact substitution: serial pinned to emulator-5554, only phasec3a-restart-stage and phasec3a-reboot-verify, evidence under android/reboot-api24-attempt1; nothing else changes). C3A r10 runner (derived from'],
  [`[string]$Output='${EVIDENCE}/api24/phasec3a-native',`, `[string]$Output='${EVIDENCE}/reboot-api24-attempt1/phasec3a-restart-stage',`],
  [`if(-not (($Serial -eq 'emulator-5554') -or ($Serial -eq 'AXCC6R3919012932'))){throw 'Unrecognized serial'}`, `if($Serial -cne 'emulator-5554'){throw 'The reboot test is authorized only on emulator-5554'}`],
  [allowedLine, `$allowed=@('phasec3a-restart-stage','phasec3a-reboot-verify')`],
  [`if($Output -cne "${EVIDENCE}/api$expectedApi/$Campaign"){throw 'Output path must be exact'}`, `if($Output -cne "${EVIDENCE}/reboot-api24-attempt1/$Campaign"){throw 'Output path must be exact'}`],
];
for (const [a, b] of steps) {
  const found = s.split(a).length - 1;
  if (found !== 1) throw Error(`anchor found ${found} (expected 1): ${a.slice(0, 90)}`);
  s = s.split(a).join(b);
}
if (/AXCC6R3919012932/.test(s.split('\n').filter(line => !/^\s*#/.test(line)).join('\n').replace(/\$expectedApi=if\(\$Serial -eq 'emulator-5554'\)\{24\}else\{35\}/, '')))
  throw Error('HONOR serial still selectable');
if (fs.existsSync(dir + TO)) { if (sha(s) === sha(fs.readFileSync(dir + TO))) { console.log(TO, 'already derived (identical)'); process.exit(0); } throw Error(TO + ' exists and differs'); }
fs.writeFileSync(dir + TO, s, {flag: 'wx'});
console.log(TO, sha(s));
