// C3A r7 attempt 2: output-only variants of the three runners and the coverage check. Pinned, counted substitutions.
// Proof of scope: reversing the substitutions and dropping the header line must reproduce the original bytes exactly.
const fs = require('fs'), crypto = require('crypto');
const D = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const HEAD = c => `${c} C3A r7 ATTEMPT 2 OUTPUT VARIANT of %F (unchanged original kept beside it): only evidence paths (android/api<N> -> android/api<N>-attempt2) and the names of the sibling variant scripts differ. Not covered by the r7 preparation hashes of the original.`;
const SPEC = {
  'run-android-c3a-r7.ps1': ['#', [
    ["docs/validacion-resolvedor-c3a-r7/android/api24/phasec3a-native'", "docs/validacion-resolvedor-c3a-r7/android/api24-attempt2/phasec3a-native'", 1],
    ['docs/validacion-resolvedor-c3a-r7/android/api$expectedApi/$Campaign"', 'docs/validacion-resolvedor-c3a-r7/android/api$expectedApi-attempt2/$Campaign"', 1]]],
  'run-c3a-twostage-r7.ps1': ['#', [
    ['docs/validacion-resolvedor-c3a-r7/android/api$Api"', 'docs/validacion-resolvedor-c3a-r7/android/api$Api-attempt2"', 1],
    ['"$tools/run-android-c3a-r7.ps1"', '"$tools/run-android-c3a-r7-attempt2.ps1"', 2],
    ["relaunch='am start (run-android-c3a-r7.ps1 -PreserveData)'", "relaunch='am start (run-android-c3a-r7-attempt2.ps1 -PreserveData)'", 1]]],
  'run-all-c3a-r7.ps1': ['#', [
    ['docs/validacion-resolvedor-c3a-r7/android/api$Api"', 'docs/validacion-resolvedor-c3a-r7/android/api$Api-attempt2"', 1],
    ['"$tools/run-android-c3a-r7.ps1"', '"$tools/run-android-c3a-r7-attempt2.ps1"', 1],
    ['"$tools/run-c3a-twostage-r7.ps1"', '"$tools/run-c3a-twostage-r7-attempt2.ps1"', 1],
    ['"$tools/check-coverage-c3a-r7.cjs"', '"$tools/check-coverage-c3a-r7-attempt2.cjs"', 2]]],
  'check-coverage-c3a-r7.cjs': ['//', [
    ["'docs/validacion-resolvedor-c3a-r7/android/api' + api)", "'docs/validacion-resolvedor-c3a-r7/android/api' + api + '-attempt2')", 1],
    ['docs/validacion-resolvedor-c3a-r7/android/api${api}${scope', 'docs/validacion-resolvedor-c3a-r7/android/api${api}-attempt2${scope', 1]]],
};
const report = {};
for (const [file, [comment, subs]] of Object.entries(SPEC)) {
  const original = fs.readFileSync(D + file, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let text = original;
  for (const [from, to, count] of subs) {
    const found = text.split(from).length - 1;
    if (found !== count) throw Error(`${file}: ${JSON.stringify(from)} found ${found}, expected ${count}`);
    text = text.split(from).join(to);
  }
  const header = HEAD(comment).replace('%F', file) + eol;
  const variant = header + text;
  // reverse proof
  let back = variant.slice(header.length);
  for (const [from, to] of [...subs].reverse()) back = back.split(to).join(from);
  if (back !== original) throw Error(file + ': reverse substitution does not reproduce the original');
  const target = file.replace(/\.(ps1|cjs)$/, '-attempt2.$1');
  fs.writeFileSync(D + target, variant, {flag: 'wx'});
  report[file] = {originalSha256: sha(fs.readFileSync(D + file)), variant: target, variantSha256: sha(fs.readFileSync(D + target)),
    substitutions: subs.map(([from, to, count]) => ({from, to, count})), headerLineAdded: true, reverseReproducesOriginal: true};
}
fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(Object.fromEntries(Object.entries(report).map(([k, v]) => [k, [v.originalSha256.slice(0, 8), v.variantSha256.slice(0, 8)]]))));
