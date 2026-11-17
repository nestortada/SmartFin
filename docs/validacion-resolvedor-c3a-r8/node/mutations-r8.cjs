// C3A r8: mutation run of the adoption rules. Each mutation disables ONE check( of phaseC3AAdoptionR8.js (the rule becomes
// a no-op) and runs the r8 rule tests: a mutation survives if the tests still pass. The file is restored byte for byte.
const fs = require('fs'), cp = require('child_process'), crypto = require('crypto');
const W = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/';
const FILE = W + 'scripts/c3a/phaseC3AAdoptionR8.js';
const original = fs.readFileSync(FILE);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const text = original.toString();
const positions = [];
for (let at = text.indexOf('check('); at >= 0; at = text.indexOf('check(', at + 1)) {
  const lineStart = text.lastIndexOf('\n', at) + 1;
  const line = text.slice(lineStart, text.indexOf('\n', at));
  if (line.trimStart().startsWith('//') || line.includes('const check =')) continue;
  positions.push({at, line: text.slice(0, at).split('\n').length, source: line.trim().slice(0, 110)});
}
const results = [];
try {
  for (const p of positions) {
    const mutated = text.slice(0, p.at) + 'noop_(' + text.slice(p.at + 'check('.length);
    fs.writeFileSync(FILE, mutated.replace("const check = ", "const noop_ = () => {};\nconst check = "));
    const run = cp.spawnSync('npx', ['jest', '__tests__/phaseC3AAdoptionR8.test.ts', '--silent'], {cwd: W, shell: true, encoding: 'utf8'});
    results.push({line: p.line, killed: run.status !== 0, source: p.source});
    process.stdout.write(run.status !== 0 ? '.' : 'S');
  }
} finally { fs.writeFileSync(FILE, original); }
if (sha(fs.readFileSync(FILE)) !== sha(original)) throw Error('Rules file not restored');
const survivors = results.filter(r => !r.killed);
const report = {file: 'scripts/c3a/phaseC3AAdoptionR8.js', sha256: sha(original), mutations: results.length, killed: results.length - survivors.length, survivors, results};
fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 1) + '\n');
console.log('\n' + JSON.stringify({mutations: report.mutations, killed: report.killed, survivors}, null, 1));
