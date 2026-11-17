'use strict';
// C3A r8: harness-only correction (derived from prepare-android-c3a-r8.cjs). r8 passed API 24 (61/61, attempt 2) and stopped
// on API 35 in phasec3a-js-adopt-verify: a production native opener (financial-deletion recovery) had adopted the legacy
// installation before the stage B JS check, which assumed nothing resolves before JavaScript. r8 makes stage B accept the
// two legitimate orders (rules in the new harness module phaseC3AAdoptionR8.js) and adds nothing to production or Kotlin.
// Prepares a NEW isolated synthetic workspace FROM THE AUDITED C3A r8 WORKSPACE:
// - verifies the r8 attestation, APK (hash, size, embedded attestation) and every r8 attested workspace file;
// - verifies that the r8 LF source tree C:/sf-c3a-r8-src keeps every r8 attested checkout source byte for byte (production
//   identical to r8) and differs from the r8 LF tree only in phaseC3AHarness.js, phaseC3AAdoptionR8.js (new), the r8 tests
//   and the r8 tools;
// - copies the r8 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores; refuses files
//   written after the r8 attestation), replaces phaseC3AHarness.js and adds phaseC3AAdoptionR8.js; nothing else;
// - proves that the whole r8 workspace tree equals the r8 tree except those two files and the attestation itself;
// - writes the new attestation (and its APK asset copy) without overwriting anything. No Gradle, adb or install.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const tools = path.resolve(__dirname, '../..');
const repository = 'C:/Users/nesto/Proyectos/SmartFin';
const R7 = {workspace: 'C:/sf-c3a-r7-20261108', checkout: 'C:/sf-c3a-r7-src', size: 33936904,
  attestationSha256: '4080b75c263498dc1187fe7820d4fdaf2ca45f61e314dd74556c73c193484cd0',
  apkSha256: 'a388eba66cc7723d3593b71f59b054f69e5e73b6f05c0a1962be7369b4244123'};
const checkout = 'C:/sf-c3a-r8-src';
const workspace = 'C:/sf-c3a-r8-20261110';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const BASE = 'fc0c11462eeeea7f4825034e6c98263785f029e7';
const HARNESS = 'scripts/c3a/phaseC3AHarness.js', RUNTIME = 'scripts/c3a/phaseC3ADriverRuntime.js', ADOPTION = 'scripts/c3a/phaseC3AAdoptionR8.js';
const TESTS = ['__tests__/phaseC3AAdoptionR8.test.ts', '__tests__/phaseC3AHarnessR8.test.ts'];
const R8_FILES = {'phaseC3AHarness.js': HARNESS, 'phaseC3AAdoptionR8.js': ADOPTION};
const R8_TOOL = /^(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r8\.(?:cjs|ps1)|run-c3a-twostage-r8\.ps1|verify-twostage-r8\.cjs)$/;
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const read = (root, name) => fs.readFileSync(path.join(root, name));
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);

