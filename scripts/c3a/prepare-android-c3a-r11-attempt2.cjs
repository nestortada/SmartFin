'use strict';
// C3A r11 attempt 2 (copy of prepare-android-c3a-r11.cjs: new workspace C:/sf-c3a-r11b-20261121; only the harness check of
// owner-recovers-committed-state differs from attempt 1). C3A r11: hot rollback journal recovery (production fix in SmartFinDatabaseLocation.kt + permit wiring in
// SmartFinDatabaseLifecycleModule.kt) and its two-stage campaign (PhaseC3AProbe.kt, phaseC3AHarness.js).
// Prepares a NEW isolated synthetic workspace FROM THE FROZEN C3A r10 WORKSPACE, which is only read:
// - verifies the r10 attestation and APK (hash, size) are the frozen ones and that r10's adaptation of the two production
//   Kotlin files is exactly the synthetic substitutions re-applied here (name of the synthetic database, native reject text);
// - verifies that the LF checkout (this clone, branch claude/c3a-hot-journal-20261121) differs from its base commit only in
//   the authorized files;
// - copies the r10 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores other than the
//   synthetic debug.keystore the workspace signs with) and replaces exactly four files; nothing else;
// - proves the r11 workspace tree equals the r10 tree except those four files;
// - writes a NEW attestation (and its APK asset copy) with phase "C3A r11"; r10 is recorded as superseded, never modified.
// No Gradle, adb or install. The APK built from this workspace has a NEW identity; it is not the r10 APK.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const checkout = path.resolve(__dirname, '../..').split(path.sep).join('/');
const R10 = {workspace: 'C:/sf-c3a-r10-20261115', source: 'C:/sf-c3a-r10-src', size: 33956804,
  attestationSha256: '1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe',
  apkSha256: '0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a'};
const workspace = 'C:/sf-c3a-r11b-20261121';
const ATTEMPT1 = {workspace: 'C:/sf-c3a-r11-20261121', attestationSha256: '8ce460888b361af9e6ff1d552a788c83aaf4dbb24130e18e48036ba2e54f4d08',
  apkSha256: '087fede19c333bf49194b3ecf0a42753a3fd302033ba29c39dc5e11cbf61677b'};
const BASE = 'b0185205fdfe9cd186de37367739a73bb9709168';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const KT = 'android/app/src/main/java/com/smartfin/';
const LOCATION = KT + 'SmartFinDatabaseLocation.kt', MODULE = KT + 'SmartFinDatabaseLifecycleModule.kt';
const PROBE_WS = KT + 'PhaseC3AProbe.kt', HARNESS_WS = 'phaseC3AHarness.js';
const PROBE = 'scripts/c3a/PhaseC3AProbe.kt', HARNESS = 'scripts/c3a/phaseC3AHarness.js'; // r10 (historical, unchanged)
const PROBE_R11 = 'scripts/c3a/r11/PhaseC3AProbe.kt', HARNESS_R11 = 'scripts/c3a/r11/phaseC3AHarness.js';
const SYNTHETIC = [
  [LOCATION, ['  const val LEGACY_FILE = "smartfin.db"', '  const val LEGACY_FILE = "phase5b2_synthetic.db"']],
  [MODULE, ['      catch (error: Exception) { promise.reject("DATABASE_LIFECYCLE", "No se pudo confirmar el ciclo de vida SQLite.", error) }',
    '      catch (error: Exception) { promise.reject("DATABASE_LIFECYCLE", (error.message ?: "Native lifecycle error"), error) }']],
];
const AUTHORIZED = [LOCATION, MODULE, PROBE_R11, HARNESS_R11, '__tests__/databaseOpenersStaticC3A.test.ts', '__tests__/helpers/c3a/locationModel.ts',
  '__tests__/databaseHotJournalC3AR11.test.ts', '__tests__/sqliteHotJournalEngineC3AR11.test.ts', '__tests__/helpers/c3a/hotJournalChild.cjs'];
const read = (root, name) => fs.readFileSync(path.join(root, name));
const lf = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n');
const substitute = (text, [from, to]) => { if (text.split(from).length !== 2) throw Error('Synthetic anchor not unique: ' + from); return text.replace(from, () => to); };
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(workspace)) throw Error('Workspace already exists: ' + workspace);

