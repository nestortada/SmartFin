'use strict';
// Phase 1a.4B, CURRENT generation of scripts/phase1a4b/phase1a3bProbes.ts (integrity before migrations, attempt 7).
// scripts/phase1a4b/derive-probes.cjs is the frozen r5 generator (pinned by docs/validacion-fase1a4b/r5/authorization/inputs.sha256.json,
// b3db9aad…); it is never modified. This generator runs its exact bytes in memory (its file writes are captured, nothing is
// written by it) and then applies the attempt 7 delta: the third observed Android spelling of the missing-table error, from
// the API 35 AOSP emulator, " (code 1 SQLITE_ERROR): , while compiling: " with no suffix. The two earlier spellings, the
// listed statement and every other restriction of the classifier are unchanged.
//   node derive-probes-current.cjs --out <new file>                current classifier (6d2fb7ed…)
//   node derive-probes-current.cjs --version r5 --out <new file>   historical r5 classifier (508a88e5…), reproduced as is
// The output file must not exist and can never be scripts/phase1a4b/phase1a3bProbes.ts (the approved classifier is only read).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const root = path.resolve(__dirname, '../..');
const R5_GENERATOR = path.join(__dirname, 'derive-probes.cjs');
const R5_GENERATOR_SHA256 = 'b3db9aadcae6a9558fd197e9218a34c0a2162d95c8d4aaac2b36b79145a2b796';
const APPROVED = path.join(root, 'scripts/phase1a4b/phase1a3bProbes.ts');
const EXPECTED = {r5: '508a88e5dc97265eec2b488d9e47dcf5c7852736dc742ad2d18f395fafb53b26', current: '6d2fb7ed87317e7653f697a19a5e89e51065e99b4824dcaf6f83b5044bda3495'};
/** Attempt 7 delta: exact substitutions, each anchor present exactly once in the r5 output. */
const ATTEMPT7_DELTA = [
  ['/** 1a.4B r5: the two observed Android spellings: text between the table name and the statement, and after the statement. */\n',
    '/** 1a.4B r5: the observed Android spellings: text between the table name and the statement, and after the statement. */\n'],
  ["  { code: ' (Sqlite code 1 SQLITE_ERROR): , while compiling: ', suffix: ', (OS error - 2:No such file or directory)' }, // API 35 (r4 HONOR)\n];\n",
    "  { code: ' (Sqlite code 1 SQLITE_ERROR): , while compiling: ', suffix: ', (OS error - 2:No such file or directory)' }, // API 35 (r4 HONOR)\n" +
    "  { code: ' (code 1 SQLITE_ERROR): , while compiling: ', suffix: '' }, // API 35 (AOSP emulator, integrity attempt 6)\n];\n"],
  [' * Android driver in one of its two observed spellings, with the compiled statement equal to a listed statement for <t>.\n',
    ' * Android driver in one of its three observed spellings, with the compiled statement equal to a listed statement for <t>.\n'],
];

/** The r5 generator's output, produced by its own frozen code with its file system writes captured in memory. */
function generateR5() {
  const code = fs.readFileSync(R5_GENERATOR);
  if (sha(code) !== R5_GENERATOR_SHA256) throw Error('The frozen r5 generator changed: ' + R5_GENERATOR);
  const destination = APPROVED;
  let written = null;
  const captured = {...fs,
    existsSync: file => (path.resolve(file) === destination ? false : fs.existsSync(file)),
    writeFileSync: (file, data) => {
      if (path.resolve(file) !== destination || written !== null) throw Error('Unexpected write by the r5 generator: ' + file);
      written = String(data);
    }};
  const fakeRequire = name => (name === 'node:fs' ? captured : require(name));
  const quietConsole = {log: () => undefined};
  const process_ = {argv: [process.argv[0], R5_GENERATOR]};
  // eslint-disable-next-line no-new-func
  new Function('require', '__dirname', '__filename', 'process', 'console', code.toString('utf8'))(fakeRequire, __dirname, R5_GENERATOR, process_, quietConsole);
  if (written === null) throw Error('The r5 generator produced no output');
  return written;
}

function generate(version) {
  if (!(version in EXPECTED)) throw Error('Unknown version: ' + version);
  const text = derive(version);
  if (sha(text) !== EXPECTED[version]) throw Error(`Generated ${version} classifier is not the expected one: ${sha(text)}`);
  return text;
}

function derive(version) {
  const r5 = generateR5();
  if (version === 'r5') return r5;
  let text = r5;
  for (const [from, to] of ATTEMPT7_DELTA) {
    const n = text.split(from).length - 1;
    if (n !== 1) throw Error('Attempt 7 anchor found ' + n + ' times: ' + from.slice(0, 80));
    text = text.replace(from, () => to);
  }
  return text;
}

module.exports = {generate, EXPECTED, ATTEMPT7_DELTA};

if (require.main === module) {
  const args = process.argv.slice(2);
  let version = 'current', out = null;
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] === '--version' && ['r5', 'current'].includes(args[i + 1])) version = args[i + 1];
    else if (args[i] === '--out' && args[i + 1]) out = path.resolve(args[i + 1]);
    else throw Error('Usage: derive-probes-current.cjs [--version r5|current] --out <new file>');
  }
  if (!out) throw Error('--out <new file> is required');
  if (out.toLowerCase() === APPROVED.toLowerCase()) throw Error('Refusing to write the approved classifier: ' + APPROVED);
  if (fs.existsSync(out)) throw Error('Output exists; do not overwrite: ' + out);
  const text = generate(version);
  if (sha(text) !== EXPECTED[version]) throw Error(`Generated ${version} classifier is not the expected one: ${sha(text)}`);
  fs.writeFileSync(out, text, {flag: 'wx'});
  console.log(JSON.stringify({version, out, sha256: sha(text), equalsApproved: version === 'current' ? text === fs.readFileSync(APPROVED, 'utf8') : undefined}));
}
