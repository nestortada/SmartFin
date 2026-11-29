'use strict';
// C3A r5 (derived from prepare-android-c3a-r4.cjs): corrects D-5 (typed open failure, released open state). Source checkout
// C:/sf-c3a-r5-src = git fc0c114 (worktree HEAD after the owner's merge of main; production identical to 0f566ee) + the
// authorized change set. Everything attested must equal the C3A r4 attestation except the four D-5 production files and the two
// harness files (PhaseC3AProbe.kt, phaseC3AHarness.js). The driver (vendor copy + C3A patch) must match the hashes pinned in
// __tests__/helpers/c3a/driverFidelity.json.
// C3A r4 (derived from prepare-android-c3a-r3.cjs): same base tree and sources; only the synthetic harness changes
// (two-process adoption: PhaseC3AProbe.kt, phaseC3AHarness.js, new phaseC3ALegacyR4.ts, Application.onCreate nonce in the
// synthetic MainApplication). Production, driver patch and references must stay byte-identical to the C3A r3 attestation.
// C3A r3 (derived from prepare-android-c3a-r2.cjs): same procedure and sources; only the synthetic probe changes
// (PhaseC3AProbe.metadataJson captures org.json.JSONException as diagnostic data). Everything attested must equal the
// C3A r2 attestation except that probe; production, driver patch, harness JS and references stay byte-identical.
// C3A r2 (derived from scripts/c3a/prepare-android-c3a.cjs). Same procedure, with the corrected sources (D-1, D-2, D-4)
// read from the LF source checkout C:/sf-c3a-r2-lf (HEAD 0f566ee + the authorized change set of the worktree
// musing-nobel-e1fca2, verified byte for byte below), and the SmartFin driver patch (scripts/sqliteAndroidOpenExistingPatch.js,
// the same function postinstall applies) applied to the synthetic vendor copy of the driver. New workspace, new attestation.
// C3A: prepares a NEW isolated synthetic workspace from the audited and executed 1a.4B r5 workspace (attestation
// 13268571…, APK 33810542…). Copies files only: no adb, no install, no dependency change, no database open, no compilation.
// - Reads the C3A sources from the checkout (read-only) and refuses unless the checkout differs from the r5 attestation
//   ONLY in the seven C3A production files, plus the two new C3A files.
// - Re-applies to the C3A files EXACTLY the synthetic adaptations r5 carried for them (fault/observation hooks and the
//   synthetic database name). Each adaptation pair is first proven to transform the HEAD version into the r5 file, then
//   applied to the C3A version; every anchor must match exactly the expected number of times.
// - The synthetic database name rule of every earlier preparer ("smartfin.db" -> "phase5b2_synthetic.db" in native files and
//   the schema name) is applied where C3A moved that literal: SmartFinDatabaseLocation.kt (LEGACY_FILE) and the accepted
//   file name of src/database/databaseLocation.ts. Nothing else of the decision table changes.
// - Adds the C3A probes (PhaseC3AProbe.kt, phaseC3AHarness.js), their dispatcher line and package registration.
// - Never copies build/, .gradle/, .cxx/ (no earlier APK reused) and stops if a copied file is newer than the r5 attestation.
// - Writes a new attestation (phase 'C3A').
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const tools = path.resolve(__dirname, '../..');            // worktree holding these scripts (no C3A sources)
const checkout = 'C:/sf-c3a-r5-src';                       // LF source checkout (C3A r5), read-only
const base = 'C:/sf-1a4b-r5-20261107';
const workspace = 'C:/sf-c3a-r5-20261108';
const C3A_R4 = {attestationSha256: 'e2be08ef2501f88eb5b45c2a966f4b408447c3d86eb773d32ae12069bc7a27c8', apkSha256: '694d77ad5acb72ab9edadfb376d025872491fad42bb733b3dc6020555b457e9d', workspace: 'C:/sf-c3a-r4-20261108'};
const D5_PRODUCTION = ["src/database/sqliteDatabase.ts","src/database/databaseLocation.ts","src/database/sqliteLifecycle.ts","android/app/src/main/java/com/smartfin/SmartFinDatabaseLocation.kt","android/app/src/main/java/com/smartfin/SmartFinDatabaseLifecycleModule.kt"];
const C3A_R3 = {attestationSha256: '8b30565a3d73264db1e3474bade5b68618eea7abdf29c535a7df59aa405407e9', apkSha256: '8bf770c47c5c54de64332d8251a6585192f85f849e4237d1e5bee679699a9946', workspace: 'C:/sf-c3a-r3-20261107'};
const LEGACY_HARNESS = 'phaseC3ALegacyR4.ts';
const C3A_R2 = {attestationSha256: 'e57b06487b1adc0ff55a65e76900f130de8e3e575014f4276808b650d6a5501b', apkSha256: 'e1f7345802264a6ccf9a1a165b6235dcfdcde2ea7f4b40a43c1b3cc87e88d357', workspace: 'C:/sf-c3a-r2-20261107'};
const PROBE = 'android/app/src/main/java/com/smartfin/PhaseC3AProbe.kt';
const C3A_R1 = {attestationSha256: 'a31df936069600761f641ffd92eb218044b698cbd8ec53de31868abcdb36cc9b',
  apkSha256: 'f67241b3d08c176afe75988167c67bee53db2a9be73e6e5a896948cea0fe3f22', workspace: 'C:/sf-c3a-20261107'};