// ─── r10, verified (read only) ───────────────────────────────────────────────
const r10Attestation = read(R10.workspace, 'source-fingerprints.json');
if (sha(r10Attestation) !== R10.attestationSha256) throw Error('C3A r10 attestation changed');
const apk = read(R10.workspace, 'android/app/build/outputs/apk/release/app-release.apk');
if (sha(apk) !== R10.apkSha256 || apk.length !== R10.size) throw Error('C3A r10 APK changed');
const r10Record = JSON.parse(r10Attestation);
if (r10Record.phase !== 'C3A r10' || r10Record.packageId !== PACKAGE) throw Error('Not the C3A r10 attestation');
const r10Drift = Object.entries(r10Record.hashes).filter(([name, hash]) => sha(read(R10.workspace, name)) !== hash).map(([name]) => name);
if (r10Drift.length) throw Error('C3A r10 workspace changed: ' + r10Drift.join(', '));
for (const [file, pair] of SYNTHETIC)
  if (substitute(lf(read(R10.source, file)), pair) !== lf(read(R10.workspace, file))) throw Error('r10 adaptation is not the synthetic substitution: ' + file);
if (!read(R10.source, PROBE).equals(read(R10.workspace, PROBE_WS)) || !read(R10.source, HARNESS).equals(read(R10.workspace, HARNESS_WS)))
  throw Error('r10 workspace probe/harness are not copies of the r10 sources');

// ─── r11 checkout: base commit + authorized files only ───────────────────────
const git = (...args) => execFileSync('git', ['-C', checkout, ...args]).toString();
if (git('rev-parse', 'HEAD').trim() !== BASE) throw Error('Checkout HEAD is not the CI commit ' + BASE);
const changed = git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map(line => line.slice(3)).sort();
const allowed = [...AUTHORIZED, 'scripts/c3a/prepare-android-c3a-r11.cjs', 'scripts/c3a/run-android-c3a-r11.ps1', 'scripts/c3a/run-c3a-twostage-r11.ps1', 'scripts/c3a/run-all-c3a-r11.ps1', 'scripts/c3a/prepare-android-c3a-r11-attempt2.cjs', 'scripts/c3a/run-android-c3a-r11-attempt2.ps1', 'scripts/c3a/run-c3a-twostage-r11-attempt2.ps1', 'scripts/c3a/run-all-c3a-r11-attempt2.ps1'];
// Attempt 1 evidence (docs/validacion-resolvedor-c3a-r11/) is the only other change: evidence, never a source.
const extra = changed.filter(name => !allowed.includes(name) && !name.startsWith('docs/validacion-resolvedor-c3a-r11/'));
if (extra.length) throw Error('Checkout changes beyond the authorized files: ' + extra.join(', '));
for (const file of [PROBE, HARNESS]) if (!read(checkout, file).equals(read(R10.source, file))) throw Error('The historical r10 harness source changed: ' + file);
for (const file of [LOCATION, MODULE]) if (lf(read(R10.source, file)) !== git('show', `${BASE}:${file}`)) throw Error('Base production differs from r10: ' + file);

