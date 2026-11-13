// C3A r8 run pre-flight (read-only): APK, attestation, sources, harness + adoption rules, driver, DEX vs r7, guards,
// inventory, runners, manifest, evidence destinations, restore-pending guard. Derived from preflight-r7.cjs.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib'), cp = require('child_process');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const WS = 'C:/sf-c3a-r8-20261110', SRC = 'C:/sf-c3a-r8-src', W = 'C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2';
const R7WS = 'C:/sf-c3a-r7-20261108';
const EXPECT = {apk: '7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8', att: '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d', size: 33952868};
const out = {};
function entries(buffer) {
  let end = buffer.length - 22; while (buffer.readUInt32LE(end) !== 0x06054b50) end--;
  let off = buffer.readUInt32LE(end + 16); const count = buffer.readUInt16LE(end + 10); const m = new Map();
  for (let i = 0; i < count; i++) {
    const method = buffer.readUInt16LE(off + 10), size = buffer.readUInt32LE(off + 20), n = buffer.readUInt16LE(off + 28), x = buffer.readUInt16LE(off + 30), c = buffer.readUInt16LE(off + 32), local = buffer.readUInt32LE(off + 42);
    const name = buffer.toString('utf8', off + 46, off + 46 + n);
    m.set(name, () => { const s = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28); const d = buffer.subarray(s, s + size); return method === 0 ? Buffer.from(d) : zlib.inflateRawSync(d); });
    off += 46 + n + x + c;
  }
  return m;
}
const apkFile = WS + '/android/app/build/outputs/apk/release/app-release.apk';
const apk = fs.readFileSync(apkFile);
out.apk = {sha256: sha(apk), size: apk.length, ok: sha(apk) === EXPECT.apk && apk.length === EXPECT.size};
const att = fs.readFileSync(WS + '/source-fingerprints.json');
out.attestation = {sha256: sha(att), ok: sha(att) === EXPECT.att};
const zip = entries(apk);
out.embeddedAttestationIdentical = zip.get('assets/phase5b2-source-fingerprints.json')().equals(att);
out.assetAttestationIdentical = fs.readFileSync(WS + '/android/app/src/main/assets/phase5b2-source-fingerprints.json').equals(att);
const identity = JSON.parse(fs.readFileSync(W + '/docs/validacion-resolvedor-c3a-r8/authorization/apk-identity.json'));
out.identityFile = {ok: identity.sha256 === EXPECT.apk && identity.attestationSha256 === EXPECT.att && identity.sizeBytes === EXPECT.size &&
  identity.packageId === 'com.smartfin.snapshot5b2.tests' && identity.debuggable === false && identity.variant === 'release'};
