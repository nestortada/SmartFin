// Compares every file of each simulated clone with the reference bytes (sim/base) by SHA-256 and summarizes by area.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SIM = process.argv[2];
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function list(root, dir = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (rel === '.git' || rel === 'node_modules' || rel === '.gitattributes') continue;
    if (e.isDirectory()) out.push(...list(root, rel)); else if (e.isFile()) out.push(rel);
  }
  return out;
}
const area = f => f.startsWith('docs/validacion-resolvedor-c3a-r9/') ? 'docs C3A r9'
  : f.startsWith('docs/validacion-resolvedor-c3a-r10/') ? 'docs C3A r10'
  : /^docs\/validacion-resolvedor-c3a(-r[1-8])?\//.test(f) ? 'docs C3A r1-r8'
  : f.startsWith('docs/') && f.split('/').length === 2 ? 'docs top-level'
  : f.startsWith('docs/') ? 'docs other evidence'
  : f.split('/')[0].includes('.') ? 'root files' : f.split('/')[0];
const base = path.join(SIM, 'base');
const files = list(base);
const ref = new Map(files.map(f => [f, sha(path.join(base, f))]));
const result = {};
for (const clone of fs.readdirSync(SIM).filter(d => d.startsWith('clone-'))) {
  const summary = {};
  const examples = {};
  for (const f of files) {
    const a = area(f);
    const s = summary[a] ??= { files: 0, identical: 0, changed: 0 };
    s.files += 1;
    const target = path.join(SIM, clone, f);
    const same = fs.existsSync(target) && sha(target) === ref.get(f);
    if (same) s.identical += 1; else { s.changed += 1; (examples[a] ??= []).length < 3 && examples[a].push(f); }
  }
  result[clone] = { summary, examples };
}
fs.writeFileSync(path.join(process.argv[3], "comparison.json"), JSON.stringify(result, null, 2));
for (const [clone, { summary }] of Object.entries(result)) {
  console.log('== ' + clone);
  for (const [a, s] of Object.entries(summary).sort()) console.log(`  ${a.padEnd(22)} files ${String(s.files).padStart(6)}  identical ${String(s.identical).padStart(6)}  changed ${String(s.changed).padStart(6)}`);
}
