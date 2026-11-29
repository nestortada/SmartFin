// READ-ONLY line-ending inventory for a .gitattributes proposal. Never writes inside the repository.
// For every "<relative path>": "<sha256>" (JSON) or "<sha256>  <path>" (text) pair found in docs/, it classifies the
// referenced file by which byte form matches: raw working-tree bytes, the git index blob (LF), the LF form, the CRLF form.
//   node eol-inventory.cjs <repo root> <output json>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const [root, out] = process.argv.slice(2);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1 << 30 });

const tracked = new Set(git('ls-files', '-z').toString().split('\0').filter(Boolean));
const untracked = git('ls-files', '-o', '--exclude-standard', '-z').toString().split('\0').filter(Boolean);

function crStats(buffer) {
  let crlf = 0, loneLf = 0, loneCr = 0, nul = false;
  for (let i = 0; i < buffer.length; i += 1) {
    const b = buffer[i];
    if (b === 0) nul = true;
    if (b === 13) { if (buffer[i + 1] === 10) { crlf += 1; i += 1; } else loneCr += 1; }
    else if (b === 10) loneLf += 1;
  }
  return { crlf, loneLf, loneCr, binary: nul };
}
const eolClass = s => s.binary ? 'binary' : s.crlf && s.loneLf ? 'mixed' : s.crlf ? 'crlf' : s.loneLf ? 'lf' : s.loneCr ? 'cr' : 'none';

// 1) untracked files: line-ending class by area/extension
const untrackedSummary = {};
const untrackedClass = {};
for (const file of untracked) {
  const full = path.join(root, file);
  let st; try { st = fs.statSync(full); } catch { continue; }
  if (!st.isFile()) continue;
  const cls = eolClass(crStats(fs.readFileSync(full)));
  untrackedClass[file] = cls;
  const area = file.split('/').slice(0, file.startsWith('docs/') ? 2 : 1).join('/');
  const key = `${area} *${path.extname(file) || '(none)'} ${cls}`;
  untrackedSummary[key] = (untrackedSummary[key] ?? 0) + 1;
}

// 2) hash references in docs/ (JSON string pairs and "<hash>  <path>" lines)
const refs = [];
const hex = /^[0-9a-f]{64}$/;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(json|txt|sha256)$/i.test(entry.name) && fs.statSync(full).size < 8 << 20) {
      const text = fs.readFileSync(full, 'utf8');
      const rel = path.relative(root, full).split(path.sep).join('/');
      for (const m of text.matchAll(/"([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+)"\s*:\s*"([0-9a-f]{64})"/g)) refs.push({ manifest: rel, file: m[1].replace(/\\/g, '/'), hash: m[2] });
      for (const m of text.matchAll(/^([0-9a-f]{64})\s+\*?([^\s]+)\s*$/gm)) refs.push({ manifest: rel, file: m[2].replace(/\\/g, '/'), hash: m[1] });
    }
  }
}
walk(path.join(root, 'docs'));

const cache = new Map();
function forms(file) {
  if (cache.has(file)) return cache.get(file);
  const full = path.join(root, file);
  let result = null;
  if (fs.existsSync(full) && fs.statSync(full).isFile()) {
    const raw = fs.readFileSync(full);
    const stats = crStats(raw);
    const text = raw.toString('latin1');
    const lf = Buffer.from(text.replace(/\r\n/g, '\n'), 'latin1');
    const crlf = Buffer.from(text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), 'latin1');
    let index = null;
    if (tracked.has(file)) { try { index = sha(git('show', ':' + file)); } catch { index = null; } }
    result = { tracked: tracked.has(file), eol: eolClass(stats), raw: sha(raw), lf: sha(lf), crlf: sha(crlf), index };
  }
  cache.set(file, result);
  return result;
}
const verdicts = {};
const byManifestArea = {};
for (const ref of refs) {
  const f = forms(ref.file);
  let v;
  if (!f) v = 'missing';
  else if (f.raw === ref.hash) v = f.index && f.index !== f.raw ? 'raw-only(worktree≠index)' : 'raw';
  else if (f.index === ref.hash) v = 'index-only';
  else if (f.lf === ref.hash) v = 'lf-form';
  else if (f.crlf === ref.hash) v = 'crlf-form';
  else v = 'none(content changed or other version)';
  const area = ref.manifest.split('/').slice(0, 2).join('/');
  const key = `${area} | ${f ? (f.tracked ? 'tracked' : 'untracked') : '-'} | ${f ? f.eol : '-'} | ${v}`;
  byManifestArea[key] = (byManifestArea[key] ?? 0) + 1;
  verdicts[v] = (verdicts[v] ?? 0) + 1;
}
const report = { refs: refs.length, distinctFiles: cache.size, verdicts, byManifestArea, untrackedSummary };
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ refs: refs.length, distinctFiles: cache.size, verdicts }, null, 1));