const badging = cp.execFileSync(path.join(process.env.ANDROID_HOME, 'build-tools/36.0.0/aapt.exe'), ['dump', 'badging', apkFile]).toString();
out.package = {name: (badging.match(/package: name='([^']+)'/) || [])[1], debuggable: /application-debuggable/.test(badging), minSdk: (badging.match(/sdkVersion:'(\d+)'/) || [])[1]};
const record = JSON.parse(att);
const wsDrift = Object.entries(record.hashes).filter(([n, h]) => sha(fs.readFileSync(path.join(WS, n))) !== h).map(([n]) => n);
const srcDrift = Object.entries(record.originalHashes).filter(([n, h]) => sha(fs.readFileSync(path.join(SRC, n))) !== h).map(([n]) => n);
const harnessDrift = Object.entries(record.harnessSources).filter(([f, h]) => sha(fs.readFileSync(f)) !== h).map(([f]) => f);
out.workspace = {attested: Object.keys(record.hashes).length, drift: wsDrift, phase: record.phase, workspace: record.workspace};
out.sourceCheckout = {attested: Object.keys(record.originalHashes).length, drift: srcDrift, head: cp.execFileSync('git', ['-C', SRC, 'rev-parse', 'HEAD']).toString().trim()};
out.harnessSources = {files: Object.keys(record.harnessSources).length, drift: harnessDrift};
out.r8FilesConsistent = [['scripts/c3a/phaseC3AHarness.js', 'phaseC3AHarness.js'], ['scripts/c3a/phaseC3ADriverRuntime.js', 'phaseC3ADriverRuntime.js'],
  ['scripts/c3a/phaseC3AAdoptionR8.js', 'phaseC3AAdoptionR8.js']]
  .every(([s, w]) => fs.readFileSync(path.join(W, s)).equals(fs.readFileSync(path.join(SRC, s))) && fs.readFileSync(path.join(SRC, s)).equals(fs.readFileSync(path.join(WS, w))));
const r7Record = JSON.parse(fs.readFileSync(R7WS + '/source-fingerprints.json'));
out.productionIdenticalToR7 = JSON.stringify(record.originalHashes) === JSON.stringify(r7Record.originalHashes) && record.productionTreeSha256 === r7Record.productionTreeSha256;
out.attestedDifferencesFromR7 = [...new Set([...Object.keys(r7Record.hashes), ...Object.keys(record.hashes)])].filter(n => r7Record.hashes[n] !== record.hashes[n]).sort();
const r7Zip = entries(fs.readFileSync(R7WS + '/android/app/build/outputs/apk/release/app-release.apk'));
const dex = [...zip.keys()].filter(n => /^classes\d*\.dex$/.test(n));
out.dexIdenticalToR7 = dex.length > 0 && dex.every(n => r7Zip.has(n) && sha(zip.get(n)()) === sha(r7Zip.get(n)()));
const fid = JSON.parse(fs.readFileSync(SRC + '/__tests__/helpers/c3a/driverFidelity.json'));
out.driver = {patchedJava: sha(fs.readFileSync(WS + '/vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java')) === fid.patchedSQLitePluginJava,
  coreJs: sha(fs.readFileSync(WS + '/vendor/sqlite/lib/sqlite.core.js')) === fid.files['lib/sqlite.core.js'],
  sqliteJs: sha(fs.readFileSync(WS + '/vendor/sqlite/sqlite.js')) === fid.files['sqlite.js'],
  fidelityRecordUnchanged: JSON.stringify(record.driverFidelity) === JSON.stringify(r7Record.driverFidelity)};
const bundle = zip.get('assets/index.android.bundle')();
out.hermes = {magic: bundle.subarray(0, 4).toString('hex'),
  r8Strings: ['native-early', 'No trace of the native opener that adopted before JavaScript', 'JS executed a second adoption after the native one',
    'The early native opener changed the database bytes', 'A native recovery overlapped the JS adoption window: the adoption cannot be attributed',
    ' | diagnostic ', 'phasec3a-driver-open-corrupt', 'Campaign process is not fresh: '].map(s => [s, bundle.includes(Buffer.from(s))]),
  r7AssertionAbsent: !bundle.includes(Buffer.from('Resolver metadata appeared before adoption'))};
const sources = JSON.parse(fs.readFileSync(WS + '/android/app/build/generated/sourcemaps/react/release/index.android.bundle.map', 'utf8')).sources;
out.sharedDriver = {bundledSqliteCore: sources.filter(s => /sqlite\.core\.js$/.test(s)), bundledAdoptionRules: sources.filter(s => /phaseC3AAdoptionR8\.js$/.test(s)),
  harnessSubpathRequire: /react-native-sqlite-storage\//.test(fs.readFileSync(WS + '/phaseC3AHarness.js', 'utf8'))};
// Restore-pending guard: every resolver entry point refuses with RESTORE_PENDING (production Kotlin, identical to r7).
const location = fs.readFileSync(WS + '/android/app/src/main/java/com/smartfin/SmartFinDatabaseLocation.kt', 'utf8');
out.restorePendingGuard = {resolve: /fun resolve\(context: Context, policy: Policy\): Active = synchronized\(lock\) \{\s*\/\/[^\n]*\n\s*if \(journalFile\(context\)\.exists\(\)\) throw Unavailable\("RESTORE_PENDING", true, true\)/.test(location),
  occurrences: (location.match(/journalFile\(context\)\.exists\(\)\) (throw|return) Unavailable\("RESTORE_PENDING"/g) || []).length,
  identicalToR7: location === fs.readFileSync(R7WS + '/android/app/src/main/java/com/smartfin/SmartFinDatabaseLocation.kt', 'utf8')};
out.worktreeGuardsUnmodified = cp.execFileSync('git', ['-C', W, 'status', '--porcelain', '--', '.claude', '.agents', '.codex', 'AGENTS.md', 'CLAUDE.md']).toString().trim() === '';
out.backupPublicationDisabled = fs.readFileSync(WS + '/src/modules/settings/services/backupPublicationPolicy.ts', 'utf8').includes('BACKUP_PUBLICATION_UI_ENABLED = false;');
const inv = JSON.parse(fs.readFileSync(W + '/docs/validacion-resolvedor-c3a-r8/authorization/inputs.sha256.json'));
out.inventory = {phase: inv.phase, entries: Object.keys(inv.sources).length, changed: Object.entries(inv.sources).filter(([n, h]) => !fs.existsSync(path.join(SRC, n)) || sha(fs.readFileSync(path.join(SRC, n))) !== h).map(([n]) => n),
  classification: inv.r8Classification};
const tools = JSON.parse(fs.readFileSync(W + '/docs/validacion-resolvedor-c3a-r8/authorization/tools.sha256.json'));
const RUNNERS = {...tools, 'verify-twostage-r4.cjs': 'b01a266de0b4795b3c09c9ea76cf087893f78303e3398980e601b9c5c767876d'};
out.runners = Object.entries(RUNNERS).map(([f, h]) => {
  const b = fs.readFileSync(path.join(W, 'scripts/c3a', f)); const code = b.toString().split('\n').filter(l => !/^\s*(#|\/\/)/.test(l)).join('\n');
  return {file: f, pinned: sha(b) === h, olderPathsInCode: f !== 'prepare-android-c3a-r8.cjs' && /sf-c3a-r[1-7]-|validacion-resolvedor-c3a-r[1-7]\/android|c3a-r[1-7]\.ps1/.test(code),
    sameInLfTree: b.equals(fs.readFileSync(path.join(SRC, 'scripts/c3a', f)))};
});
const manifest = JSON.parse(fs.readFileSync(W + '/docs/validacion-resolvedor-c3a-r8/authorization/campaign-manifest.json'));
const runAll = fs.readFileSync(W + '/scripts/c3a/run-all-c3a-r8.ps1', 'utf8');
const lists = [...runAll.matchAll(/foreach\(\$(?:campaign|pair) in @\(([^)]*)\)\)/g)].map(m => m[1].match(/'[^']+'/g).map(s => s.slice(1, -1)));
const PAIRS = {adopt: ['phasec3a-js-adopt-stage', 'phasec3a-js-adopt-verify'], 'adopt-wal': ['phasec3a-js-adopt-wal-stage', 'phasec3a-js-adopt-wal-verify'],
  'same-process': ['phasec3a-js-adopt-same-process', 'phasec3a-js-adopt-same-process-restart']};
const order = lists.flat().flatMap(i => PAIRS[i] || [i]);
const ck = require(W + '/scripts/c3a/check-coverage-c3a-r8.cjs');
out.manifest = {perDevice: manifest.perDevice, runAllEqualsManifest: JSON.stringify(order) === JSON.stringify([...manifest.c3a, ...manifest.regressions].map(c => c.campaign)),
  verifierEqualsManifest: JSON.stringify(Object.keys(ck.C3A_RECORDS).sort()) === JSON.stringify(manifest.c3a.map(c => c.campaign).sort()) &&
    JSON.stringify(Object.keys(ck.CASES).sort()) === JSON.stringify(manifest.regressions.map(c => c.campaign).sort())};
const runner = fs.readFileSync(W + '/scripts/c3a/run-android-c3a-r8.ps1', 'utf8');
out.evidence = {r8AndroidExists: fs.existsSync(W + '/docs/validacion-resolvedor-c3a-r8/android'),
  runnerOutputPinnedToR8: runner.includes('docs/validacion-resolvedor-c3a-r8/android/api$expectedApi/$Campaign"){throw \'Output path must be exact\'}'),
  runnerNeverWritesR7: !/validacion-resolvedor-c3a-r7/.test(runner.split('\n').filter(l => !l.startsWith('#')).join('\n')),
  twoStageOutputR8: fs.readFileSync(W + '/scripts/c3a/run-c3a-twostage-r8.ps1', 'utf8').includes('docs/validacion-resolvedor-c3a-r8/android/api$Api"'),
  coverageWritesNoOverwrite: fs.readFileSync(W + '/scripts/c3a/check-coverage-c3a-r8.cjs', 'utf8').includes("{flag: 'wx'}")};
out.git = {head: cp.execFileSync('git', ['-C', W, 'rev-parse', 'HEAD']).toString().trim(), main: cp.execFileSync('git', ['-C', W, 'rev-parse', 'main']).toString().trim(),
  stash: cp.execFileSync('git', ['-C', W, 'stash', 'list', '--format=%H %gs']).toString().trim()};
out.allOk = out.apk.ok && out.attestation.ok && out.embeddedAttestationIdentical && out.assetAttestationIdentical && out.identityFile.ok &&
  out.package.name === 'com.smartfin.snapshot5b2.tests' && !out.package.debuggable && out.package.minSdk === '24' && !wsDrift.length && !srcDrift.length &&
  !harnessDrift.length && out.r8FilesConsistent && out.productionIdenticalToR7 &&
  JSON.stringify(out.attestedDifferencesFromR7) === '["phaseC3AAdoptionR8.js","phaseC3AHarness.js"]' &&
  out.dexIdenticalToR7 && Object.values(out.driver).every(Boolean) && out.hermes.magic === 'c61fbc03' && out.hermes.r8Strings.every(([, v]) => v) && out.hermes.r7AssertionAbsent &&
  out.sharedDriver.bundledSqliteCore.length === 1 && out.sharedDriver.bundledAdoptionRules.length === 1 && !out.sharedDriver.harnessSubpathRequire &&
  out.restorePendingGuard.resolve && out.restorePendingGuard.occurrences === 4 && out.restorePendingGuard.identicalToR7 &&
  out.worktreeGuardsUnmodified && out.backupPublicationDisabled && out.inventory.phase === 'C3A r8' && !out.inventory.changed.length &&
  Object.values(out.inventory.classification).every(list => list.length === 0) &&
  out.runners.every(r => r.pinned && !r.olderPathsInCode && r.sameInLfTree) && out.manifest.runAllEqualsManifest &&
  out.manifest.verifierEqualsManifest && out.manifest.perDevice.totalCampaigns === 61 && !out.evidence.r8AndroidExists && out.evidence.runnerOutputPinnedToR8 &&
  out.evidence.runnerNeverWritesR7 && out.evidence.twoStageOutputR8 && out.evidence.coverageWritesNoOverwrite &&
  out.sourceCheckout.head.startsWith('fc0c114') && out.git.head.startsWith('fc0c114') && out.git.main.startsWith('f955392');
console.log(JSON.stringify(out, null, 1));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n', {flag: 'wx'});