const DRIVER = 'vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
const R5_ATTESTATION = '13268571c86f24f13a132b5090cafb37022924863a9bec2037535987950f543e';
const R5_APK = '33810542689a422099539b58fd4796f624a41172e41e175100d3371172368975';
const PACKAGE = 'com.smartfin.snapshot5b2.tests';
const NATIVE = 'android/app/src/main/java/com/smartfin/';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = (dir, file) => fs.readFileSync(path.join(dir, file));
const head = file => execFileSync('git', ['-C', checkout, 'show', 'HEAD:' + file], {maxBuffer: 1e8}).toString().replace(/\r\n/g, '\n');
if (process.argv.length !== 2) throw Error('No arguments authorized');
if (fs.existsSync(workspace)) throw Error('Destination must be new; no overwrite or cleanup');
// The source checkout is HEAD 0f566ee: every tracked file byte-identical to the main checkout (C:/Users/nesto/Proyectos/SmartFin,
// whose bytes the r5 attestation pinned), except the authorized change set, byte-identical to the worktree. CLAUDE.md keeps
// its HEAD content (the main checkout copy was changed by an external actor during C3A and is not part of this work).
const repository = 'C:/Users/nesto/Proyectos/SmartFin';
if (execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim() !== 'fc0c11462eeeea7f4825034e6c98263785f029e7') throw Error('Source checkout is not at fc0c114');
const changeSet = execFileSync('git', ['-C', tools, 'status', '--porcelain', '-uall']).toString().split('\n').filter(Boolean)
  .map(line => line.slice(3)).filter(name => name !== 'node_modules' && !name.startsWith('docs/validacion-resolvedor-c3a'));
for (const name of changeSet) if (sha(read(checkout, name)) !== sha(read(tools, name))) throw Error('Source checkout differs from the worktree: ' + name);
// C3A r4: the base tree stays 0f566ee (the owner's later commits on main are NOT incorporated). Tracked files come from the
// base; files the owner changed after it (commits 0f566ee..HEAD or uncommitted changes outside the C3A change set) are compared
// with their 0f566ee content (line endings normalized); every other file must equal the main checkout byte for byte.
const BASE = 'fc0c11462eeeea7f4825034e6c98263785f029e7'; // C3A r5 base (worktree HEAD)
const tracked = execFileSync('git', ['-C', checkout, 'ls-files', '-z'], {maxBuffer: 1e9}).toString().split('\u0000').filter(Boolean);
const ownerChanged = new Set([
  ...execFileSync('git', ['-C', repository, 'diff', '--no-renames', '--name-only', BASE, 'HEAD'], {maxBuffer: 1e9}).toString().split('\n').filter(Boolean),
  ...execFileSync('git', ['-C', repository, 'status', '--porcelain', '-uall'], {maxBuffer: 1e9}).toString().split('\n').filter(Boolean).map(line => line.slice(3)),
].filter(name => !changeSet.includes(name)));
const lfText = bytes => bytes.toString('latin1').replace(/\r\n/g, '\n');
for (const name of tracked) {
  if (changeSet.includes(name)) continue;
  if (ownerChanged.has(name)) { // CLAUDE.md included: compared with its 0f566ee content
    const base = execFileSync('git', ['-C', repository, 'show', BASE + ':' + name], {maxBuffer: 1e9});
    if (lfText(read(checkout, name)) !== lfText(base)) throw Error('Source checkout differs from the r5 base: ' + name);
    continue;
  }
  if (name === 'CLAUDE.md') {
    if (read(checkout, name).toString().replace(/\r\n/g, '\n') !== execFileSync('git', ['-C', repository, 'show', 'HEAD:CLAUDE.md']).toString())
      throw Error('CLAUDE.md is not the HEAD content');
    continue;
  }
  if (sha(read(checkout, name)) !== sha(read(repository, name))) throw Error('Source checkout differs from the main checkout: ' + name);
}

// ─── r5 base, verified ──────────────────────────────────────────────────────
const r5Identity = JSON.parse(read(checkout, 'docs/validacion-fase1a4b/r5/authorization/apk-identity.json'));
const attestation = read(base, 'source-fingerprints.json');
if (sha(attestation) !== R5_ATTESTATION || r5Identity.attestationSha256 !== R5_ATTESTATION) throw Error('Unrecognized r5 attestation');
if (sha(read(base, 'android/app/build/outputs/apk/release/app-release.apk')) !== R5_APK || r5Identity.sha256 !== R5_APK) throw Error('r5 APK mismatch');
const record = JSON.parse(attestation);
if (record.packageId !== PACKAGE || record.workspace !== base || record.phase !== '1a.4B r5') throw Error('r5 identity mismatch');
for (const name of Object.keys(record.hashes)) {
  if (name.includes('..') || path.isAbsolute(name)) throw Error('Invalid r5 path');
  if (sha(read(base, name)) !== record.hashes[name]) throw Error('r5 prepared source changed: ' + name);
}

