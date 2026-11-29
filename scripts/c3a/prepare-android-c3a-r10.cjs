'use strict';
// C3A r10: fixture-only correction (derived from prepare-android-c3a-r8.cjs). r9 (diagnosis, API 35) located the physical
// change that stopped r8 on API 35: the read-write open of the early native adoption re-inserted the locale row of
// android_metadata (16 bytes, pages 1 and 3), because the synthetic legacy builder had emptied that table through the 1a.4B
// seed (resetSyntheticData). r10 corrects only the builder (scripts/c3a/phaseC3ALegacyR4.ts keeps android_metadata during
// the synthetic cleanup); production, driver, Kotlin, harness and every r8 assertion stay identical to r8, and the r9
// instrumentation is not included.
// Prepares a NEW isolated synthetic workspace FROM THE AUDITED C3A r8 WORKSPACE:
// - verifies the r8 attestation, APK (hash, size, embedded attestation) and every r8 attested workspace file;
// - verifies that the LF source tree C:/sf-c3a-r10-src (a copy of C:/sf-c3a-r8-src) keeps every r8 attested checkout source
//   byte for byte and differs from the r8 LF tree only in phaseC3ALegacyR4.ts, the r10 test and the r10 tools;
// - proves the workspace adaptation of the builder is the r8 one (imports relocated only) by applying it to the r8 source;
// - copies the r8 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores; refuses files
//   written after the r8 attestation) and replaces phaseC3ALegacyR4.ts; nothing else;
// - proves that the whole r10 workspace tree equals the r8 tree except that file;
// - writes the new attestation (and its APK asset copy) without overwriting anything. No Gradle, adb or install.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {Buffer} = require('node:buffer');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const tools = path.resolve(__dirname, '../..');
const repository = 'C:/Users/nesto/Proyectos/SmartFin';
const R8 = {workspace: 'C:/sf-c3a-r8-20261110', checkout: 'C:/sf-c3a-r8-src', size: 33952868,
  attestationSha256: '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d',
  apkSha256: '7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8'};
const R9 = {workspace: 'C:/sf-c3a-r9-20261115', attestationSha256: 'fc4c04424058f1548b0bffbad7b9b471a86b0b82fdb0fb71b7414d462aae364a',
  apkSha256: '5fc41fd2ab16d4a15813a2728f999a75646c8bc7df8716e5459a5e7afbe49054'};
const checkout = 'C:/sf-c3a-r10-src';
const workspace = 'C:/sf-c3a-r10-20261115';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const BASE = 'fc0c11462eeeea7f4825034e6c98263785f029e7';
const LEGACY = 'scripts/c3a/phaseC3ALegacyR4.ts', LEGACY_WS = 'phaseC3ALegacyR4.ts';
const HARNESS = 'scripts/c3a/phaseC3AHarness.js', PROBE = 'scripts/c3a/PhaseC3AProbe.kt', RUNTIME = 'scripts/c3a/phaseC3ADriverRuntime.js',
  ADOPTION = 'scripts/c3a/phaseC3AAdoptionR8.js';
const PINNED_R8 = {[HARNESS]: '43adb260dad17728b8e2aaa6e4acbff97a5cde0faf9b8e480f487610d54378d7',
  [PROBE]: '550b86987fdab6239c3430c3a7a36709e17d462383817d3801ed547228e91896'};
const TESTS = ['__tests__/phaseC3AFixtureR10.test.ts'];
const R10_TOOL = /^(?:(?:apk-identity|inventory|prepare-android|run-android|run-all|check-coverage)-c3a-r10\.(?:cjs|ps1)|run-c3a-twostage-r10\.ps1|verify-twostage-r10\.cjs)$/;
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const read = (root, name) => fs.readFileSync(path.join(root, name));
/** The r4/r8 workspace adaptation of the builder: relative imports relocated to the workspace root, nothing else. */
const relocate = text => text.split("from '../../src/").join("from './src/").split("from '../phase1a4b/probes';").join("from './phase1a4bProbes';");
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);