// ─── Copy r10 (sources only) and replace exactly four files ──────────────────
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const skip = file => {
  const relative = path.relative(R10.workspace, file);
  const parts = relative.split(path.sep);
  return relative === 'source-fingerprints.json' || parts.some(part => excluded.has(part)) || /\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
};
fs.cpSync(R10.workspace, workspace, {recursive: true, filter: file => !skip(file)});
fs.symlinkSync(path.join(checkout, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
const replacements = {
  [LOCATION]: Buffer.from(substitute(lf(read(checkout, LOCATION)), SYNTHETIC[0][1])),
  [MODULE]: Buffer.from(substitute(lf(read(checkout, MODULE)), SYNTHETIC[1][1])),
  [PROBE_WS]: read(checkout, PROBE_R11),
  [HARNESS_WS]: read(checkout, HARNESS_R11),
  // The workspace node_modules is this clone's own install (the main checkout is never used nor written by Gradle/Metro);
  // Metro must watch the folder that holds it. Exact substitution of the r10 watch folder, nothing else in the file.
  'metro.config.js': Buffer.from(substitute(read(R10.workspace, 'metro.config.js').toString('utf8'),
    ['watchFolders:["C:\\\\Users\\\\nesto\\\\Proyectos\\\\SmartFin"]', 'watchFolders:["C:\\\\sf-cifix-20261121"]'])),
};
for (const [name, bytes] of Object.entries(replacements)) fs.writeFileSync(path.join(workspace, name), bytes);

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r10Attestation);
for (const [name, bytes] of Object.entries(replacements)) {
  // metro.config.js was only content-checked by r10; r11 adapts it, so it becomes an attested (hashed) file.
  if (!(name in record.hashes) && name !== 'metro.config.js') throw Error('Not an attested workspace file: ' + name);
  record.hashes[name] = sha(bytes);
}
record.originalHashes = Object.fromEntries(Object.keys(r10Record.originalHashes).map(name => [name, sha(read(checkout, name))]));
// The installed driver of the checkout: r10 recorded the recovery-only file of a node_modules installed by main's
// postinstall; this clone ran its own `npm ci` (both patches). Gradle compiles the workspace vendor copy, which already is
// the fully patched file, so the only accepted difference is: r10 = recovery-only pin, r11 = vendor copy, byte for byte.
const DRIVER_JAVA = 'node_modules/react-native-sqlite-storage/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
if (r10Record.originalHashes[DRIVER_JAVA] !== fidelity.files['platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java'] ||
    record.originalHashes[DRIVER_JAVA] !== fidelity.patchedSQLitePluginJava ||
    sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava)
  throw Error('Installed driver of the checkout is not the patched driver the workspace compiles');
const sourceChanges = Object.keys(record.originalHashes).filter(name => lf(read(R10.source, name)) !== lf(read(checkout, name))).sort();
if (JSON.stringify(sourceChanges) !== JSON.stringify([LOCATION, MODULE, DRIVER_JAVA].filter(name => name in record.originalHashes).sort()))
  throw Error('Checkout sources differ from r10 beyond the two Kotlin files and the installed driver: ' + sourceChanges.join(', '));
record.harnessSources = Object.fromEntries(Object.keys(r10Record.harnessSources).map(file => {
  const r10Relative = file.slice(file.indexOf('scripts/c3a/'));
  const relative = r10Relative === PROBE ? PROBE_R11 : r10Relative === HARNESS ? HARNESS_R11 : r10Relative;
  return [checkout + '/' + relative, sha(read(checkout, relative))];
}));
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(R10.workspace, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r10Tree = walk(R10.workspace), r11Tree = walk(workspace);
const treeDifferences = [...new Set([...r10Tree, ...r11Tree])].filter(name =>
  !r10Tree.includes(name) || !r11Tree.includes(name) || !read(R10.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.keys(replacements).sort())) throw Error('Workspace tree differs from r10: ' + treeDifferences.join(', '));
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
record.workspace = workspace;
record.phase = 'C3A r11 attempt 2';
if (sha(read(ATTEMPT1.workspace, 'source-fingerprints.json')) !== ATTEMPT1.attestationSha256 ||
    sha(read(ATTEMPT1.workspace, 'android/app/build/outputs/apk/release/app-release.apk')) !== ATTEMPT1.apkSha256) throw Error('C3A r11 attempt 1 changed');
record.c3aR11Attempt1Superseded = {...ATTEMPT1, failure: 'API 24, phasec3a-hotjournal-verify owner-recovers-committed-state: Binding changed (harness check ignored the identity recorded for a fresh installation; see docs/validacion-resolvedor-c3a-r11/intento1-diagnostico.md)'};
record.sourceBase = {commit: BASE, checkout, note: 'C3A r10 production + the r11 hot-journal fix (SmartFinDatabaseLocation.kt, SmartFinDatabaseLifecycleModule.kt) and its probe/harness'};
record.c3aR10Superseded = {attestationSha256: R10.attestationSha256, apkSha256: R10.apkSha256, workspace: R10.workspace,
  note: 'frozen; only read. r11 is a new APK identity, not the r10 APK'};
record.r11DifferencesFromR10 = Object.keys(replacements).sort();
record.r11SourceDifferencesFromR10 = sourceChanges;
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, phase: record.phase, packageId: record.packageId, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, r11DifferencesFromR10: record.r11DifferencesFromR10, sourceChanges, treeDifferences,
  harnessSources: record.harnessSources, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
