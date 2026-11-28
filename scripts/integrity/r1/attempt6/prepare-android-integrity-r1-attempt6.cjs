'use strict';
// Attempt 6 (from ../attempt5/prepare-android-integrity-r1-attempt5.cjs): new workspace r1g; harness from attempt6/ (scope fix and
// stage A manifest validation), probe attempt6/PhaseC3AProbe.kt (byte-identical to attempts 3-5: no Kotlin change). Refuses to
// run unless the static gate (static-gate-attempt6.cjs) recorded a pass for exactly these harness bytes.
// Attempt 5 (from ../attempt4/prepare-android-integrity-r1-attempt4.cjs): new workspace (r1f: C:/sf-integrity-r1e-20261122 is the
// partial copy of a first prepare that stopped because the checkout's node_modules had been emptied; kept, never reused); harness from attempt5/ (phaseint-lock
// oracle and the quarantine recovery pair), probe attempt5/PhaseC3AProbe.kt (byte-identical to attempts 3 and 4: no Kotlin change).
// Attempt 4 (from ../attempt3/prepare-android-integrity-r1-attempt3.cjs): new workspace; harness from attempt4/ (phaseint-lock
// diagnosis events), probe attempt4/PhaseC3AProbe.kt (byte-identical to attempt 3: no Kotlin change).
// Attempt 3 (from ../attempt2/prepare-android-integrity-r1-attempt2.cjs): new workspace; probe and harness from attempt3/
// (journal observation of the WAL campaign; see docs/validacion-integridad-migraciones/intento2-diagnostico.md).
// Attempt 2 (from ../prepare-android-integrity-r1.cjs): new workspace, harness source attempt2/phaseIntegrityHarness.js
// (attempt 1 stopped on a harness defect: see docs/validacion-integridad-migraciones/intento1-diagnostico.md).
// Integrity before migrations r1 (derived from scripts/c3a/prepare-android-c3a-r11-attempt2.cjs). Prepares a NEW isolated
// synthetic workspace FROM THE FROZEN C3A r11 attempt 2 WORKSPACE (C:/sf-c3a-r11b-20261121), which is only read:
// - verifies the r11 attestation and APK are the frozen ones and that the r11 workspace still matches its attestation;
// - verifies that this LF checkout (C:/sf-integrity-20261122, branch claude/integrity-before-migrations-20261122) is the
//   base commit plus only the authorized files, and that its production sources equal r11's except sqliteDatabase.ts;
// - copies the r11 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases, keystores other than the
//   synthetic debug.keystore) and replaces exactly four files and adds one; nothing else;
// - proves the new tree equals the r11 tree except those files and writes a NEW attestation (phase "Integrity r1").
// No Gradle, adb or install. The APK built from this workspace has a NEW identity: it is neither the r10 nor the r11 APK.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const checkout = path.resolve(__dirname, '../../../..').split(path.sep).join('/');
const R11 = {workspace: 'C:/sf-c3a-r11b-20261121', attestationSha256: 'd90237a276af0a4e', apkSha256: '01bccf91a38dd22a', apkSize: 33966504};
const R10 = {workspace: 'C:/sf-c3a-r10-20261115', attestationSha256: '1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe',
  apkSha256: '0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a'};
