'use strict';
// C3A r6: harness-only correction of the driver initialization in phasec3a-driver-open-existing (r5 stopped at API 24,
// campaign 22/28, TypeError at lib/sqlite.core.js:302: the campaign opened the driver directly in its callback runtime).
// Prepares a NEW isolated synthetic workspace FROM THE VERIFIED C3A r5 WORKSPACE (not from the 1a.4B base):
// - verifies the r5 attestation, APK (hash, size, embedded attestation) and every r5 attested workspace file;
// - verifies that the r6 LF source tree C:/sf-c3a-r6-src keeps every r5 attested checkout source byte for byte (production
//   identical to r5) and differs from the r5 LF tree only in the authorized harness files and their test;
// - copies the r5 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores; refuses files
//   written after the r5 attestation) and replaces ONLY phaseC3AHarness.js, adding phaseC3ADriverRuntime.js;
// - proves that the whole r6 workspace tree equals the r5 tree except those two files and the attestation itself;
// - writes the new attestation (and its APK asset copy) without overwriting anything. No Gradle, adb or install.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const tools = path.resolve(__dirname, '../..');
const repository = 'C:/Users/nesto/Proyectos/SmartFin';
const R5 = {workspace: 'C:/sf-c3a-r5-20261108', checkout: 'C:/sf-c3a-r5-src', size: 33931548,
  attestationSha256: 'f58996c98a0d49bc4153460e10c09fa803387fb7bd435cc9b22b63c407ad5d44',
  apkSha256: '248ab0bfd03b6c7890cbc69e964e1dcae4ed9a1742c780484f54ce9edd6d31f1'};
const checkout = 'C:/sf-c3a-r6-src';
const workspace = 'C:/sf-c3a-r6-20261108';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const BASE = 'fc0c11462eeeea7f4825034e6c98263785f029e7';
const HARNESS = 'scripts/c3a/phaseC3AHarness.js', RUNTIME = 'scripts/c3a/phaseC3ADriverRuntime.js', TEST = '__tests__/phaseC3ADriverRuntimeR6.test.ts';
const R6_FILES = {'phaseC3AHarness.js': HARNESS, 'phaseC3ADriverRuntime.js': RUNTIME};
const R6_TOOL = /^(?:(?:apk-identity|inventory|prepare-android|run-android|run-all)-c3a-r6\.(?:cjs|ps1)|run-c3a-twostage-r6\.ps1)$/;
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const read = (root, name) => fs.readFileSync(path.join(root, name));
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);