// ─── Checkout: only C3A differs (read-only checks, nothing is written there) ──
const C3A_CHANGED = ['src/database/managedSQLite.ts', 'src/database/sqliteDatabase.ts', 'src/database/sqliteLifecycle.ts',
  'src/modules/settings/services/localDatabaseSnapshot.ts', NATIVE + 'SmartFinDatabaseLifecycleModule.kt',
  NATIVE + 'SmartFinLocalSnapshot.kt', NATIVE + 'SmartFinSubscriptionRemindersModule.kt', NATIVE + 'SmartFinSubscriptionWorker.kt'];
const C3A_NEW = ['src/database/databaseLocation.ts', NATIVE + 'SmartFinDatabaseLocation.kt'];
const drift = Object.entries(record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash).map(([name]) => name);
if (JSON.stringify(drift) !== JSON.stringify(C3A_CHANGED)) throw Error('Checkout differs from r5 beyond C3A: ' + drift.join(', '));
const inventory = JSON.parse(read(checkout, 'docs/validacion-fase1a4b/r5/authorization/inputs.sha256.json'));
const inventoryChanged = Object.entries(inventory.sources).filter(([name, hash]) => !fs.existsSync(path.join(checkout, name)) ||
  sha(read(checkout, name)) !== hash).map(([name]) => name).sort();