const workspace = 'C:/sf-integrity-r1g-20261122';
const BASE = '86120d31fc4e43038fdaa60cbc723eda46d69988';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const PRODUCTION = 'src/database/sqliteDatabase.ts';
const PROBE_WS = 'android/app/src/main/java/com/smartfin/PhaseC3AProbe.kt';
const PROBE = 'scripts/integrity/r1/attempt6/PhaseC3AProbe.kt', HARNESS = 'scripts/integrity/r1/attempt6/phaseIntegrityHarness.js';
const PROBE_R11 = 'scripts/c3a/r11/PhaseC3AProbe.kt';
const CAMPAIGN_FILES = [PROBE, HARNESS, 'scripts/integrity/r1/prepare-android-integrity-r1.cjs', 'scripts/integrity/r1/run-android-integrity-r1.ps1',
  'scripts/integrity/r1/run-all-integrity-r1.ps1', 'scripts/integrity/r1/run-twostage-integrity-r1.ps1', 'scripts/integrity/r1/apk-identity-integrity-r1.cjs',
  'scripts/integrity/r1/check-coverage-integrity-r1.cjs', 'scripts/integrity/r1/phaseIntegrityHarness.js',
  ...['phaseIntegrityHarness.js', 'prepare-android-integrity-r1-attempt2.cjs', 'run-android-integrity-r1-attempt2.ps1', 'run-all-integrity-r1-attempt2.ps1',
    'run-twostage-integrity-r1-attempt2.ps1', 'apk-identity-integrity-r1-attempt2.cjs'].map(name => 'scripts/integrity/r1/attempt2/' + name),
  'scripts/integrity/r1/PhaseC3AProbe.kt',
  ...['PhaseC3AProbe.kt', 'phaseIntegrityHarness.js', 'prepare-android-integrity-r1-attempt3.cjs', 'run-android-integrity-r1-attempt3.ps1', 'run-all-integrity-r1-attempt3.ps1',
    'run-twostage-integrity-r1-attempt3.ps1', 'apk-identity-integrity-r1-attempt3.cjs'].map(name => 'scripts/integrity/r1/attempt3/' + name),
  ...['PhaseC3AProbe.kt', 'phaseIntegrityHarness.js', 'prepare-android-integrity-r1-attempt4.cjs', 'run-android-integrity-r1-attempt4.ps1',
    'apk-identity-integrity-r1-attempt4.cjs'].map(name => 'scripts/integrity/r1/attempt4/' + name),
  ...['PhaseC3AProbe.kt', 'phaseIntegrityHarness.js', 'prepare-android-integrity-r1-attempt5.cjs', 'run-android-integrity-r1-attempt5.ps1', 'run-twostage-integrity-r1-attempt5.ps1', 'run-all-integrity-r1-attempt5.ps1', 'apk-identity-integrity-r1-attempt5.cjs', 'verify-lock-attempt5.cjs'].map(name => 'scripts/integrity/r1/attempt5/' + name),
  ...['PhaseC3AProbe.kt', 'phaseIntegrityHarness.js', 'prepare-android-integrity-r1-attempt6.cjs', 'run-android-integrity-r1-attempt6.ps1', 'run-twostage-integrity-r1-attempt6.ps1', 'run-all-integrity-r1-attempt6.ps1', 'apk-identity-integrity-r1-attempt6.cjs', 'verify-lock-attempt6.cjs', 'static-gate-attempt6.cjs', 'gate/jest.gate.config.js', 'gate/fakeNative.js', 'gate/fakeSqliteDatabase.js', 'gate/fakeModules.js', 'gate/stageManifest.gate.test.js'].map(name => 'scripts/integrity/r1/attempt6/' + name)];
const AUTHORIZED = [PRODUCTION, 'docs/BASE_DE_DATOS.md', '__tests__/integrityBeforeMigrations.test.ts', '__tests__/helpers/integrity/killedWriterChild.cjs', ...CAMPAIGN_FILES, 'scripts/integrity/r1/prepare-android-integrity-r1.cjs'];
const read = (root, name) => fs.readFileSync(path.join(root, name));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
const substitute = (text, [from, to]) => { if (text.split(from).length !== 2) throw Error('Anchor not unique: ' + from); return text.replace(from, () => to); };
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);
// Attempt 6: compilation is gated. The static gate must have passed for these exact harness and verifier bytes.
{
  const gate = path.join(checkout, 'docs/validacion-integridad-migraciones/android/attempt6/authorization/static-gate.json');
  if (!fs.existsSync(gate)) throw Error('Static gate not passed: ' + gate);
  const record = JSON.parse(fs.readFileSync(gate, 'utf8'));
  const current = Object.fromEntries(['phaseIntegrityHarness.js', 'verify-lock-attempt6.cjs'].map(name => [name, sha(fs.readFileSync(path.join(checkout, 'scripts/integrity/r1/attempt6', name)))]));
  if (record.passed !== true || JSON.stringify(record.sha256) !== JSON.stringify(current)) throw Error('Static gate record does not match the current harness: ' + JSON.stringify({record: record.sha256, current}));
  const drift = Object.entries(record.gatedFiles || {}).filter(([name, hash]) => sha(fs.readFileSync(path.join(checkout, name))) !== hash).map(([name]) => name);
  if (!record.gatedFiles || Object.keys(record.gatedFiles).length < 10 || drift.length) throw Error('Gated files changed after the static gate: ' + drift.join(', '));
}

