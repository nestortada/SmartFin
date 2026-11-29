'use strict';
// C3A r9 (DIAGNOSIS ONLY; derived from prepare-android-c3a-r8.cjs). r8 passed API 24 (61/61) and stopped on API 35 in
// phasec3a-js-adopt-verify: the early native adoption changed the bytes of a closed legacy file while the 43 application
// tables stayed identical. r9 adds synthetic instrumentation to locate those physical writes; production, driver,
// migrations, oracles and the 29 C3A campaigns (phaseC3AHarness.js) stay identical to r8.
// Prepares a NEW isolated synthetic workspace FROM THE AUDITED C3A r8 WORKSPACE:
// - verifies the r8 attestation, APK (hash, size, embedded attestation) and every r8 attested workspace file;
// - verifies that the r9 LF source tree C:/sf-c3a-r9-src keeps every r8 attested checkout source byte for byte and differs
//   from the r8 LF tree only in scripts/c3a/PhaseC3AProbe.kt (pure insertions), the new r9 modules, tests and tools;
// - copies the r8 workspace sources (never build/, .gradle/, .cxx/, node_modules, databases or keystores; refuses files
//   written after the r8 attestation) and changes exactly four workspace files: PhaseC3AProbe.kt (from scripts/c3a),
//   phaseC3ADiagnosticR9.js (new), and two pure-insertion adaptations (adaptR9.cjs) of SmartFinSubscriptionRemindersModule.kt
//   (captures in withDatabase) and Harness.jsx (dispatch of the diagnostic campaigns);
// - proves that the whole r9 workspace tree equals the r8 tree except those four files and the attestation itself, and that
//   removing the insertions restores the r8 bytes of the three modified files;
// - writes the new attestation (and its APK asset copy) without overwriting anything. No Gradle, adb or install.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {adaptRemindersModule, adaptHarnessJsx, strip} = require('./adaptR9.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const tools = path.resolve(__dirname, '../..');
const repository = 'C:/Users/nesto/Proyectos/SmartFin';
const R8 = {workspace: 'C:/sf-c3a-r8-20261110', checkout: 'C:/sf-c3a-r8-src', size: 33952868,
  attestationSha256: '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d',
  apkSha256: '7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8'};
const checkout = 'C:/sf-c3a-r9-src';
const workspace = 'C:/sf-c3a-r9-20261115';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const BASE = 'fc0c11462eeeea7f4825034e6c98263785f029e7';
const PROBE = 'scripts/c3a/PhaseC3AProbe.kt', DIAGNOSTIC = 'scripts/c3a/phaseC3ADiagnosticR9.js';
const NEW_SOURCES = [DIAGNOSTIC, 'scripts/c3a/phaseC3APhysicalR9.cjs', 'scripts/c3a/adaptR9.cjs'];
const TESTS = ['__tests__/phaseC3APhysicalR9.test.ts', '__tests__/phaseC3ADiagnosticR9.test.ts'];
const R9_TOOL = /^(?:(?:apk-identity|inventory|prepare-android|run-android)-c3a-r9\.(?:cjs|ps1)|run-c3a-diagnostic-r9\.ps1)$/;
const W = {probe: 'android/app/src/main/java/com/smartfin/PhaseC3AProbe.kt', reminders: 'android/app/src/main/java/com/smartfin/SmartFinSubscriptionRemindersModule.kt',
  harnessJsx: 'Harness.jsx', diagnostic: 'phaseC3ADiagnosticR9.js'};
const ASSET = 'android/app/src/main/assets/phase5b2-source-fingerprints.json';
const read = (root, name) => fs.readFileSync(path.join(root, name));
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
for (const name of Object.values(W).slice(0, 3)) if (!(name in r8Record.hashes)) throw Error('Not attested in r8: ' + name);

