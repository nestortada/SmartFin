// Post-simulation checks for the REAL .gitattributes on the disposable clones (read-mostly; the change-detection check
// edits three files inside the disposable clones and restores them with git afterwards).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const SIM = process.argv[2];
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { maxBuffer: 1 << 30 }).toString();
const cr = b => { let crlf = 0, loneLf = 0; for (let i = 0; i < b.length; i += 1) { if (b[i] === 13 && b[i + 1] === 10) { crlf += 1; i += 1; } else if (b[i] === 10) loneLf += 1; } return { crlf, loneLf }; };
const out = {};
const R10 = 'docs/validacion-resolvedor-c3a-r10/';
for (const clone of ['clone-lf', 'clone-crlf']) {
  const dir = path.join(SIM, clone);
  const r = {};
  // 2) the 18 recorded fingerprints of the HONOR reboot re-evaluation
  const reeval = JSON.parse(fs.readFileSync(path.join(dir, R10, 'reboot-api35-correction/reevaluation-attempt1.json'), 'utf8'));
  let match = 0; const mismatched = [];
  for (const [name, hash] of Object.entries(reeval.sourceEvidence)) {
    sha(fs.readFileSync(path.join(dir, R10, 'android/reboot-api35-attempt1', name))) === hash ? match += 1 : mismatched.push(name);
  }
  r.rebootFingerprints = { recorded: Object.keys(reeval.sourceEvidence).length, match, mismatched };
  // 5) code checked out LF; 6) Windows scripts CRLF
  const tracked = git(dir, 'ls-files', '-z').split('\0').filter(Boolean);
  const code = tracked.filter(f => /^(src|scripts|__tests__|android)\//.test(f) && !/\.(png|jpg|ttf|jar|keystore|bat|cmd)$/i.test(f));
  r.codeFilesWithCRLF = code.filter(f => cr(fs.readFileSync(path.join(dir, f))).crlf > 0);
  r.codeFilesChecked = code.length;
  r.windowsScripts = tracked.filter(f => /\.(bat|cmd)$/i.test(f)).map(f => ({ file: f, ...cr(fs.readFileSync(path.join(dir, f))) }));
  // index state of protected evidence: CRLF/mixed r9/r10 files must be stored byte-exact (i/crlf or i/mixed, attr -text)
  const eol = git(dir, 'ls-files', '--eol', '--', 'docs/validacion-resolvedor-c3a-r9', 'docs/validacion-resolvedor-c3a-r10').trim().split('\n');
  const tally = {};
  for (const line of eol) { const [i, w, attr] = line.split(/\s+/); const k = `${i} ${w} ${attr}`; tally[k] = (tally[k] ?? 0) + 1; }
  r.c3aR9R10IndexEol = tally;
  // 8) real changes in protected files are detected (byte edit, CRLF->LF and LF->CRLF)
  const crlfFile = eol.map(l => l.split('\t').pop()).find(f => /\.txt$/.test(f) && /i\/crlf/.test(eol.find(l => l.endsWith('\t' + f)) ?? ''));
  const lfHistorical = 'docs/validacion-resolvedor-c3a-r7/' + git(dir, 'ls-files', '--', 'docs/validacion-resolvedor-c3a-r7').split('\n').filter(f => /\.json$/.test(f)).map(f => f.replace('docs/validacion-resolvedor-c3a-r7/', ''))
    .find(f => { const b = fs.readFileSync(path.join(dir, 'docs/validacion-resolvedor-c3a-r7', f)); const s = cr(b); return s.loneLf > 1 && s.crlf === 0; });
  const byteFile = R10 + 'reboot-api35-correction/reevaluation-attempt1.json';
  const originals = {};
  for (const f of [crlfFile, lfHistorical, byteFile]) originals[f] = fs.readFileSync(path.join(dir, f));
  fs.writeFileSync(path.join(dir, crlfFile), Buffer.from(originals[crlfFile].toString('latin1').replace(/\r\n/g, '\n'), 'latin1'));
  fs.writeFileSync(path.join(dir, lfHistorical), Buffer.from(originals[lfHistorical].toString('latin1').replace(/\n/g, '\r\n'), 'latin1'));
  const edited = Buffer.from(originals[byteFile]); edited[10] = edited[10] === 0x20 ? 0x21 : 0x20; fs.writeFileSync(path.join(dir, byteFile), edited);
  const status = git(dir, 'status', '--porcelain', '--', crlfFile, lfHistorical, byteFile).trim().split('\n').filter(Boolean);
  r.changeDetection = { edited: [crlfFile + ' (CRLF->LF)', lfHistorical + ' (LF->CRLF)', byteFile + ' (one byte)'], detected: status };
  git(dir, 'checkout', '--', crlfFile, lfHistorical, byteFile);
  r.restoredIdentical = [crlfFile, lfHistorical, byteFile].every(f => sha(fs.readFileSync(path.join(dir, f))) === sha(originals[f]));
  r.cleanAfterRestore = git(dir, 'status', '--porcelain').trim() === '';
  out[clone] = r;
}
console.log(JSON.stringify(out, null, 2));