// ─── r5, verified ────────────────────────────────────────────────────────────
const r5Attestation = read(R5.workspace, 'source-fingerprints.json');
if (sha(r5Attestation) !== R5.attestationSha256) throw Error('C3A r5 attestation changed');
const apk = read(R5.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (sha(apk) !== R5.apkSha256 || apk.length !== R5.size) throw Error('C3A r5 APK changed');
const identity = JSON.parse(read(tools, 'docs/validacion-resolvedor-c3a-r5/authorization/apk-identity.json'));
if (identity.sha256 !== R5.apkSha256 || identity.attestationSha256 !== R5.attestationSha256) throw Error('C3A r5 identity mismatch');
if (!read(R5.workspace, ASSET).equals(r5Attestation)) throw Error('C3A r5 asset attestation differs');
const r5Record = JSON.parse(r5Attestation);
if (r5Record.phase !== 'C3A r5' || r5Record.packageId !== PACKAGE || r5Record.workspace !== R5.workspace) throw Error('Not the C3A r5 attestation');
const r5Drift = Object.entries(r5Record.hashes).filter(([name, hash]) => sha(read(R5.workspace, name)) !== hash).map(([name]) => name);
if (r5Drift.length) throw Error('C3A r5 workspace changed: ' + r5Drift.join(', '));

// ─── r6 LF source tree: production identical to r5, only the authorized change ─
if (execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim() !== BASE) throw Error('r6 tree is not at fc0c114');
const sourceDrift = Object.entries(r5Record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash).map(([name]) => name);
if (sourceDrift.length) throw Error('r6 tree differs from the r5 attested sources: ' + sourceDrift.join(', '));
const status = root => execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall']).toString().split('\n').filter(Boolean);
const r5Status = new Set(status(R5.checkout));
const statusDelta = status(checkout).filter(line => !r5Status.has(line)).map(line => line.slice(3)).sort();
const allowedDelta = [TEST, RUNTIME, ...fs.readdirSync(path.join(checkout, 'scripts/c3a')).filter(name => R6_TOOL.test(name)).map(name => 'scripts/c3a/' + name)].sort();
if (JSON.stringify(statusDelta) !== JSON.stringify(allowedDelta)) throw Error('r6 tree adds files beyond the authorized set: ' + statusDelta.join(', '));
const r5Tracked = [...r5Status].map(line => line.slice(3));
const modified = r5Tracked.filter(name => fs.existsSync(path.join(R5.checkout, name)) && !read(R5.checkout, name).equals(read(checkout, name)));
if (JSON.stringify(modified) !== JSON.stringify([HARNESS])) throw Error('r6 tree modifies files beyond the harness: ' + modified.join(', '));
for (const name of [HARNESS, RUNTIME, TEST]) if (!read(checkout, name).equals(read(tools, name))) throw Error('r6 tree differs from the worktree: ' + name);
const harnessJs = read(checkout, HARNESS), runtimeJs = read(checkout, RUNTIME);
if (/jest\.|smartfin\.db"\)\.delete/.test(harnessJs.toString() + runtimeJs.toString())) throw Error('Forbidden probe content');

// ─── Copy r5 (sources only) ──────────────────────────────────────────────────
const attestedAt = fs.statSync(path.join(R5.workspace, 'source-fingerprints.json')).mtimeMs;
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(R5.workspace, file);
  const parts = relative.split(path.sep);
  // The r5 attestation itself is never copied: r6 writes its own (the asset copy is compared, then rewritten).
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
const lateFiles = [];
fs.cpSync(R5.workspace, workspace, {recursive: true, filter(file) {
  if (skip(file)) return false;
  const stat = fs.lstatSync(file);
  if (stat.isFile() && stat.mtimeMs > attestedAt + 1000) lateFiles.push(path.relative(R5.workspace, file).split(path.sep).join('/'));
  return true;
}});
if (lateFiles.length) throw Error('Files written after the r5 attestation were copied; remove ' + workspace + ' and review: ' + lateFiles.join(', '));
fs.symlinkSync(path.join(repository, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, 'phaseC3AHarness.js'), harnessJs);
fs.writeFileSync(path.join(workspace, 'phaseC3ADriverRuntime.js'), runtimeJs);

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r5Attestation);
record.hashes['phaseC3AHarness.js'] = sha(harnessJs);
record.hashes['phaseC3ADriverRuntime.js'] = sha(runtimeJs);
record.adaptations['phaseC3AHarness.js'] = 'C3A campaigns on the real production resolver and driver (r6: direct driver opens through phaseC3ADriverRuntime.js)';
record.adaptations['phaseC3ADriverRuntime.js'] = 'C3A r6 harness: driver promise runtime initialized as production does (enablePromise(true)) for the direct opens';
record.harnessSources[path.join(tools, HARNESS).split(path.sep).join('/')] = sha(harnessJs);
record.harnessSources[path.join(tools, RUNTIME).split(path.sep).join('/')] = sha(runtimeJs);
for (const [file, hash] of Object.entries(record.harnessSources)) if (sha(fs.readFileSync(file)) !== hash) throw Error('Harness source differs: ' + file);
const differences = [...new Set([...Object.keys(r5Record.hashes), ...Object.keys(record.hashes)])]
  .filter(name => r5Record.hashes[name] !== record.hashes[name]).sort();
if (JSON.stringify(differences) !== JSON.stringify(Object.keys(R6_FILES).sort())) throw Error('Attested files differ from C3A r5 beyond the harness: ' + differences.join(', '));
if (JSON.stringify(record.originalHashes) !== JSON.stringify(r5Record.originalHashes)) throw Error('Checkout sources differ from C3A r5');
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
// Whole-tree proof: every copied file equals r5 except the two harness files (the attestation is written below).
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(root === workspace ? R5.workspace : root, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r5Tree = walk(R5.workspace), r6Tree = walk(workspace);
const treeDifferences = [...new Set([...r5Tree, ...r6Tree])].filter(name =>
  !r5Tree.includes(name) || !r6Tree.includes(name) || !read(R5.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.keys(R6_FILES).sort())) throw Error('Workspace tree differs from r5: ' + treeDifferences.join(', '));
// Driver: vendor JS layer and patched SQLitePlugin.java equal the audited fidelity table (unchanged since r5).
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
for (const file of ['package.json', 'sqlite.js', 'lib/sqlite.core.js'])
  if (sha(read(workspace, 'vendor/sqlite/' + file)) !== fidelity.files[file]) throw Error('Vendor driver differs: ' + file);
if (sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava) throw Error('Patched driver differs');
if (JSON.stringify(record.driverFidelity) !== JSON.stringify(r5Record.driverFidelity)) throw Error('Driver fidelity record changed');
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
const harnessText = harnessJs.toString();
// The workspace Metro config maps only the bare package name to vendor/sqlite: no driver subpath may be required.
if (/react-native-sqlite-storage\//.test(harnessText + runtimeJs.toString())) throw Error('Driver subpath required by the harness');
if (!read(workspace, 'metro.config.js').toString().includes("if(name==='react-native-sqlite-storage')return {type:'sourceFile',filePath:path.join(__dirname,'vendor/sqlite/sqlite.js')}"))
  throw Error('Workspace driver mapping changed');
for (const text of ["import {createDriverRuntime} from './phaseC3ADriverRuntime';", 'const driverRuntime = createDriverRuntime(sqliteDriver);',
  'const result = await driverRuntime.withPromiseRuntime(async open => {', "const other = await driverRuntime.open('c3a-other.db');"])
  if (!harnessText.includes(text)) throw Error('r6 harness correction missing: ' + text);
if (!runtimeJs.toString().includes('driver.enablePromise(true);')) throw Error('r6 runtime initialization missing');

record.workspace = workspace;
record.phase = 'C3A r6';
record.sourceBase = {commit: BASE, checkout, note: 'C3A r5 LF tree + the r6 harness change (phaseC3AHarness.js, phaseC3ADriverRuntime.js) and its test; production identical to r5'};
record.c3aR5Superseded = {attestationSha256: R5.attestationSha256, apkSha256: R5.apkSha256, workspace: R5.workspace,
  stop: 'API 24, phasec3a-driver-open-existing (campaign 22/28): TypeError at lib/sqlite.core.js:302 (harness opened the driver in its callback runtime)'};
record.r6DifferencesFromR5 = differences;
record.r6TreeDifferencesFromR5 = treeDifferences;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, packageId: record.packageId, phase: record.phase, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, r6DifferencesFromR5: differences, treeDifferences,
  productionTreeSha256: record.productionTreeSha256, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