const expectedInventoryChanges = [...C3A_CHANGED, '__tests__/localSnapshotCoordination.test.ts', 'scripts/patchReactNativeSqliteStorage.js'].sort();
// C3A r5: the source base fc0c114 contains the owner's merge of main (0f566ee..fc0c114: agent configuration, hooks and
// guards, AGENTS.md, CLAUDE.md). Those reviewed inputs may differ from the 1a.4B r5 inventory ONLY if that merge changed them
// and they are never copied into the workspace (agent files are excluded; the workspace comes from the r5 base). Any other
// input may differ only in line endings with identical content. Every accepted difference is declared in the attestation.
const ownerMerge = new Set(execFileSync('git', ['-C', checkout, 'diff', '--no-renames', '--name-only', '0f566ee8942db57a7fc532a1d7d5f7730cfc7477', BASE], {maxBuffer: 1e9}).toString().split('\n').filter(Boolean));
const agentFile = name => name === 'AGENTS.md' || name === 'CLAUDE.md' || name.startsWith('.claude/') || name.startsWith('.agents/') || name.startsWith('.codex/');
const declaredBaseDifferences = {ownerMergeAgentFiles: [], lineEndingsOnly: []};
const unexpectedInventory = [];
for (const name of inventoryChanged.filter(name => !expectedInventoryChanges.includes(name))) {
  if (ownerMerge.has(name) && agentFile(name)) { declaredBaseDifferences.ownerMergeAgentFiles.push(name); continue; }
  if (fs.existsSync(path.join(checkout, name)) && sha(Buffer.from(read(checkout, name).toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1')) === inventory.sources[name] &&
      !ownerMerge.has(name)) { declaredBaseDifferences.lineEndingsOnly.push(name); continue; }
  if (fs.existsSync(path.join(checkout, name)) && sha(Buffer.from(read(checkout, name).toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1')) === inventory.sources[name]) {
    declaredBaseDifferences.lineEndingsOnly.push(name); continue; }
  unexpectedInventory.push(name);
}
if (expectedInventoryChanges.some(name => !inventoryChanged.includes(name)) || unexpectedInventory.length)
  throw Error('Reviewed inputs (guards, oracles, migrations, evidence) changed beyond C3A: ' + unexpectedInventory.join(', '));
for (const name of declaredBaseDifferences.ownerMergeAgentFiles) if (!excludedFromWorkspace(name)) throw Error('Agent file would enter the workspace: ' + name);
function excludedFromWorkspace(name) { return agentFile(name) && !(name in record.hashes); }
const walk = (root, dir) => fs.readdirSync(path.join(root, dir), {withFileTypes: true})
  .flatMap(entry => entry.isDirectory() ? walk(root, dir + '/' + entry.name) : [dir + '/' + entry.name]);
const unattestedSrc = walk(checkout, 'src').filter(file => !(file in record.originalHashes));
if (JSON.stringify(unattestedSrc) !== JSON.stringify(['src/database/databaseLocation.ts'])) throw Error('Unexpected new src files: ' + unattestedSrc);
const NOT_IN_SYNTHETIC = ['MainActivity.kt', 'MainApplication.kt', 'SmartFinNativePackage.kt', 'SmartFinSecurityModule.kt'].map(n => NATIVE + n);
const unattestedKt = walk(checkout, NATIVE.slice(0, -1)).filter(file => !(file in record.originalHashes) && !NOT_IN_SYNTHETIC.includes(file));
if (JSON.stringify(unattestedKt) !== JSON.stringify([NATIVE + 'SmartFinDatabaseLocation.kt'])) throw Error('Unexpected new Kotlin files: ' + unattestedKt);
const publication = read(checkout, 'src/modules/settings/services/backupPublicationPolicy.ts').toString();
if (!publication.includes('export const BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Backup publication must stay disabled');

record.r5DeclaredBaseDifferences = declaredBaseDifferences;
const r5Hashes = {...record.hashes};
// ─── Adaptations: proven on HEAD -> r5, then applied to C3A ──────────────────
const NAME = ['"smartfin.db"', '"phase5b2_synthetic.db"'];
const ADAPTATIONS = {
  'src/database/managedSQLite.ts': [
    ["sqliteLifecycleReceipt(connection.raw.close(), 'closing')", "sqliteLifecycleReceipt((async () => { await connection.raw.close(); if ((globalThis as unknown as { __snapshotCloseLost?: boolean }).__snapshotCloseLost) return new Promise<void>(() => {}); })(), 'closing')"],
    ['    if (handle.permit) return operation(handle.permit);\n    return withDatabaseMaintenance(async owner => {\n',
      '    if (handle.permit) return operation(handle.permit);\n    const waiting = performance.now();\n    return withDatabaseMaintenance(async owner => {\n      if (global.__phase5e1Metrics) global.__phase5e1Metrics.connectionWaitMs += performance.now() - waiting;\n'],
    ['            return raw.executeSql(sql, values);',
      "            const fault = (globalThis as unknown as { __deletionFault?: { write: number; count: number; phase: string } }).__deletionFault;\n            const selected = fault && /^\\s*(INSERT|UPDATE|DELETE|REPLACE)\\b/i.test(sql) && ++fault.count === fault.write;\n            if (selected && fault.phase === 'before') throw new Error('Injected before deletion write');\n            const rows = await raw.executeSql(sql, values);\n            if (selected && fault.phase === 'after') throw new Error('Injected after deletion write');\n            return rows;"],
    ['  return handle.connection.raw.executeSql(sql);',
      "  if (sql.startsWith('COMMIT') && (globalThis as unknown as { __deletionCommitBefore?: boolean }).__deletionCommitBefore) throw new Error('Injected before COMMIT response');\n  const result = await handle.connection.raw.executeSql(sql); if (sql.startsWith('COMMIT') && (globalThis as unknown as { __snapshotCommitLost?: boolean }).__snapshotCommitLost) throw new Error('Injected lost COMMIT response after native action'); return result;"],
  ],
  'src/database/sqliteDatabase.ts': [],
  // 1a.4B r5 hook (lost open receipt), proven on HEAD; re-anchored for the C3A r5 source in APPLY_OVERRIDE below.
  'src/database/sqliteLifecycle.ts': [['    const provisional = openDatabase(params, resolve, reject);', '    const provisional = openDatabase(params, database => { if ((globalThis as unknown as { __snapshotOpenLost?: boolean }).__snapshotOpenLost) { (globalThis as unknown as { __snapshotOpenSucceeded?: boolean }).__snapshotOpenSucceeded = true; return; } resolve(database); }, reject);']],
  'src/modules/settings/services/localDatabaseSnapshot.ts': [
    ['const [checkpoint] = await owned.executeSql', "if ((globalThis as unknown as { __snapshotCheckpointFault?: boolean }).__snapshotCheckpointFault) throw new Error('Injected checkpoint failure');\n      const [checkpoint] = await owned.executeSql"],
    ['      assertCompleteCheckpoint(resultSetToRows(checkpoint));',
      "      (globalThis as unknown as { __checkpointRows?: unknown }).__checkpointRows = resultSetToRows(checkpoint); assertCompleteCheckpoint(resultSetToRows(checkpoint));"],
  ],
  [NATIVE + 'SmartFinDatabaseLifecycleModule.kt']: [['"No se pudo confirmar el ciclo de vida SQLite."', '(error.message ?: "Native lifecycle error")']],
  [NATIVE + 'SmartFinLocalSnapshot.kt']: [
    ['val sourceValidationStart =', 'Phase5B2Probe.hit("snapshot.beforeSource"); val sourceValidationStart ='],
    ['val copyStart =', 'Phase5B2Probe.hit("snapshot.beforeCopy"); val copyStart ='],
    ['input.copyTo(output)', 'Phase5B2Probe.copy(input, output)'],
    ['val validationStart =', 'Phase5B2Probe.hit("snapshot.afterCopy"); val validationStart ='],
    ['} catch (error: Exception) {\n        // Only', '} catch (error: Exception) { Phase5B2Probe.event("snapshot.failed"); Phase5B2Probe.snapshotFinished.countDown();\n        // Only'],
  ],
  [NATIVE + 'SmartFinSubscriptionRemindersModule.kt']: [
    ['    fun enqueueRecovery(context: Context) {\n', '    fun enqueueRecovery(context: Context) {\n      if (Phase5DProbe.suppressRecovery || java.io.File(context.filesDir,"phase5d-suppress-recovery").exists()) { Phase5DProbe.event("recovery.deferredByTest"); return }\n'],
    ['        return block(db)', '        Phase5B2Probe.connection(db); return block(db)'],
  ],
  [NATIVE + 'SmartFinSubscriptionWorker.kt']: [
    ['  override fun doWork(): Result {\n    executing.add(id)\n',
      '  override fun doWork(): Result {\n    Phase5E3Observe.log(applicationContext, "worker.start:" + (inputData.getString("datasetEpoch") ?: "legacy"))\n    val outcome = doWork5E3()\n    Phase5E3Observe.log(applicationContext, "worker.result:" + outcome.javaClass.simpleName)\n    return outcome\n  }\n  private fun doWork5E3(): Result {\n    if (java.io.File(applicationContext.filesDir,"phase5d-suppress-recovery").exists()) return Result.retry(); executing.add(id)\n'],
  ],
};
// Synthetic name in the checkout HEAD versions (proof) and in the C3A versions (application).
const NAME_COUNT_HEAD = {[NATIVE + 'SmartFinLocalSnapshot.kt']: 1, [NATIVE + 'SmartFinSubscriptionRemindersModule.kt']: 1};
function apply(text, pairs, file, nameCount) {
  for (const [from, to] of pairs) {
    const found = text.split(from).length - 1;
    if (found !== 1) throw Error(`Adaptation anchor found ${found} times in ${file}: ${from.slice(0, 80)}`);
    text = text.replace(from, () => to);
  }
  if (file.endsWith('.kt')) {
    const found = text.split(NAME[0]).length - 1;
    if (found !== nameCount) throw Error(`Synthetic name found ${found} times (expected ${nameCount}) in ${file}`);
    text = text.split(NAME[0]).join(NAME[1]);
  }
  return text;
}
const lf = text => text.replace(/\r\n/g, '\n');
const refreshed = {};
// C3A r5: the same 1a.4B r5 hook, on the C3A r5 line (the error callback is the driver-report marker, kept unchanged).
const APPLY_OVERRIDE = {'src/database/sqliteLifecycle.ts': [['    const provisional = openDatabase(params, resolve, reported);', '    const provisional = openDatabase(params, database => { if ((globalThis as unknown as { __snapshotOpenLost?: boolean }).__snapshotOpenLost) { (globalThis as unknown as { __snapshotOpenSucceeded?: boolean }).__snapshotOpenSucceeded = true; return; } resolve(database); }, reported);']]};
for (const file of C3A_CHANGED) {
  const proof = apply(head(file), ADAPTATIONS[file], file, NAME_COUNT_HEAD[file] ?? 0);
  if (proof !== lf(read(base, file).toString())) throw Error('Adaptation set does not reproduce the r5 file: ' + file);
  const source = read(checkout, file).toString();
  if (source.includes('\r')) throw Error('Unexpected CRLF in C3A source ' + file);
  const adapted = apply(source, APPLY_OVERRIDE[file] ?? ADAPTATIONS[file], file, 0);
  refreshed[file] = adapted;
  record.hashes[file] = sha(adapted);
  record.originalHashes[file] = sha(read(checkout, file));
}
// New C3A files: synthetic name only (the same rule, where C3A moved the literal).
const locationKt = NATIVE + 'SmartFinDatabaseLocation.kt';
const locationKtText = apply(read(checkout, locationKt).toString(), [], locationKt, 1);
if (!locationKtText.includes('const val LEGACY_FILE = "phase5b2_synthetic.db"')) throw Error('Synthetic LEGACY_FILE missing');
const locationTs = 'src/database/databaseLocation.ts';
const locationTsText = apply(read(checkout, locationTs).toString(), [
  ["export const LEGACY_DATABASE_FILE = 'smartfin.db';", "export const LEGACY_DATABASE_FILE = 'phase5b2_synthetic.db';"],
  ['const DATABASE_FILE = /^(smartfin\\.db|smartfin-', 'const DATABASE_FILE = /^(phase5b2_synthetic\\.db|smartfin-'],
], locationTs, 0);
for (const [file, text] of [[locationKt, locationKtText], [locationTs, locationTsText]]) {
  refreshed[file] = text;
  record.hashes[file] = sha(text);
  record.originalHashes[file] = sha(read(checkout, file));
}
const syntheticName = 'Synthetic database name only (the phase5b2 rule "smartfin.db" -> "phase5b2_synthetic.db", applied where C3A moved the literal)';
record.adaptations[locationKt] = syntheticName;
record.adaptations[locationTs] = syntheticName + '; accepted legacy file name of the native answer';
record.adaptations['src/database/sqliteLifecycle.ts'] = 'Phase 5B.2 lost-open-receipt hook (1a.4B r5 set), re-anchored on the C3A r5 line; the driver-report marker is unchanged';
record.adaptations[NATIVE + 'SmartFinLocalSnapshot.kt'] = 'Phase 5B.2 probe hooks (r5 set); C3A removed the database literal (source resolved by SmartFinDatabaseLocation)';
record.adaptations[NATIVE + 'SmartFinSubscriptionRemindersModule.kt'] = 'Phase 5D recovery deferral and 5B.2 connection probe (r5 set); C3A removed the database literal (resolved by SmartFinDatabaseLocation)';

// ─── Copy r5 (sources only) ──────────────────────────────────────────────────
const attestedAt = fs.statSync(path.join(base, 'source-fingerprints.json')).mtimeMs;
const excluded = new Set(['node_modules', 'build', '.gradle', '.cxx', '.git', '.codex', '.claude', '.agents', 'docs']);
const lateFiles = [];
fs.cpSync(base, workspace, {recursive: true, filter(file) {
  const parts = path.relative(base, file).split(path.sep);
  const keep = !parts.some(part => excluded.has(part)) && !/\.(?:db|sqlite|sqlite3)(?:-|$)|\.jks$/i.test(file);
  if (keep) {
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.mtimeMs > attestedAt + 1000) lateFiles.push(path.relative(base, file).split(path.sep).join('/'));
  }
  return keep;
}});
if (lateFiles.length) throw Error('Files written after the r5 attestation were copied; remove ' + workspace + ' and review: ' + lateFiles.join(', '));
// Direct junction to the main checkout's node_modules (Metro does not follow a junction to a junction).
fs.symlinkSync(path.join(repository, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');

for (const [file, text] of Object.entries(refreshed)) fs.writeFileSync(path.join(workspace, file), text);

// ─── C3A probes, dispatcher and registration (synthetic only) ────────────────
const probeKt = fs.readFileSync(path.join(tools, 'scripts/c3a/PhaseC3AProbe.kt'));
const harnessJs = fs.readFileSync(path.join(tools, 'scripts/c3a/phaseC3AHarness.js'));
if (/jest\.|smartfin\.db"\)\.delete|com\.smartfin\/databases\/smartfin\.db"\)\.delete/.test(probeKt.toString() + harnessJs.toString())) throw Error('Forbidden probe content');
fs.writeFileSync(path.join(workspace, NATIVE + 'PhaseC3AProbe.kt'), probeKt);
fs.writeFileSync(path.join(workspace, 'phaseC3AHarness.js'), harnessJs);
record.hashes[NATIVE + 'PhaseC3AProbe.kt'] = sha(probeKt);
record.hashes['phaseC3AHarness.js'] = sha(harnessJs);
record.adaptations[NATIVE + 'PhaseC3AProbe.kt'] = 'C3A instrumental probes (synthetic package files only)';
record.adaptations['phaseC3AHarness.js'] = 'C3A campaigns on the real production resolver and driver';
record.harnessSources = {[path.join(tools, 'scripts/c3a/PhaseC3AProbe.kt').split(path.sep).join('/')]: sha(probeKt),
  [path.join(tools, 'scripts/c3a/phaseC3AHarness.js').split(path.sep).join('/')]: sha(harnessJs)};
const edit = (file, from, to) => {
  const text = read(workspace, file).toString();
  if (text.split(from).length !== 2) throw Error('Anchor not unique in ' + file);
  const next = text.replace(from, () => to);
  fs.writeFileSync(path.join(workspace, file), next);
  record.hashes[file] = sha(next);
};
// ─── C3A r2: SmartFin driver patch on the synthetic vendor copy (same function postinstall applies) ─────────
const installedDriver = 'node_modules/react-native-sqlite-storage/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
if (sha(read(workspace, DRIVER)) !== sha(read(checkout, installedDriver))) throw Error('Vendor driver differs from the installed driver');
const {patchSQLiteOpenExisting} = require(path.join(checkout, 'scripts/sqliteAndroidOpenExistingPatch.js'));
const patchedDriver = patchSQLiteOpenExisting(read(workspace, DRIVER).toString());
if (!patchedDriver.includes('SmartFin: registered database missing; not created') || patchSQLiteOpenExisting(patchedDriver) !== patchedDriver)
  throw Error('Driver patch not applied');
fs.writeFileSync(path.join(workspace, DRIVER), patchedDriver);
record.hashes[DRIVER] = sha(patchedDriver);
record.adaptations[DRIVER] = 'C3A r2 SmartFin driver patch (scripts/sqliteAndroidOpenExistingPatch.js, applied by postinstall in production): open existing without CREATE, never delete a corrupt database';
record.productionScripts = Object.fromEntries(['scripts/sqliteAndroidOpenExistingPatch.js', 'scripts/patchReactNativeSqliteStorage.js',
  'scripts/sqliteAndroidRecoveryPatch.js'].map(name => [name, sha(read(checkout, name))]));
edit('Harness.jsx', "import {runPhase1A4B} from './phase1a4bHarness';\n", "import {runPhaseC3A} from './phaseC3AHarness';\nimport {runPhase1A4B} from './phase1a4bHarness';\n");
edit('Harness.jsx', "  if(campaign.startsWith('phase1a4b-'))", "  if(campaign.startsWith('phasec3a-')) { await runPhaseC3A(campaign,{owned,seed,record,control,backup}); return; }\n  if(campaign.startsWith('phase1a4b-'))");
record.adaptations['Harness.jsx'] = 'C3A dispatcher (phasec3a-) added; 1a.4B and earlier campaigns retained';
edit(NATIVE + 'MainApplication.kt', 'add(Phase5B2Package())', 'add(Phase5B2Package());add(PhaseC3APackage())');
// C3A r4: process nonce created in Application.onCreate (synthetic MainApplication only), before React Native loads.
edit(NATIVE + 'MainApplication.kt', 'override fun onCreate(){super.onCreate();loadReactNative(this)}',
  'override fun onCreate(){super.onCreate();PhaseC3AProcess.onApplicationCreate();loadReactNative(this)}');
// C3A r4: harness-only legacy builder (no resolver), imports rewritten for the workspace root exactly like the other probes.
const legacySource = fs.readFileSync(path.join(tools, 'scripts/c3a/phaseC3ALegacyR4.ts')).toString();
const legacyText = legacySource.replaceAll("'../../src/", "'./src/").replace("'../phase1a4b/probes'", "'./phase1a4bProbes'");
if (/resolveSmartFinDatabase|openSmartFinDatabase\(|SmartFinDatabaseLocation/.test(legacyText.replace(/^\/\/.*$/gm, ''))) throw Error('Legacy builder must not use the resolver');
if (legacyText.includes("'../")) throw Error('Unrewritten import in the legacy builder');
fs.writeFileSync(path.join(workspace, LEGACY_HARNESS), legacyText);
record.hashes[LEGACY_HARNESS] = sha(legacyText);
record.adaptations[LEGACY_HARNESS] = 'C3A r4 harness: pre-C3A installation built through the driver without the resolver (imports relocated only)';
record.harnessSources[path.join(tools, 'scripts/c3a/phaseC3ALegacyR4.ts').split(path.sep).join('/')] = sha(legacySource);
record.adaptations[NATIVE + 'MainApplication.kt'] = 'Synthetic packages: Phase5B2Package and PhaseC3APackage';

// ─── Checks ──────────────────────────────────────────────────────────────────
const changed = Object.keys(record.hashes).filter(name => record.hashes[name] !== r5Hashes[name]).sort();
const expectedChanged = [...C3A_CHANGED, ...C3A_NEW, NATIVE + 'PhaseC3AProbe.kt', 'phaseC3AHarness.js', 'Harness.jsx', NATIVE + 'MainApplication.kt', DRIVER, LEGACY_HARNESS]
  .filter(name => name !== 'src/database/sqliteDatabase.ts' || refreshed[name] !== undefined).sort();
if (JSON.stringify(changed) !== JSON.stringify(expectedChanged)) throw Error('Unexpected changed set: ' + changed.join(', '));
for (const [name, hash] of Object.entries(record.hashes)) if (sha(read(workspace, name)) !== hash) throw Error('Workspace differs from attestation: ' + name);
const stillMismatched = Object.entries(record.originalHashes).filter(([name, hash]) => sha(read(checkout, name)) !== hash);
if (stillMismatched.length) throw Error('Checkout differs from attestation: ' + stillMismatched.map(([name]) => name).join(', '));
// Reverse proof: removing the adaptations from each refreshed file gives back the C3A source byte for byte.
for (const file of [...C3A_CHANGED, locationTs, locationKt]) {
  let text = refreshed[file];
  const pairs = file === locationTs ? [["export const LEGACY_DATABASE_FILE = 'smartfin.db';", "export const LEGACY_DATABASE_FILE = 'phase5b2_synthetic.db';"],
    ['const DATABASE_FILE = /^(smartfin\\.db|smartfin-', 'const DATABASE_FILE = /^(phase5b2_synthetic\\.db|smartfin-']] : (APPLY_OVERRIDE[file] ?? ADAPTATIONS[file] ?? []);
  if (file.endsWith('.kt')) text = text.split(NAME[1]).join(NAME[0]);
  for (const [from, to] of [...pairs].reverse()) text = text.replace(to, () => from);
  if (text !== read(checkout, file).toString()) throw Error('Reverse proof failed for ' + file);
}
const nativeMain = walk(workspace, NATIVE.slice(0, -1));
const productionLiterals = nativeMain.filter(file => read(workspace, file).toString().includes('"smartfin.db"'));
if (JSON.stringify(productionLiterals) !== JSON.stringify([NATIVE + 'Phase5B2Package.kt', NATIVE + 'PhaseC3AProbe.kt'])) throw Error('Production database name in synthetic code: ' + productionLiterals);
if (!read(workspace, NATIVE + 'Phase5B2Package.kt').toString().includes('check(!context.getDatabasePath("smartfin.db").exists())')) throw Error('Isolation guard missing');
if (!read(workspace, 'android/app/build.gradle').toString().includes(`applicationId "${PACKAGE}"`)) throw Error('Synthetic applicationId missing');
if (!read(workspace, 'src/modules/settings/services/backupPublicationPolicy.ts').toString().includes('BACKUP_PUBLICATION_UI_ENABLED = false;')) throw Error('Publication enabled');
for (const file of walk(workspace, 'src/database').filter(name => /migration|Schema|schema/i.test(name)))
  if (file in record.hashes && file in record.originalHashes && record.hashes[file] !== record.originalHashes[file] && file !== 'src/database/sqliteSchema.ts')
    throw Error('Migration or schema adapted: ' + file);
if (!read(workspace, 'src/database/sqliteDatabase.ts').toString().includes('const resolution = await resolveSmartFinDatabase(owner);')) throw Error('C3A open path missing');
// C3A r2 corrections present in the synthetic sources.
const r2Checks = [
  ['src/database/sqliteDatabase.ts', '...(openExisting ? { smartfinOpenExisting: true } : {}),'],
  ['src/database/sqliteDatabase.ts', 'await verifyOpenedDatabase(owner, resolution.binding);'],
  ['src/database/sqliteDatabase.ts', 'catch (error) { await releaseDatabaseBinding(owner, resolution.binding); throw error; }'],
  [NATIVE + 'SmartFinDatabaseLocation.kt', 'if (version !is Int || version != FORMAT_VERSION)'],
  [NATIVE + 'SmartFinDatabaseLocation.kt', 'fun verifyOpenedForJs('],
  [NATIVE + 'SmartFinDatabaseLocation.kt', 'inspect(legacy)?.let { throw Unavailable(it, false, true) }'],
  [NATIVE + 'SmartFinDatabaseLifecycleModule.kt', '@ReactMethod fun verifyOpenedDatabase('],
  [DRIVER, 'throw new Exception("SmartFin: registered database missing; not created");'],
];
for (const [file, text] of r2Checks) if (!read(workspace, file).toString().includes(text)) throw Error('C3A r2 correction missing in ' + file + ': ' + text);
// C3A r5 (D-5) corrections present in the synthetic sources; the driver text is never interpreted any more.
const r5Checks = [
  ['src/database/sqliteDatabase.ts', 'throw new DriverOpenRefused(await classifyOpenFailure(owner, resolution));'],
  ['src/database/sqliteDatabase.ts', "await sqliteLifecycleReceipt(assertSmartFinStructure(owned), 'structure verification');"],
  ['src/database/databaseLocation.ts', 'export async function classifyOpenFailure('],
  [NATIVE + 'SmartFinDatabaseLocation.kt', 'fun classifyOpenFailureForJs('],
  [NATIVE + 'SmartFinDatabaseLocation.kt', 'const val MAX_OPEN_ATTEMPTS = 8'],
  [NATIVE + 'SmartFinDatabaseLifecycleModule.kt', '@ReactMethod fun classifyOpenFailure('],
  [PROBE, '@ReactMethod fun classificationMatrix('],
];
for (const [file, text] of r5Checks) if (!read(workspace, file).toString().includes(text)) throw Error('C3A r5 correction missing in ' + file + ': ' + text);
if (read(workspace, 'src/database/sqliteDatabase.ts').toString().includes('registered database missing')) throw Error('Driver text still interpreted');
// C3A r5: the driver compiled into the APK is the audited one (fidelity table): JS layer unchanged, Java = upstream + C3A patch.
const fidelity = JSON.parse(read(checkout, '__tests__/helpers/c3a/driverFidelity.json'));
for (const file of ['package.json', 'sqlite.js', 'lib/sqlite.core.js'])
  if (sha(read(workspace, 'vendor/sqlite/' + file)) !== fidelity.files[file]) throw Error('Vendor driver differs from the fidelity table: ' + file);
if (record.hashes[DRIVER] !== fidelity.patchedSQLitePluginJava) throw Error('Patched SQLitePlugin.java differs from the fidelity table');
record.driverFidelity = {table: sha(read(checkout, '__tests__/helpers/c3a/driverFidelity.json')), files: fidelity.files, patchedSQLitePluginJava: fidelity.patchedSQLitePluginJava};
// C3A r4 harness invariants (kept in r5).
if (!read(workspace, PROBE).toString().includes('object PhaseC3AProcess')) throw Error('r4 process nonce missing');
if (!read(workspace, NATIVE + 'MainApplication.kt').toString().includes('PhaseC3AProcess.onApplicationCreate();loadReactNative(this)')) throw Error('onCreate nonce missing');
// C3A r5: every attested file equals the audited C3A r4 attestation except the D-5 production files and the two harness files.
const r4Attestation = read(C3A_R4.workspace, 'source-fingerprints.json');
if (sha(r4Attestation) !== C3A_R4.attestationSha256) throw Error('C3A r4 attestation changed');
const r4Record = JSON.parse(r4Attestation);
const differences = [...new Set([...Object.keys(r4Record.hashes), ...Object.keys(record.hashes)])]
  .filter(name => r4Record.hashes[name] !== record.hashes[name]).sort();
if (JSON.stringify(differences) !== JSON.stringify([...D5_PRODUCTION, PROBE, 'phaseC3AHarness.js'].sort())) throw Error('Attested files differ from C3A r4 beyond D-5: ' + differences.join(', '));
const sourceDifferences = [...new Set([...Object.keys(r4Record.originalHashes), ...Object.keys(record.originalHashes)])]
  .filter(name => r4Record.originalHashes[name] !== record.originalHashes[name]).sort();
if (JSON.stringify(sourceDifferences) !== JSON.stringify([...D5_PRODUCTION].sort())) throw Error('Checkout sources differ from C3A r4 beyond D-5: ' + sourceDifferences.join(', '));
record.r5DifferencesFromR4 = differences;
record.r5SourceDifferencesFromR4 = sourceDifferences;
// Production tree hash (every attested checkout source except tests, docs and harness scripts): r4 with only the D-5 files changed.
const productionTree = rec => sha(Object.keys(rec.originalHashes).filter(name => /^(src|android)\//.test(name) || name.startsWith('node_modules/'))
  .sort().map(name => name + ':' + rec.originalHashes[name]).join('\n'));
record.productionTreeSha256 = productionTree(record);
record.c3aR4ProductionTreeSha256 = productionTree(r4Record);
if (record.productionTreeSha256 === record.c3aR4ProductionTreeSha256) throw Error('D-5 production change missing');
record.sourceBase = {commit: BASE, checkout, note: 'worktree HEAD (owner merge of main at 2026-11-07 23:30); production identical to 0f566ee'};

record.workspace = workspace;
record.phase = 'C3A r5';
record.c3aR2Superseded = C3A_R2;
record.c3aR3Superseded = C3A_R3;
record.c3aR4Superseded = C3A_R4;
record.c3aR1Superseded = C3A_R1;
record.r5 = {attestationSha256: R5_ATTESTATION, apkSha256: R5_APK, workspace: base};
const encoded = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded);
fs.writeFileSync(path.join(workspace, 'android/app/src/main/assets/phase5b2-source-fingerprints.json'), encoded);
console.log(JSON.stringify({workspace, packageId: record.packageId, phase: record.phase, attestedFiles: Object.keys(record.hashes).length,
  checkoutSources: Object.keys(record.originalHashes).length, changedFromR5: changed, attestationSha256: sha(encoded), apkBuilt: false}, null, 1));
