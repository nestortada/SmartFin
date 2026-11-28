'use strict';
// Attempt 7 (owner authorization of 2026-11-28, "Intento 7: compatibilidad del oráculo SQLite con Android AOSP API 35").
// Prepares a NEW synthetic workspace C:/sf-integrity-r1h-20261128 FROM THE FROZEN ATTEMPT 6 WORKSPACE (C:/sf-integrity-r1g-20261122),
// which is only read:
// - refuses to run unless the attempt 7 static gate (static-gate-attempt7.cjs) recorded a pass and NO gated file changed since;
// - verifies the attempt 6 APK and attestation are the recorded ones and that r1g still matches its attestation;
// - verifies the LF checkout is the base commit plus only the authorized files, that its production diff is still only
//   src/database/sqliteDatabase.ts with SHA-256 312d60a4…, and that its sources differ from the attempt 6 attestation ONLY in
//   scripts/phase1a4b/phase1a3bProbes.ts (the 1a.4B classifier, third Android spelling);
// - copies r1g (sources only; never build/, .gradle/, .cxx/, node_modules, databases, keystores other than the synthetic one) and
//   replaces exactly one file: phase1a3bProbes.ts (the workspace copy of the checkout file, with its imports re-rooted exactly as
//   in the attempt 6 workspace);
// - proves the new tree equals r1g except that file, writes a NEW attestation (phase "Integrity before migrations r1 attempt 7")
//   and a source manifest of the whole workspace with its differences from r1g.
// No Gradle, adb or install. --gate-check-only [record] only runs the gate check (a record other than the real one must be under
// the OS temporary directory: used by the negative self-test) and exits without creating anything.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const checkout = path.resolve(__dirname, '../../../..').split(path.sep).join('/');
const A6 = {workspace: 'C:/sf-integrity-r1g-20261122', attestationSha256: '7409e3548660f0c6e843c2eec6323606c07d975ebabf31b031927a0c2778c87f',
  apkSha256: '6fe5f9045cbdb2b1e560cf132d9beb5b90893416fa752148b7708758b8d9557f', apkSize: 34110172};
const workspace = 'C:/sf-integrity-r1h-20261128';
const BASE = '86120d31fc4e43038fdaa60cbc723eda46d69988';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const PRODUCTION = 'src/database/sqliteDatabase.ts';
const PRODUCTION_SHA256 = '312d60a4b0e4edaf5e931a61d9592f457765d91fffa75830e6a294a4e28b0411';
const PROBES = 'scripts/phase1a4b/phase1a3bProbes.ts', PROBES_WS = 'phase1a3bProbes.ts';
const ATTEMPT6_PROBES_SHA256 = '508a88e5dc97265eec2b488d9e47dcf5c7852736dc742ad2d18f395fafb53b26';
// The reviewed classifier (test-reviewer, 2026-11-28): the APK compiles exactly this checkout file.
const ATTEMPT7_PROBES_SHA256 = '6d2fb7ed87317e7653f697a19a5e89e51065e99b4824dcaf6f83b5044bda3495';
const GATE = path.join(checkout, 'docs/validacion-integridad-migraciones/android/attempt7/authorization/static-gate.json');
const AUTH_DIR = path.join(checkout, 'docs/validacion-integridad-migraciones/android/attempt7/authorization');
const ATTEMPT7 = ['prepare-android-integrity-r1-attempt7.cjs', 'static-gate-attempt7.cjs', 'apk-identity-integrity-r1-attempt7.cjs',
  'run-android-integrity-r1-attempt7.ps1', 'run-api35-attempt7.ps1', 'verify-flows-attempt7.cjs', 'consolidate-attempt7.cjs', 'gate-selftest-attempt7.cjs']
  .map(name => 'scripts/integrity/r1/attempt7/' + name);
const read = (root, name) => fs.readFileSync(path.join(root, name));

// ─── Gate (compilation is gated) ─────────────────────────────────────────────
function checkGate(file) {
  if (!fs.existsSync(file)) throw Error('Static gate not passed: ' + file);
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (record.passed !== true || record.attempt !== 7) throw Error('Static gate record is not an attempt 7 pass');
  const required = [PROBES, '__tests__/phase1a4bSqliteErrorClassificationR5.test.ts', '__tests__/phase1a4bSqliteErrorClassification.test.ts',
    'docs/validacion-integridad-migraciones/android/attempt7/baseline/phase1a3bProbes.attempt6.ts.txt',
    'scripts/integrity/r1/attempt6/phaseIntegrityHarness.js', PRODUCTION, ...ATTEMPT7];
  const files = record.gatedFiles || {};
  const missing = required.filter(name => !(name in files));
  if (missing.length) throw Error('Static gate record lacks gated files: ' + missing.join(', '));
  const drift = Object.entries(files).filter(([name, hash]) => !fs.existsSync(path.join(checkout, name)) || sha(read(checkout, name)) !== hash).map(([name]) => name);
  if (drift.length) throw Error('Gated files changed after the static gate: ' + drift.join(', '));
  return record;
}
const args = process.argv.slice(2);
if (args[0] === '--gate-check-only') {
  if (args.length > 2) throw Error('Usage: --gate-check-only [record under the OS temporary directory]');
  const file = args[1] ? path.resolve(args[1]) : GATE;
  if (args[1] && !file.toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase() + path.sep)) throw Error('A substitute gate record must be under the OS temporary directory');
  const record = checkGate(file);
  console.log('GATE CHECK PASSED: ' + Object.keys(record.gatedFiles).length + ' gated files unchanged');
  process.exit(0);
}
if (args.length) throw Error('No arguments (or --gate-check-only)');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);
const gate = checkGate(GATE);

