'use strict';
// C3A r7: harness-only correction. r6 stopped at API 24 in phasec3a-driver-open-existing, record 3: the corrupted-file case
// seeded a second positive generation in the process where record 2 had activated one, which production refuses by design
// (same-process guarantee). r7 moves that record, unchanged, into its own campaign process: phasec3a-driver-open-corrupt.
// Prepares a NEW isolated synthetic workspace FROM THE AUDITED C3A r6 WORKSPACE (derived from prepare-android-c3a-r6.cjs):
// - verifies the r6 attestation, APK (hash, size, embedded attestation) and every r6 attested workspace file;
// - verifies that the r7 LF source tree C:/sf-c3a-r7-src keeps every r6 attested checkout source byte for byte (production
//   identical to r6) and differs from the r6 LF tree only in phaseC3AHarness.js, the r7 tests and the r7 tools;
// - copies the r6 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores; refuses files
//   written after the r6 attestation) and replaces ONLY phaseC3AHarness.js (phaseC3ADriverRuntime.js stays the r6 one);
// - proves that the whole r7 workspace tree equals the r6 tree except phaseC3AHarness.js and the attestation itself;
// - writes the new attestation (and its APK asset copy) without overwriting anything. No Gradle, adb or install.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const tools = path.resolve(__dirname, '../..');
const repository = 'C:/Users/nesto/Proyectos/SmartFin';
const R6 = {workspace: 'C:/sf-c3a-r6-20261108', checkout: 'C:/sf-c3a-r6-src', size: 33935048,
  attestationSha256: '96ffbe916294fc276c9182f479540ae7960d4e7e5d24cc75cf4efac3cb8ceda4',
  apkSha256: 'eb2f02d1bbdc31bf5d46c6ae773c903950877aa8f2518571cec6277c8a043712'};
const checkout = 'C:/sf-c3a-r7-src';
const workspace = 'C:/sf-c3a-r7-20261108';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const BASE = 'fc0c11462eeeea7f4825034e6c98263785f029e7';
const HARNESS = 'scripts/c3a/phaseC3AHarness.js', RUNTIME = 'scripts/c3a/phaseC3ADriverRuntime.js';
const TESTS = ['__tests__/phaseC3AHarnessR7.test.ts', '__tests__/generationChangeBeforeOpenC3AR7.test.ts'];
const R7_FILES = {'phaseC3AHarness.js': HARNESS};
const R7_TOOL = /^(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r7\.(?:cjs|ps1)|run-c3a-twostage-r7\.ps1)$/;
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const read = (root, name) => fs.readFileSync(path.join(root, name));
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);