// ─── r9 LF source tree: production identical to r8, only the authorized change ─
if (execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim() !== BASE) throw Error('r9 tree is not at fc0c114');
const sourceDrift = Object.entries(r8Record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash).map(([name]) => name);
if (sourceDrift.length) throw Error('r9 tree differs from the r8 attested sources: ' + sourceDrift.join(', '));
const status = root => execFileSync('git', ['-C', root, 'status', '--porcelain', '-uall']).toString().split('\n').filter(Boolean);
const r8Status = new Set(status(R8.checkout));
const statusDelta = status(checkout).filter(line => !r8Status.has(line)).map(line => line.slice(3)).sort();
const allowedDelta = [...NEW_SOURCES, ...TESTS, ...fs.readdirSync(path.join(checkout, 'scripts/c3a')).filter(name => R9_TOOL.test(name)).map(name => 'scripts/c3a/' + name)].sort();
if (JSON.stringify(statusDelta) !== JSON.stringify(allowedDelta)) throw Error('r9 tree adds files beyond the authorized set: ' + statusDelta.join(', '));
const r8Tracked = [...r8Status].map(line => line.slice(3));
const modified = r8Tracked.filter(name => fs.existsSync(path.join(R8.checkout, name)) && !read(R8.checkout, name).equals(read(checkout, name)));
if (JSON.stringify(modified) !== JSON.stringify([PROBE])) throw Error('r9 tree modifies files beyond the synthetic probe: ' + modified.join(', '));
for (const name of [PROBE, ...NEW_SOURCES, ...TESTS, 'scripts/c3a/phaseC3AHarness.js']) if (!read(checkout, name).equals(read(tools, name))) throw Error('r9 tree differs from the worktree: ' + name);
if (!read(checkout, 'scripts/c3a/phaseC3AHarness.js').equals(read(R8.workspace, 'phaseC3AHarness.js'))) throw Error('The C3A harness differs from r8');
// The probe change is pure insertions over the r8 probe (removing them restores r8).
const probeR8 = read(R8.workspace, W.probe).toString(), probeR9 = read(checkout, PROBE).toString();
if (!read(R8.checkout, PROBE).equals(read(R8.workspace, W.probe))) throw Error('r8 probe not the attested one');
const probeInsertions = (() => {
  const pieces = [];
  let i = 0, j = 0;
  while (i < probeR8.length || j < probeR9.length) {
    if (i < probeR8.length && probeR8[i] === probeR9[j]) { i++; j++; continue; }
    if (i >= probeR8.length) { pieces.push({at: j, text: probeR9.slice(j)}); break; } // trailing insertion
    // Find where r8 resumes inside r9 (insertion end): the first place after which the next 200 r8 chars match.
    const window = probeR8.slice(i, i + 200);
    const end = probeR9.indexOf(window, j + 1);
    if (end < 0 || j >= probeR9.length) throw Error('PhaseC3AProbe.kt r9 is not r8 plus insertions');
    pieces.push({at: j, text: probeR9.slice(j, end)});
    j = end;
  }
  return pieces;
})();
if (strip(probeR9, probeInsertions) !== probeR8) throw Error('Removing the probe insertions does not restore r8');
const diagnosticJs = read(checkout, DIAGNOSTIC);
if (/jest\.|smartfin\.db"\)\.delete|VACUUM|wal_checkpoint|journal_mode\s*=|REINDEX/i.test(diagnosticJs.toString() + probeInsertions.map(item => item.text).join('')))
  throw Error('Forbidden diagnostic content (checkpoint, vacuum, journal change, reindex)');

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
const reminders = adaptRemindersModule(read(R8.workspace, W.reminders).toString());
const harnessJsx = adaptHarnessJsx(read(R8.workspace, W.harnessJsx).toString());
fs.writeFileSync(path.join(workspace, W.probe), probeR9);
fs.writeFileSync(path.join(workspace, W.reminders), reminders.text);
fs.writeFileSync(path.join(workspace, W.harnessJsx), harnessJsx.text);
fs.writeFileSync(path.join(workspace, W.diagnostic), diagnosticJs, {flag: 'wx'});
for (const [name, plan] of [[W.reminders, reminders], [W.harnessJsx, harnessJsx]])
  if (strip(read(workspace, name).toString(), plan.insertions) !== read(R8.workspace, name).toString()) throw Error('Adaptation not reversible: ' + name);

// ─── Attestation ─────────────────────────────────────────────────────────────
const record = JSON.parse(r8Attestation);
for (const name of Object.values(W)) record.hashes[name] = sha(read(workspace, name));
record.adaptations[W.reminders] = r8Record.adaptations[W.reminders] + '; r9 (diagnosis): physical captures inside withDatabase (pure insertions, adaptR9.cjs)';
record.adaptations[W.harnessJsx] = (r8Record.adaptations[W.harnessJsx] || 'Synthetic harness entry point') + '; r9: dispatch of the phasec3adiag- campaigns';
record.adaptations[W.probe] = r8Record.adaptations[W.probe] + '; r9 (diagnosis): PhaseC3APhysical captures and open-mode experiments on synthetic copies';
record.adaptations[W.diagnostic] = 'C3A r9 (diagnosis only): controlled reproduction of the early native adoption with physical captures';
record.harnessSources[path.join(tools, PROBE).split(path.sep).join('/')] = sha(read(tools, PROBE));
record.harnessSources[path.join(tools, DIAGNOSTIC).split(path.sep).join('/')] = sha(diagnosticJs);
for (const [file, hash] of Object.entries(record.harnessSources)) if (sha(fs.readFileSync(file)) !== hash) throw Error('Harness source differs: ' + file);
const differences = [...new Set([...Object.keys(r8Record.hashes), ...Object.keys(record.hashes)])].filter(name => r8Record.hashes[name] !== record.hashes[name]).sort();
if (JSON.stringify(differences) !== JSON.stringify(Object.values(W).sort())) throw Error('Attested files differ from C3A r8 beyond the r9 instrumentation: ' + differences.join(', '));
if (JSON.stringify(record.originalHashes) !== JSON.stringify(r8Record.originalHashes)) throw Error('Checkout sources differ from C3A r8');
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const name = dir ? dir + '/' + entry.name : entry.name;
    if (skip(path.join(root === workspace ? R8.workspace : root, name)) || entry.isSymbolicLink()) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}