// ─── Attempt 6, verified (read only) ─────────────────────────────────────────
const a6Attestation = read(A6.workspace, 'source-fingerprints.json');
if (sha(a6Attestation) !== A6.attestationSha256) throw Error('Attempt 6 attestation changed');
const a6Apk = read(A6.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (sha(a6Apk) !== A6.apkSha256 || a6Apk.length !== A6.apkSize) throw Error('Attempt 6 APK changed');
const a6Record = JSON.parse(a6Attestation);
if (a6Record.phase !== 'Integrity before migrations r1 attempt 6' || a6Record.packageId !== PACKAGE) throw Error('Not the attempt 6 attestation');
const a6Drift = Object.entries(a6Record.hashes).filter(([name, hash]) => sha(read(A6.workspace, name)) !== hash).map(([name]) => name);
if (a6Drift.length) throw Error('Attempt 6 workspace changed: ' + a6Drift.join(', '));
if (a6Record.originalHashes[PROBES] !== ATTEMPT6_PROBES_SHA256) throw Error('Attempt 6 attestation does not record the expected probes');

// ─── Checkout: base commit + authorized files only; production unchanged ─────
const git = (...argv) => execFileSync('git', ['-C', checkout, ...argv]).toString();
if (git('rev-parse', 'HEAD').trim() !== BASE) throw Error('Checkout HEAD is not ' + BASE);
const AUTHORIZED_PREFIXES = ['scripts/integrity/r1/', 'docs/validacion-integridad-migraciones/', '__tests__/helpers/integrity/'];
const AUTHORIZED = [PRODUCTION, 'docs/BASE_DE_DATOS.md', '__tests__/integrityBeforeMigrations.test.ts', PROBES, '__tests__/phase1a4bSqliteErrorClassificationR5.test.ts'];
const changed = git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map(line => line.slice(3)).sort();
const extra = changed.filter(name => !AUTHORIZED.includes(name) && !AUTHORIZED_PREFIXES.some(prefix => name.startsWith(prefix)));
if (extra.length) throw Error('Checkout changes beyond the authorized files: ' + extra.join(', '));
const productionDiff = git('diff', '--name-only', BASE, '--', 'src', 'android', 'scripts/patchReactNativeSqliteStorage.js', 'scripts/sqliteAndroidOpenExistingPatch.js')
  .split('\n').filter(Boolean);
if (JSON.stringify(productionDiff) !== JSON.stringify([PRODUCTION])) throw Error('Production diff is not only ' + PRODUCTION + ': ' + productionDiff);
const untrackedProduction = changed.filter(name => /^(src|android)\//.test(name) && name !== PRODUCTION);
if (untrackedProduction.length) throw Error('Untracked production files: ' + untrackedProduction.join(', '));
if (sha(read(checkout, PRODUCTION)) !== PRODUCTION_SHA256) throw Error('sqliteDatabase.ts is not the attempt 1-6 version');
// Checkout sources (as attested by attempt 6) differ ONLY in the classifier.
const originalHashes = Object.fromEntries(Object.keys(a6Record.originalHashes).map(name => [name, sha(read(checkout, name))]));
const sourceChanges = Object.keys(originalHashes).filter(name => originalHashes[name] !== a6Record.originalHashes[name]).sort();
if (originalHashes[PROBES] !== ATTEMPT7_PROBES_SHA256) throw Error('The checkout classifier is not the reviewed one: ' + originalHashes[PROBES]);
if (JSON.stringify(sourceChanges) !== JSON.stringify([PROBES])) throw Error('Checkout sources differ from attempt 6 beyond the classifier: ' + sourceChanges.join(', '));
for (const name of Object.keys(originalHashes).filter(name => /^(src|android)\//.test(name) || /Patch\.js$/.test(name)))
  if (originalHashes[name] !== a6Record.originalHashes[name]) throw Error('Production source differs from attempt 6: ' + name);

// ─── Workspace classifier: the checkout file with the attempt 6 import re-rooting ─
const reroot = text => text.split("from '../../src/").join("from './src/").split("from '../phase6b/probes'").join("from './phase6bProbes'")
  .split("from '../phase1a2/probes'").join("from './phase1a2Probes'");
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
const baseline = read(checkout, 'docs/validacion-integridad-migraciones/android/attempt7/baseline/phase1a3bProbes.attempt6.ts.txt');
if (sha(baseline) !== ATTEMPT6_PROBES_SHA256) throw Error('Attempt 6 probes baseline changed');
if (reroot(baseline.toString('utf8')) !== read(A6.workspace, PROBES_WS).toString('utf8')) throw Error('The re-rooting does not reproduce the attempt 6 workspace copy');
const probesWs = Buffer.from(reroot(lf(read(checkout, PROBES))));
const oldLines = read(A6.workspace, PROBES_WS).toString('utf8').split('\n'), newLines = probesWs.toString('utf8').split('\n');
const removed = oldLines.filter(line => !newLines.includes(line)), added = newLines.filter(line => !oldLines.includes(line));
if (removed.length !== 2 || added.length !== 3 || !added.includes("  { code: ' (code 1 SQLITE_ERROR): , while compiling: ', suffix: '' }, // API 35 (AOSP emulator, integrity attempt 6)"))
  throw Error('Classifier change is not the authorized one: ' + JSON.stringify({removed, added}));

// ─── Copy r1g (sources only), replace the classifier ─────────────────────────
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(A6.workspace, file);
  const parts = relative.split(path.sep);
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
fs.cpSync(A6.workspace, workspace, {recursive: true, filter: file => !skip(file)});
fs.symlinkSync(path.join(checkout, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, PROBES_WS), probesWs);

// ─── Attestation and source manifest ─────────────────────────────────────────
const record = JSON.parse(a6Attestation);
record.hashes[PROBES_WS] = sha(probesWs);
record.originalHashes = originalHashes;
for (const [file, hash] of Object.entries(record.harnessSources)) if (sha(fs.readFileSync(file)) !== hash) throw Error('Harness source changed: ' + file);
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(A6.workspace, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const a6Tree = walk(A6.workspace), newTree = walk(workspace);
const treeDifferences = [...new Set([...a6Tree, ...newTree])].filter(name =>
  !a6Tree.includes(name) || !newTree.includes(name) || !read(A6.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify([PROBES_WS])) throw Error('Workspace tree differs from attempt 6: ' + treeDifferences.join(', '));
if (sha(read(workspace, PRODUCTION)) !== PRODUCTION_SHA256) throw Error('Workspace sqliteDatabase.ts is not the attempt 1-6 version');
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
if (!read(workspace, 'metro.config.js').toString().includes('watchFolders:["C:\\\\sf-integrity-20261122"]')) throw Error('Metro does not watch the integrity checkout');
record.workspace = workspace;
record.phase = 'Integrity before migrations r1 attempt 7';
record.integrityAttempt6Superseded = {workspace: A6.workspace, attestationSha256: A6.attestationSha256, apkSha256: A6.apkSha256,
  note: 'frozen; only read. Attempt 7 = attempt 6 + the 1a.4B classifier third Android spelling (API 35 AOSP). New APK identity'};
record.attempt7DifferencesFromAttempt6 = treeDifferences;
record.attempt7SourceDifferencesFromAttempt6 = sourceChanges;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
// The asset is the attestation itself; the manifest lists every workspace file (after the asset write) and its attempt 6 hash.
const manifestTree = walk(workspace).sort();
const manifest = {phase: record.phase, workspace, base: A6.workspace, attestationSha256: sha(encoded), gateRecordSha256: sha(fs.readFileSync(GATE)),
  files: Object.fromEntries(manifestTree.map(name => [name, sha(read(workspace, name))])),
  differencesFromAttempt6: Object.fromEntries([...new Set([...a6Tree, ...manifestTree])].filter(name =>
    !a6Tree.includes(name) || !manifestTree.includes(name) || !read(A6.workspace, name).equals(read(workspace, name))).sort()
    .map(name => [name, {attempt6: a6Tree.includes(name) ? sha(read(A6.workspace, name)) : null, attempt7: manifestTree.includes(name) ? sha(read(workspace, name)) : null}]))};
const expectedDifferences = [ASSET, PROBES_WS].sort();
if (JSON.stringify(Object.keys(manifest.differencesFromAttempt6)) !== JSON.stringify(expectedDifferences))
  throw Error('Unexpected manifest differences: ' + Object.keys(manifest.differencesFromAttempt6).join(', '));
fs.mkdirSync(AUTH_DIR, {recursive: true});
fs.writeFileSync(path.join(AUTH_DIR, 'source-manifest.json'), JSON.stringify(manifest, null, 1) + '\n', {flag: 'wx'});
console.log(JSON.stringify({workspace, phase: record.phase, attestedFiles: Object.keys(record.hashes).length, manifestFiles: manifestTree.length,
  treeDifferences, sourceChanges, manifestDifferences: Object.keys(manifest.differencesFromAttempt6), attestationSha256: sha(encoded),
  gate: {at: gate.at, gatedFiles: Object.keys(gate.gatedFiles).length}, apkBuilt: false}, null, 1));