// ─── r6, verified ────────────────────────────────────────────────────────────
const r6Attestation = read(R6.workspace, 'source-fingerprints.json');
if (sha(r6Attestation) !== R6.attestationSha256) throw Error('C3A r6 attestation changed');
const apk = read(R6.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (sha(apk) !== R6.apkSha256 || apk.length !== R6.size) throw Error('C3A r6 APK changed');
const identity = JSON.parse(read(tools, 'docs/validacion-resolvedor-c3a-r6/authorization/apk-identity.json'));
if (identity.sha256 !== R6.apkSha256 || identity.attestationSha256 !== R6.attestationSha256) throw Error('C3A r6 identity mismatch');
if (!read(R6.workspace, ASSET).equals(r6Attestation)) throw Error('C3A r6 asset attestation differs');
const r6Record = JSON.parse(r6Attestation);
if (r6Record.phase !== 'C3A r6' || r6Record.packageId !== PACKAGE || r6Record.workspace !== R6.workspace) throw Error('Not the C3A r6 attestation');
const r6Drift = Object.entries(r6Record.hashes).filter(([name, hash]) => sha(read(R6.workspace, name)) !== hash).map(([name]) => name);
if (r6Drift.length) throw Error('C3A r6 workspace changed: ' + r6Drift.join(', '));

// ─── r7 LF source tree: production identical to r6, only the authorized change ─
if (execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim() !== BASE) throw Error('r7 tree is not at fc0c114');
const sourceDrift = Object.entries(r6Record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash).map(([name]) => name);
if (sourceDrift.length) throw Error('r7 tree differs from the r6 attested sources: ' + sourceDrift.join(', '));
const status = root => execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall']).toString().split('\n').filter(Boolean);
const r6Status = new Set(status(R6.checkout));
const statusDelta = status(checkout).filter(line => !r6Status.has(line)).map(line => line.slice(3)).sort();
const allowedDelta = [...TESTS, ...fs.readdirSync(path.join(checkout, 'scripts/c3a')).filter(name => R7_TOOL.test(name)).map(name => 'scripts/c3a/' + name)].sort();
if (JSON.stringify(statusDelta) !== JSON.stringify(allowedDelta)) throw Error('r7 tree adds files beyond the authorized set: ' + statusDelta.join(', '));
const r6Tracked = [...r6Status].map(line => line.slice(3));
const modified = r6Tracked.filter(name => fs.existsSync(path.join(R6.checkout, name)) && !read(R6.checkout, name).equals(read(checkout, name)));
if (JSON.stringify(modified) !== JSON.stringify([HARNESS])) throw Error('r7 tree modifies files beyond the harness: ' + modified.join(', '));
for (const name of [HARNESS, RUNTIME, ...TESTS]) if (!read(checkout, name).equals(read(tools, name))) throw Error('r7 tree differs from the worktree: ' + name);
if (!read(checkout, RUNTIME).equals(read(R6.workspace, 'phaseC3ADriverRuntime.js'))) throw Error('Driver runtime differs from r6');
const harnessJs = read(checkout, HARNESS);
if (/jest\.|smartfin\.db"\)\.delete/.test(harnessJs.toString())) throw Error('Forbidden probe content');

// ─── Copy r6 (sources only) ──────────────────────────────────────────────────
const attestedAt = fs.statSync(path.join(R6.workspace, 'source-fingerprints.json')).mtimeMs;
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(R6.workspace, file);
  const parts = relative.split(path.sep);
  // The r6 attestation itself is never copied: r7 writes its own (the asset copy is compared, then rewritten).
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
const lateFiles = [];
fs.cpSync(R6.workspace, workspace, {recursive: true, filter(file) {
  if (skip(file)) return false;
  const stat = fs.lstatSync(file);
  if (stat.isFile() && stat.mtimeMs > attestedAt + 1000) lateFiles.push(path.relative(R6.workspace, file).split(path.sep).join('/'));
  return true;
}});
if (lateFiles.length) throw Error('Files written after the r6 attestation were copied; remove ' + workspace + ' and review: ' + lateFiles.join(', '));
fs.symlinkSync(path.join(repository, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, 'phaseC3AHarness.js'), harnessJs);

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r6Attestation);
record.hashes['phaseC3AHarness.js'] = sha(harnessJs);
record.adaptations['phaseC3AHarness.js'] = 'C3A campaigns on the real production resolver and driver (r7: phasec3a-driver-open-corrupt in its own campaign process)';
record.harnessSources[path.join(tools, HARNESS).split(path.sep).join('/')] = sha(harnessJs);
for (const [file, hash] of Object.entries(record.harnessSources)) if (sha(fs.readFileSync(file)) !== hash) throw Error('Harness source differs: ' + file);
const differences = [...new Set([...Object.keys(r6Record.hashes), ...Object.keys(record.hashes)])]
  .filter(name => r6Record.hashes[name] !== record.hashes[name]).sort();
if (JSON.stringify(differences) !== JSON.stringify(Object.keys(R7_FILES).sort())) throw Error('Attested files differ from C3A r6 beyond the harness: ' + differences.join(', '));
if (JSON.stringify(record.originalHashes) !== JSON.stringify(r6Record.originalHashes)) throw Error('Checkout sources differ from C3A r6');
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
// Whole-tree proof: every copied file equals r6 except phaseC3AHarness.js (the attestation is written below).
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(root === workspace ? R6.workspace : root, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r6Tree = walk(R6.workspace), r7Tree = walk(workspace);
const treeDifferences = [...new Set([...r6Tree, ...r7Tree])].filter(name =>
  !r6Tree.includes(name) || !r7Tree.includes(name) || !read(R6.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.keys(R7_FILES).sort())) throw Error('Workspace tree differs from r6: ' + treeDifferences.join(', '));
// Driver: vendor JS layer and patched SQLitePlugin.java equal the audited fidelity table (unchanged since r5).
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
for (const file of ['package.json', 'sqlite.js', 'lib/sqlite.core.js'])
  if (sha(read(workspace, 'vendor/sqlite/' + file)) !== fidelity.files[file]) throw Error('Vendor driver differs: ' + file);
if (sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava) throw Error('Patched driver differs');
if (JSON.stringify(record.driverFidelity) !== JSON.stringify(r6Record.driverFidelity)) throw Error('Driver fidelity record changed');
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
const harnessText = harnessJs.toString();
if (/react-native-sqlite-storage\//.test(harnessText)) throw Error('Driver subpath required by the harness');
if (!read(workspace, 'metro.config.js').toString().includes("if(name==='react-native-sqlite-storage')return {type:'sourceFile',filePath:path.join(__dirname,'vendor/sqlite/sqlite.js')}"))
  throw Error('Workspace driver mapping changed');
for (const text of ["'phasec3a-driver-open-existing', 'phasec3a-driver-open-corrupt',", 'async function runDriverOpenCorrupt(d) {',
  "if (campaign === 'phasec3a-driver-open-corrupt') return runDriverOpenCorrupt(d);",
  "check(driverRuntime.mode() === 'callback' && currentDatabaseBinding() === undefined,",
  'const result = await driverRuntime.withPromiseRuntime(async open => {', "const other = await driverRuntime.open('c3a-other.db');"])
  if (!harnessText.includes(text)) throw Error('r7 harness correction missing: ' + text);
const existing = harnessText.slice(harnessText.indexOf('async function runDriverOpenExisting(d) {'), harnessText.indexOf('async function runDriverOpenCorrupt(d) {'));
if (existing.includes("armRace('race-corrupt')")) throw Error('The corrupted-file case is still in phasec3a-driver-open-existing');

record.workspace = workspace;
record.phase = 'C3A r7';
record.sourceBase = {commit: BASE, checkout, note: 'C3A r6 LF tree + the r7 harness change (phaseC3AHarness.js), its tests and the r7 tools; production identical to r6'};
record.c3aR6Superseded = {attestationSha256: R6.attestationSha256, apkSha256: R6.apkSha256, workspace: R6.workspace,
  stop: 'API 24, phasec3a-driver-open-existing record 3 (campaign 22/28): second positive generation seeded in the same process, refused by design (obsolete database generation)'};
record.r7DifferencesFromR6 = differences;
record.r7TreeDifferencesFromR6 = treeDifferences;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, packageId: record.packageId, phase: record.phase, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, r7DifferencesFromR6: differences, treeDifferences,
  productionTreeSha256: record.productionTreeSha256, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