const r8Tree = walk(R8.workspace), r9Tree = walk(workspace);
const treeDifferences = [...new Set([...r8Tree, ...r9Tree])].filter(name =>
  !r8Tree.includes(name) || !r9Tree.includes(name) || !read(R8.workspace, name).equals(read(workspace, name))).sort();
if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.values(W).sort())) throw Error('Workspace tree differs from r8: ' + treeDifferences.join(', '));
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
for (const file of ['package.json', 'sqlite.js', 'lib/sqlite.core.js'])
  if (sha(read(workspace, 'vendor/sqlite/' + file)) !== fidelity.files[file]) throw Error('Vendor driver differs: ' + file);
if (sha(read(workspace, 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) !== fidelity.patchedSQLitePluginJava) throw Error('Patched driver differs');
if (JSON.stringify(record.driverFidelity) !== JSON.stringify(r8Record.driverFidelity)) throw Error('Driver fidelity record changed');
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
if (!read(workspace, 'android/app/build.gradle').toString().includes('def enableProguardInReleaseBuilds = false')) throw Error('Minification enabled: stack traces would not name the callers');
for (const name of ['SmartFinDatabaseLocation.kt', 'SmartFinFinancialDeletion.kt', 'SmartFinSubscriptionReminderReceiver.kt', 'SmartFinDatabaseCoordinator.kt'])
  if (!read(workspace, 'android/app/src/main/java/com/smartfin/' + name).equals(read(R8.workspace, 'android/app/src/main/java/com/smartfin/' + name))) throw Error('Changed: ' + name);

record.workspace = workspace;
record.phase = 'C3A r9';
record.purpose = 'DIAGNOSIS ONLY: locate the physical writes of the early native adoption (API 35); not a C3A validation artifact';
record.sourceBase = {commit: BASE, checkout, note: 'C3A r8 LF tree + r9 synthetic instrumentation (PhaseC3AProbe.kt insertions, phaseC3ADiagnosticR9.js, host analyzer), its tests and the r9 tools; production identical to r8'};
record.c3aR8Superseded = {attestationSha256: R8.attestationSha256, apkSha256: R8.apkSha256, workspace: R8.workspace,
  result: 'API 24: 61/61 (29 C3A, 32 regressions, 568 cases, 356 failure points, 0 differences)',
  stop: 'API 35, phasec3a-js-adopt-verify (campaign 4/29): The early native opener changed the database bytes (logical content of the 43 tables identical)'};
record.r9DifferencesFromR8 = differences;
record.r9TreeDifferencesFromR8 = treeDifferences;
record.r9Insertions = {[W.probe]: probeInsertions.length, [W.reminders]: reminders.insertions.length, [W.harnessJsx]: harnessJsx.insertions.length};
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});
fs.writeFileSync(path.join(workspace, ASSET), encoded);
console.log(JSON.stringify({workspace, packageId: record.packageId, phase: record.phase, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, r9DifferencesFromR8: differences, treeDifferences, insertions: record.r9Insertions,
  productionTreeSha256: record.productionTreeSha256, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