// ─── r7, verified ────────────────────────────────────────────────────────────
const r7Attestation = read(R7.workspace, 'source-fingerprints.json');
if (sha(r7Attestation) !== R7.attestationSha256) throw Error('C3A r7 attestation changed');
const apk = read(R7.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (sha(apk) !== R7.apkSha256 || apk.length !== R7.size) throw Error('C3A r7 APK changed');
const identity = JSON.parse(read(tools, 'docs/validacion-resolvedor-c3a-r7/authorization/apk-identity.json'));
if (identity.sha256 !== R7.apkSha256 || identity.attestationSha256 !== R7.attestationSha256) throw Error('C3A r7 identity mismatch');
if (!read(R7.workspace, ASSET).equals(r7Attestation)) throw Error('C3A r7 asset attestation differs');
const r7Record = JSON.parse(r7Attestation);
if (r7Record.phase !== 'C3A r7' || r7Record.packageId !== PACKAGE || r7Record.workspace !== R7.workspace) throw Error('Not the C3A r7 attestation');
const r7Drift = Object.entries(r7Record.hashes).filter(([name, hash]) => sha(read(R7.workspace, name)) !== hash).map(([name]) => name);
if (r7Drift.length) throw Error('C3A r7 workspace changed: ' + r7Drift.join(', '));

// ─── r8 LF source tree: production identical to r7, only the authorized change ─
if (execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim() !== BASE) throw Error('r8 tree is not at fc0c114');
const sourceDrift = Object.entries(r7Record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash).map(([name]) => name);
if (sourceDrift.length) throw Error('r8 tree differs from the r7 attested sources: ' + sourceDrift.join(', '));
const status = root => execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall']).toString().split('\n').filter(Boolean);
const r7Status = new Set(status(R7.checkout));
const statusDelta = status(checkout).filter(line => !r7Status.has(line)).map(line => line.slice(3)).sort();
const allowedDelta = [ADOPTION, ...TESTS, ...fs.readdirSync(path.join(checkout, 'scripts/c3a')).filter(name => R8_TOOL.test(name)).map(name => 'scripts/c3a/' + name)].sort();
if (JSON.stringify(statusDelta) !== JSON.stringify(allowedDelta)) throw Error('r8 tree adds files beyond the authorized set: ' + statusDelta.join(', '));
const r7Tracked = [...r7Status].map(line => line.slice(3));
const modified = r7Tracked.filter(name => fs.existsSync(path.join(R7.checkout, name)) && !read(R7.checkout, name).equals(read(checkout, name)));
if (JSON.stringify(modified) !== JSON.stringify([HARNESS])) throw Error('r8 tree modifies files beyond the harness: ' + modified.join(', '));
for (const name of [HARNESS, RUNTIME, ADOPTION, ...TESTS]) if (!read(checkout, name).equals(read(tools, name))) throw Error('r8 tree differs from the worktree: ' + name);
if (!read(checkout, RUNTIME).equals(read(R7.workspace, 'phaseC3ADriverRuntime.js'))) throw Error('Driver runtime differs from r7');
const harnessJs = read(checkout, HARNESS);
const adoptionJs = read(checkout, ADOPTION);
if (/require\(|^import |fetch\(|NativeModules/m.test(adoptionJs.toString())) throw Error('The adoption rules module must stay pure (no imports, no I/O)');
if (/jest\.|smartfin\.db"\)\.delete/.test(harnessJs.toString())) throw Error('Forbidden probe content');

// ─── Copy r7 (sources only) ──────────────────────────────────────────────────
const attestedAt = fs.statSync(path.join(R7.workspace, 'source-fingerprints.json')).mtimeMs;
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(R7.workspace, file);
  const parts = relative.split(path.sep);
  // The r7 attestation itself is never copied: r8 writes its own (the asset copy is compared, then rewritten).
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
const lateFiles = [];
fs.cpSync(R7.workspace, workspace, {recursive: true, filter(file) {
  if (skip(file)) return false;
  const stat = fs.lstatSync(file);
  if (stat.isFile() && stat.mtimeMs > attestedAt + 1000) lateFiles.push(path.relative(R7.workspace, file).split(path.sep).join('/'));
  return true;
}});
if (lateFiles.length) throw Error('Files written after the r7 attestation were copied; remove ' + workspace + ' and review: ' + lateFiles.join(', '));
fs.symlinkSync(path.join(repository, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, 'phaseC3AHarness.js'), harnessJs);
fs.writeFileSync(path.join(workspace, 'phaseC3AAdoptionR8.js'), adoptionJs, {flag: 'wx'});

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r7Attestation);
record.hashes['phaseC3AHarness.js'] = sha(harnessJs);
record.hashes['phaseC3AAdoptionR8.js'] = sha(adoptionJs);
record.adaptations['phaseC3AHarness.js'] = 'C3A campaigns on the real production resolver and driver (r8: stage B of the two-process adoption accepts the JS adoption or an earlier traced native adoption)';
record.adaptations['phaseC3AAdoptionR8.js'] = 'C3A r8: pure rules of the two-process adoption verdict (same module on the device, on the host verifier and in Jest)';
record.harnessSources[path.join(tools, HARNESS).split(path.sep).join('/')] = sha(harnessJs);
record.harnessSources[path.join(tools, ADOPTION).split(path.sep).join('/')] = sha(adoptionJs);
for (const [file, hash] of Object.entries(record.harnessSources)) if (sha(fs.readFileSync(file)) !== hash) throw Error('Harness source differs: ' + file);
const differences = [...new Set([...Object.keys(r7Record.hashes), ...Object.keys(record.hashes)])]
  .filter(name => r7Record.hashes[name] !== record.hashes[name]).sort();
if (JSON.stringify(differences) !== JSON.stringify(Object.keys(R8_FILES).sort())) throw Error('Attested files differ from C3A r7 beyond the harness and its adoption rules: ' + differences.join(', '));
if (JSON.stringify(record.originalHashes) !== JSON.stringify(r7Record.originalHashes)) throw Error('Checkout sources differ from C3A r7');
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
// Whole-tree proof: every copied file equals r7 except phaseC3AHarness.js (the attestation is written below).
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(root === workspace ? R7.workspace : root, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r7Tree = walk(R7.workspace), r8Tree = walk(workspace);
const treeDifferences = [...new Set([...r7Tree, ...r8Tree])].filter(name =>
  !r7Tree.includes(name) || !r8Tree.includes(name) || !read(R7.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.keys(R8_FILES).sort())) throw Error('Workspace tree differs from r7: ' + treeDifferences.join(', '));
// Driver: vendor JS layer and patched SQLitePlugin.java equal the audited fidelity table (unchanged since r5).
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
for (const file of ['package.json', 'sqlite.js', 'lib/sqlite.core.js'])
  if (sha(read(workspace, 'vendor/sqlite/' + file)) !== fidelity.files[file]) throw Error('Vendor driver differs: ' + file);
if (sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava) throw Error('Patched driver differs');
if (JSON.stringify(record.driverFidelity) !== JSON.stringify(r7Record.driverFidelity)) throw Error('Driver fidelity record changed');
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
for (const text of ["import {classifyAdoption, parseObserveLog, recoveryRuns, verifyAdoption} from './phaseC3AAdoptionR8';",
  "const settled = await settleNativeRecovery(d, proc);", "if (decision.scenario === 'js') {", "adoption = JSON.parse(await c3a.adoptOnly());",
  "verifyAdoption(a, evidence, {fileName: SYNTHETIC, walRows: WAL_PENDING_ROWS});", "const settledAtEnd = await settleNativeRecovery(d, proc);"])
  if (!harnessText.includes(text)) throw Error('r8 harness correction missing: ' + text);
if (harnessText.includes("check(before.metadata === null, 'Resolver metadata appeared before adoption');")) throw Error('The r7 stage B assertion is still in the harness');
if (harnessText.split('c3a.adoptOnly()').length - 1 !== 2) throw Error('Unexpected number of adoptOnly calls (adopt-verify scenario js and same-process only)');
const existing = harnessText.slice(harnessText.indexOf('async function runDriverOpenExisting(d) {'), harnessText.indexOf('async function runDriverOpenCorrupt(d) {'));
if (existing.includes("armRace('race-corrupt')")) throw Error('The corrupted-file case is still in phasec3a-driver-open-existing');

record.workspace = workspace;
record.phase = 'C3A r8';
record.sourceBase = {commit: BASE, checkout, note: 'C3A r7 LF tree + the r8 harness change (phaseC3AHarness.js and the new phaseC3AAdoptionR8.js), its tests and the r8 tools; production identical to r7'};
record.c3aR7Superseded = {attestationSha256: R7.attestationSha256, apkSha256: R7.apkSha256, workspace: R7.workspace,
  result: 'API 24 attempt 2: 61/61 (29 C3A, 32 regressions, 568 cases, 356 failure points, 0 differences)',
  stop: 'API 35, phasec3a-js-adopt-verify (campaign 4/29): Resolver metadata appeared before adoption; a production native opener (financial-deletion recovery) adopted the legacy installation before the stage B JS check'};
record.r8DifferencesFromR7 = differences;
record.r8TreeDifferencesFromR7 = treeDifferences;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, packageId: record.packageId, phase: record.phase, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, r8DifferencesFromR7: differences, treeDifferences,
  productionTreeSha256: record.productionTreeSha256, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