// ─── r8, verified ────────────────────────────────────────────────────────────
const r8Attestation = read(R8.workspace, 'source-fingerprints.json');
if (sha(r8Attestation) !== R8.attestationSha256) throw Error('C3A r8 attestation changed');
const apk = read(R8.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (sha(apk) !== R8.apkSha256 || apk.length !== R8.size) throw Error('C3A r8 APK changed');
const identity = JSON.parse(read(tools, 'docs/validacion-resolvedor-c3a-r8/authorization/apk-identity.json'));
if (identity.sha256 !== R8.apkSha256 || identity.attestationSha256 !== R8.attestationSha256) throw Error('C3A r8 identity mismatch');
if (!read(R8.workspace, ASSET).equals(r8Attestation)) throw Error('C3A r8 asset attestation differs');
const r8Record = JSON.parse(r8Attestation);
if (r8Record.phase !== 'C3A r8' || r8Record.packageId !== PACKAGE || r8Record.workspace !== R8.workspace) throw Error('Not the C3A r8 attestation');
const r8Drift = Object.entries(r8Record.hashes).filter(([name, hash]) => sha(read(R8.workspace, name)) !== hash).map(([name]) => name);
if (r8Drift.length) throw Error('C3A r8 workspace changed: ' + r8Drift.join(', '));
// r9 is only recorded as superseded: its attestation must still be the audited one.
if (sha(read(R9.workspace, 'source-fingerprints.json')) !== R9.attestationSha256) throw Error('C3A r9 attestation changed');

// ─── r10 LF source tree: production identical to r8, only the authorized change ─
for (const root of [checkout, R8.checkout])
  if (execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString().trim() !== BASE) throw Error(root + ' is not at fc0c114');
const sourceDrift = Object.entries(r8Record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash).map(([name]) => name);
if (sourceDrift.length) throw Error('r10 tree differs from the r8 attested sources: ' + sourceDrift.join(', '));
const status = root => execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall']).toString().split('\n').filter(Boolean);
const r8Status = new Set(status(R8.checkout));
const statusDelta = status(checkout).filter(line => !r8Status.has(line)).map(line => line.slice(3)).sort();
const allowedDelta = [...TESTS, ...fs.readdirSync(path.join(checkout, 'scripts/c3a')).filter(name => R10_TOOL.test(name)).map(name => 'scripts/c3a/' + name)].sort();
if (JSON.stringify(statusDelta) !== JSON.stringify(allowedDelta)) throw Error('r10 tree adds files beyond the authorized set: ' + statusDelta.join(', '));
const r8Tracked = [...r8Status].map(line => line.slice(3));
const modified = r8Tracked.filter(name => fs.existsSync(path.join(R8.checkout, name)) && !read(R8.checkout, name).equals(read(checkout, name)));
if (JSON.stringify(modified) !== JSON.stringify([LEGACY])) throw Error('r10 tree modifies files beyond the legacy builder: ' + modified.join(', '));
for (const name of [LEGACY, ...TESTS, ...allowedDelta]) if (!read(checkout, name).equals(read(tools, name))) throw Error('r10 tree differs from the worktree: ' + name);
for (const [name, hash] of Object.entries(PINNED_R8)) if (sha(read(checkout, name)) !== hash) throw Error('Not the r8 file: ' + name);
for (const name of [RUNTIME, ADOPTION]) if (!read(checkout, name).equals(read(R8.checkout, name))) throw Error('Differs from r8: ' + name);
const legacyR8 = read(R8.checkout, LEGACY).toString();
if (relocate(legacyR8) !== read(R8.workspace, LEGACY_WS).toString()) throw Error('The r8 builder adaptation is not the import relocation');
const legacyText = read(checkout, LEGACY).toString();
const legacyWs = Buffer.from(relocate(legacyText));
const code = legacyText.replace(/^\s*\/\/.*$/gm, '');
for (const text of ['CREATE TEMP TRIGGER ${PRESERVE_TRIGGER} BEFORE DELETE ON android_metadata BEGIN SELECT RAISE(IGNORE); END',
  'DROP TRIGGER temp.${PRESERVE_TRIGGER}', 'assertAndroidMetadataPreserved(metadataBefore, metadataAfter);',
  "openConfirmedSQLiteConnection({ name: options.name, location: 'default' })", 'await runPhase1A4BIdempotency(database,'])
  if (!code.includes(text)) throw Error('r10 builder correction missing: ' + text);
if (/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+"?android_metadata|UPDATE\s+"?android_metadata|CREATE TABLE[^`'"]*android_metadata|es_CO|resolveSmartFinDatabase|openSmartFinDatabase|SmartFinDatabaseLocation/i.test(code))
  throw Error('Forbidden builder content (insert/update/create of android_metadata, fixed locale or resolver)');
if (/jest\./.test(code)) throw Error('Forbidden probe content');

// ─── Copy r8 (sources only) ──────────────────────────────────────────────────
const attestedAt = fs.statSync(path.join(R8.workspace, 'source-fingerprints.json')).mtimeMs;
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(R8.workspace, file);
  const parts = relative.split(path.sep);
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
const lateFiles = [];
fs.cpSync(R8.workspace, workspace, {recursive: true, filter(file) {
  if (skip(file)) return false;
  const stat = fs.lstatSync(file);
  if (stat.isFile() && stat.mtimeMs > attestedAt + 1000) lateFiles.push(path.relative(R8.workspace, file).split(path.sep).join('/'));
  return true;
}});
if (lateFiles.length) throw Error('Files written after the r8 attestation were copied; remove ' + workspace + ' and review: ' + lateFiles.join(', '));
fs.symlinkSync(path.join(repository, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, LEGACY_WS), legacyWs);

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r8Attestation);
record.hashes[LEGACY_WS] = sha(legacyWs);
record.adaptations[LEGACY_WS] = 'C3A r4 harness: pre-C3A installation built through the driver without the resolver (imports relocated only); r10: android_metadata kept during the synthetic cleanup (connection-local TEMP trigger), recorded and asserted in stage A';
// Harness sources are pinned in the r10 LF tree (the run directory); the worktree keeps the r9 probe as r9 evidence.
record.harnessSources = Object.fromEntries([PROBE, HARNESS, LEGACY, RUNTIME, ADOPTION].map(name => [checkout + '/' + name, sha(read(checkout, name))]));
const r8HarnessByName = Object.fromEntries(Object.entries(r8Record.harnessSources).map(([file, hash]) => [file.slice(file.indexOf('scripts/c3a/')), hash]));
const harnessDifferences = Object.entries(record.harnessSources).filter(([file, hash]) => r8HarnessByName[file.slice(file.indexOf('scripts/c3a/'))] !== hash).map(([file]) => file.slice(file.indexOf('scripts/c3a/')));
if (JSON.stringify(harnessDifferences) !== JSON.stringify([LEGACY]) || Object.keys(r8HarnessByName).length !== 5) throw Error('Harness sources differ from r8 beyond the builder: ' + harnessDifferences.join(', '));
const differences = [...new Set([...Object.keys(r8Record.hashes), ...Object.keys(record.hashes)])]
  .filter(name => r8Record.hashes[name] !== record.hashes[name]).sort();
if (JSON.stringify(differences) !== JSON.stringify([LEGACY_WS])) throw Error('Attested files differ from C3A r8 beyond the legacy builder: ' + differences.join(', '));
if (JSON.stringify(record.originalHashes) !== JSON.stringify(r8Record.originalHashes)) throw Error('Checkout sources differ from C3A r8');
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(root === workspace ? R8.workspace : root, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r8Tree = walk(R8.workspace), r10Tree = walk(workspace);
const treeDifferences = [...new Set([...r8Tree, ...r10Tree])].filter(name =>
  !r8Tree.includes(name) || !r10Tree.includes(name) || !read(R8.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify([LEGACY_WS])) throw Error('Workspace tree differs from r8: ' + treeDifferences.join(', '));
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
for (const file of ['package.json', 'sqlite.js', 'lib/sqlite.core.js'])
  if (sha(read(workspace, 'vendor/sqlite/' + file)) !== fidelity.files[file]) throw Error('Vendor driver differs: ' + file);
if (sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava) throw Error('Patched driver differs');
if (JSON.stringify(record.driverFidelity) !== JSON.stringify(r8Record.driverFidelity)) throw Error('Driver fidelity record changed');
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
const gradle = read(workspace, 'android/app/build.gradle').toString();
if (!gradle.includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
if (!gradle.includes('def enableProguardInReleaseBuilds = false')) throw Error('Minification enabled');
if (!read(workspace, 'metro.config.js').toString().includes("if(name==='react-native-sqlite-storage')return {type:'sourceFile',filePath:path.join(__dirname,'vendor/sqlite/sqlite.js')}"))
  throw Error('Workspace driver mapping changed');
if (sha(read(workspace, 'phaseC3AHarness.js')) !== r8Record.hashes['phaseC3AHarness.js']) throw Error('Workspace harness differs from r8');
if (read(workspace, 'android/app/src/main/java/com/smartfin/PhaseC3AProbe.kt').toString().includes('PhaseC3APhysical')) throw Error('r9 instrumentation in the r10 workspace');

record.workspace = workspace;
record.phase = 'C3A r10';
record.sourceBase = {commit: BASE, checkout, note: 'C3A r8 LF tree + the r10 fixture correction (scripts/c3a/phaseC3ALegacyR4.ts), its test and the r10 tools; production identical to r8'};
record.c3aR8Superseded = {attestationSha256: R8.attestationSha256, apkSha256: R8.apkSha256, workspace: R8.workspace,
  result: 'API 24: 61/61 (29 C3A, 32 regressions, 568 cases, 356 failure points, 0 differences)',
  stop: 'API 35, phasec3a-js-adopt-verify (campaign 4/29): The early native opener changed the database bytes (logical content of the 43 tables identical)'};
record.c3aR9Superseded = {attestationSha256: R9.attestationSha256, apkSha256: R9.apkSha256, workspace: R9.workspace,
  purpose: 'diagnosis only (not a validation)',
  result: 'API 35: first physical change inside SQLiteDatabase.openDatabase of the receiver adoption: android_metadata 0 rows -> process locale (pages 1 and 3, 16 bytes); 43 tables and financial fingerprint identical; OPEN_READONLY and NO_LOCALIZED_COLLATORS copies unchanged',
  cause: 'synthetic fixture: resetSyntheticData (scripts/phase6b/probes.ts), called by the 1a.4B seed of buildLegacyInstallation, emptied android_metadata'};
record.r10DifferencesFromR8 = differences;
record.r10TreeDifferencesFromR8 = treeDifferences;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, packageId: record.packageId, phase: record.phase, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, r10DifferencesFromR8: differences, treeDifferences, harnessSources: record.harnessSources,
  productionTreeSha256: record.productionTreeSha256, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