// ─── r11 attempt 2 and r10, verified (read only) ─────────────────────────────
const r11Attestation = read(R11.workspace, 'source-fingerprints.json');
if (!sha(r11Attestation).startsWith(R11.attestationSha256)) throw Error('C3A r11 attestation changed');
const r11Apk = read(R11.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (!sha(r11Apk).startsWith(R11.apkSha256) || r11Apk.length !== R11.apkSize) throw Error('C3A r11 APK changed');
if (sha(read(R10.workspace, 'source-fingerprints.json')) !== R10.attestationSha256 ||
    sha(read(R10.workspace, 'android/app/build/outputs/apk/release/app-release.apk')) !== R10.apkSha256) throw Error('C3A r10 artifacts changed');
const r11Record = JSON.parse(r11Attestation);
if (r11Record.phase !== 'C3A r11 attempt 2' || r11Record.packageId !== PACKAGE) throw Error('Not the C3A r11 attempt 2 attestation');
const r11Drift = Object.entries(r11Record.hashes).filter(([name, hash]) => sha(read(R11.workspace, name)) !== hash).map(([name]) => name);
if (r11Drift.length) throw Error('C3A r11 workspace changed: ' + r11Drift.join(', '));

// ─── Checkout: base commit + authorized files only ───────────────────────────
const git = (...args) => execFileSync('git', ['-C', checkout, ...args]).toString();
if (git('rev-parse', 'HEAD').trim() !== BASE) throw Error('Checkout HEAD is not ' + BASE);
const changed = git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map(line => line.slice(3)).sort();
const extra = changed.filter(name => !AUTHORIZED.includes(name) && !name.startsWith('docs/validacion-integridad-migraciones/'));
if (extra.length) throw Error('Checkout changes beyond the authorized files: ' + extra.join(', '));
const productionDiff = git('diff', '--name-only', BASE, '--', 'src', 'android', 'scripts/patchReactNativeSqliteStorage.js', 'scripts/sqliteAndroidOpenExistingPatch.js')
  .split('\n').filter(Boolean);
if (JSON.stringify(productionDiff) !== JSON.stringify([PRODUCTION])) throw Error('Production diff is not only ' + PRODUCTION + ': ' + productionDiff);
// The r11 workspace compiles the pre-fix sqliteDatabase.ts, byte for byte the base commit's.
if (lf(read(R11.workspace, PRODUCTION)) !== git('show', `${BASE}:${PRODUCTION}`)) throw Error('r11 workspace sqliteDatabase.ts is not the base version');
// The integrity probe is the r11 probe (every line but its closing brace) followed by the additions.
if (!lf(read(checkout, PROBE_R11)).endsWith('\n}\n') || !lf(read(checkout, PROBE)).startsWith(lf(read(checkout, PROBE_R11)).slice(0, -2)))
  throw Error('The integrity probe does not start with the r11 probe');

// ─── Copy r11 (sources only), replace four files, add the integrity harness ──
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(R11.workspace, file);
  const parts = relative.split(path.sep);
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
fs.cpSync(R11.workspace, workspace, {recursive: true, filter: file => !skip(file)});
fs.symlinkSync(path.join(checkout, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
const harnessJsx = read(R11.workspace, 'Harness.jsx').toString('utf8');
const replacements = {
  [PRODUCTION]: read(checkout, PRODUCTION),
  [PROBE_WS]: read(checkout, PROBE),
  'Harness.jsx': Buffer.from(substitute(substitute(harnessJsx,
    ["import {runPhaseC3A} from './phaseC3AHarness';", "import {runPhaseIntegrity} from './phaseIntegrityHarness';\nimport {runPhaseC3A} from './phaseC3AHarness';"]),
    ["  if(campaign.startsWith('phasec3a-')) {", "  if(campaign.startsWith('phaseint-')) { await runPhaseIntegrity(campaign,{owned,seed,record,control,backup}); return; }\n  if(campaign.startsWith('phasec3a-')) {"])),
  'metro.config.js': Buffer.from(substitute(read(R11.workspace, 'metro.config.js').toString('utf8'),
    ['watchFolders:["C:\\\\sf-cifix-20261121"]', 'watchFolders:["C:\\\\sf-integrity-20261122"]'])),
};
const additions = {'phaseIntegrityHarness.js': read(checkout, HARNESS)};
for (const [name, bytes] of Object.entries({...replacements, ...additions})) fs.writeFileSync(path.join(workspace, name), bytes);

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r11Attestation);
for (const [name, bytes] of Object.entries(replacements)) {
  if (!(name in record.hashes)) throw Error('Not an attested workspace file: ' + name);
  record.hashes[name] = sha(bytes);
}
for (const [name, bytes] of Object.entries(additions)) record.hashes[name] = sha(bytes);
record.originalHashes = Object.fromEntries(Object.keys(r11Record.originalHashes).map(name => [name, sha(read(checkout, name))]));
const sourceChanges = Object.keys(record.originalHashes).filter(name => record.originalHashes[name] !== r11Record.originalHashes[name]).sort();
if (JSON.stringify(sourceChanges) !== JSON.stringify([PRODUCTION].filter(name => name in record.originalHashes)))
  throw Error('Checkout sources differ from r11 beyond sqliteDatabase.ts: ' + sourceChanges.join(', '));
const DRIVER_JAVA = 'node_modules/react-native-sqlite-storage/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
if (sha(read(checkout, DRIVER_JAVA)) !== fidelity.patchedSQLitePluginJava ||
    sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava)
  throw Error('Installed or vendored driver is not the patched driver');
record.harnessSources = Object.fromEntries([...Object.keys(r11Record.harnessSources).map(file => {
  const relative = file.slice(file.indexOf('scripts/c3a/'));
  return relative === PROBE_R11 ? PROBE : relative;
}), HARNESS].map(relative => [checkout + '/' + relative, sha(read(checkout, relative))]));
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(R11.workspace, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r11Tree = walk(R11.workspace), newTree = walk(workspace);
const treeDifferences = [...new Set([...r11Tree, ...newTree])].filter(name =>
  !r11Tree.includes(name) || !newTree.includes(name) || !read(R11.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.keys({...replacements, ...additions}).sort())) throw Error('Workspace tree differs from r11: ' + treeDifferences.join(', '));
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
record.workspace = workspace;
record.phase = 'Integrity before migrations r1 attempt 6';
record.sourceBase = {commit: BASE, checkout, note: 'main 86120d3 (C3A r1-r11 + guard) + the pre-migration integrity check (sqliteDatabase.ts) and its campaign'};
record.c3aR11Superseded = {workspace: R11.workspace, attestationSha256Prefix: R11.attestationSha256, apkSha256Prefix: R11.apkSha256,
  note: 'frozen; only read. This is a new APK identity, not the r11 or r10 APK'};
record.integrityR1DifferencesFromR11 = treeDifferences;
record.integrityR1SourceDifferencesFromR11 = sourceChanges;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, phase: record.phase, packageId: record.packageId, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, treeDifferences, sourceChanges, harnessSources: record.harnessSources,
  attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
