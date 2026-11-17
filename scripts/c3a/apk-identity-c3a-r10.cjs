'use strict';
// C3A r10 (derived from apk-identity-c3a-r8.cjs): r8 workspace plus the corrected synthetic legacy builder
// (phaseC3ALegacyR4.ts keeps android_metadata during the synthetic cleanup). Rejects the C3A r8 and r9 APKs and
// attestations; production, driver and Kotlin identical to r8; the r9 diagnostic instrumentation must be absent.
// C3A r8 (derived from apk-identity-c3a-r7.cjs): harness-only change (two-process adoption: stage B accepts the adoption by
// JS or by an earlier, traced production native opener; rules in phaseC3AAdoptionR8.js); rejects the C3A r7 APK and
// attestation; production, driver and Kotlin (DEX) identical to r7.
// C3A r7 (derived from apk-identity-c3a-r6.cjs): harness-only change (phasec3a-driver-open-corrupt split into its own campaign
// process); rejects the C3A r6 APK and attestation; production, driver and the r6 driver runtime identical to r6.
// C3A r6 (derived from apk-identity-c3a-r5.cjs): harness-only change (driver promise runtime for the direct opens of
// phasec3a-driver-open-existing); rejects the C3A r5 APK and attestation; production and driver identical to r5.
// C3A r5 (derived from apk-identity-c3a-r4.cjs): D-5 code present, driver text no longer interpreted; rejects the C3A r4 APK.
// C3A r4 (derived from apk-identity-c3a-r3.cjs): also rejects the C3A r3 APK and attestation.
// C3A r2 (derived from apk-identity-c3a.cjs): corrected sources, driver patch and the r2 probes; rejects the C3A r1 APKs.
// C3A: identity of the synthetic APK after the authorized offline build. Reads files only: no adb, no install, no run.
// Verifies hash, size, package (aapt badging), release and non-debuggable, the embedded attestation (byte-identical to the
// workspace one), the C3A Kotlin classes in the dex files, the C3A JS code in the Hermes bundle, the synthetic database
// name and the absence of the production one in the resolver. Rejects every earlier APK and attestation.
// Writes docs/validacion-resolvedor-c3a-r10/authorization/apk-identity.json (refuses to overwrite).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const tools = path.resolve(__dirname, '../..');
const workspace = 'C:/sf-c3a-r10-20261115';
const apkPath = workspace + '/android/app/build/outputs/apk/release/app-release.apk';
const output = path.join(tools, 'docs/validacion-resolvedor-c3a-r10/authorization/apk-identity.json');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(output)) throw Error('APK identity already written; review it and delete it explicitly before regenerating');
const PREVIOUS_APKS = {
  'C3A r9': '5fc41fd2ab16d4a15813a2728f999a75646c8bc7df8716e5459a5e7afbe49054', 'C3A r8': '7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8',
  'C3A r7': 'a388eba66cc7723d3593b71f59b054f69e5e73b6f05c0a1962be7369b4244123',
  'C3A r6': 'eb2f02d1bbdc31bf5d46c6ae773c903950877aa8f2518571cec6277c8a043712',
  'C3A r5': '248ab0bfd03b6c7890cbc69e964e1dcae4ed9a1742c780484f54ce9edd6d31f1',
  'C3A r4': '694d77ad5acb72ab9edadfb376d025872491fad42bb733b3dc6020555b457e9d',
  'C3A r3': '8bf770c47c5c54de64332d8251a6585192f85f849e4237d1e5bee679699a9946',
  'C3A r2': 'e1f7345802264a6ccf9a1a165b6235dcfdcde2ea7f4b40a43c1b3cc87e88d357',
  'C3A r1': 'f67241b3d08c176afe75988167c67bee53db2a9be73e6e5a896948cea0fe3f22', 'C3A attempt 1': '4f6c9e6db6f8138ddad03789f4a85f2c2942f9d0acc348bbfd33683cb2b3bea8',
  r5: '33810542689a422099539b58fd4796f624a41172e41e175100d3371172368975', r4: 'aa720dd012d2b19b10fab7f4acb843d096f246dfe25e98531797974a0842dd11',
  r1: 'e65e614ab5689f240047df4f5e30c5fc5bcd52b1ee90f6fbaaaf8869a06621b7', '1a.4A r2': 'a3cba3a8',
};
const PREVIOUS_ATTESTATIONS = {'C3A r9': 'fc4c04424058f1548b0bffbad7b9b471a86b0b82fdb0fb71b7414d462aae364a', 'C3A r8': '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d', 'C3A r7': '4080b75c263498dc1187fe7820d4fdaf2ca45f61e314dd74556c73c193484cd0', 'C3A r6': '96ffbe916294fc276c9182f479540ae7960d4e7e5d24cc75cf4efac3cb8ceda4', 'C3A r5': 'f58996c98a0d49bc4153460e10c09fa803387fb7bd435cc9b22b63c407ad5d44', 'C3A r4': 'e2be08ef2501f88eb5b45c2a966f4b408447c3d86eb773d32ae12069bc7a27c8', 'C3A r3': '8b30565a3d73264db1e3474bade5b68618eea7abdf29c535a7df59aa405407e9', 'C3A r2': 'e57b06487b1adc0ff55a65e76900f130de8e3e575014f4276808b650d6a5501b', 'C3A r1': 'a31df936069600761f641ffd92eb218044b698cbd8ec53de31868abcdb36cc9b',
  'C3A attempt 1': '32f24d7570c4c5569500633b87bfa6244b538f941daa86df00d5d3581192b1e9', r5: '13268571c86f24f13a132b5090cafb37022924863a9bec2037535987950f543e',
  r4: '97e1a907b5a27442975938f70e4ce88b9f1be78cce7682f1f1c8f1d7cdb8831e', r1: '5cbf894058ec96319b88981dd9bf2433fd79d7456ef3fe7f802f48843b753f4c',
  '1a.4A r2': '286642b3'};

// Minimal ZIP reader (central directory; stored or deflated entries).
function entries(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw Error('Not a ZIP');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const result = new Map();
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw Error('Bad central directory');
    const method = buffer.readUInt16LE(offset + 10), size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28), extra = buffer.readUInt16LE(offset + 30), comment = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    result.set(name, () => {
      const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
      const data = buffer.subarray(start, start + size);
      return method === 0 ? data : zlib.inflateRawSync(data);
    });
    offset += 46 + nameLength + extra + comment;
  }
  return result;
}

const apk = fs.readFileSync(apkPath);
const apkSha = sha(apk);
for (const [label, hash] of Object.entries(PREVIOUS_APKS)) if (apkSha.startsWith(hash)) throw Error('Earlier APK reused: ' + label);
const attestation = fs.readFileSync(workspace + '/source-fingerprints.json');
const attestationSha = sha(attestation);
for (const [label, hash] of Object.entries(PREVIOUS_ATTESTATIONS)) if (attestationSha.startsWith(hash)) throw Error('Earlier attestation: ' + label);
const record = JSON.parse(attestation);
if (record.phase !== 'C3A r10' || record.packageId !== 'com.smartfin.snapshot5b2.tests' || record.workspace !== workspace) throw Error('Not the C3A attestation');
for (const [name, hash] of Object.entries(record.hashes)) if (sha(fs.readFileSync(path.join(workspace, name))) !== hash) throw Error('Workspace changed after attestation: ' + name);
const checkout = 'C:/sf-c3a-r10-src';
const drift = Object.entries(record.originalHashes).filter(([name, hash]) => sha(fs.readFileSync(path.join(checkout, name))) !== hash).map(([n]) => n);
if (drift.length) throw Error('Checkout changed after attestation: ' + drift.join(', '));
for (const [file, hash] of Object.entries(record.harnessSources)) if (sha(fs.readFileSync(file)) !== hash) throw Error('Harness source changed: ' + file);

const zip = entries(apk);
const embedded = zip.get('assets/phase5b2-source-fingerprints.json');
if (!embedded || !embedded().equals(attestation)) throw Error('APK does not embed the C3A attestation byte for byte');
const bundle = zip.get('assets/index.android.bundle')();
const hermes = bundle.subarray(0, 4).toString('hex');
if (hermes !== 'c61fbc03') throw Error('Bundle is not Hermes bytecode');
const dex = [...zip.keys()].filter(name => /^classes\d*\.dex$/.test(name)).map(name => zip.get(name)());
const inDex = text => dex.some(bytes => bytes.includes(Buffer.from(text)));
const classes = ['Lcom/smartfin/SmartFinDatabaseLocation;', 'Lcom/smartfin/SmartFinDatabaseLocation$Unavailable;',
  'Lcom/smartfin/SmartFinDatabaseLocation$Policy;', 'Lcom/smartfin/SmartFinDatabaseLocation$Active;', 'Lcom/smartfin/PhaseC3AControl;',
  'Lcom/smartfin/PhaseC3APackage;', 'Lcom/smartfin/SmartFinDatabaseLifecycleModule;', 'Lcom/smartfin/SmartFinSubscriptionWorker;'];
const missingClasses = classes.filter(name => !inDex(name));
const nativeStrings = ['resolveDatabase', 'confirmFreshInstall', 'releaseDatabaseBinding', 'smartfin-database-location.json',
  'smartfin-restore-journal.json', 'FILE_IDENTITY_MISMATCH', 'RESTORE_PENDING', 'POINTER_LOST', 'phase5b2_synthetic.db',
  'verifyOpenedDatabase', 'DATABASE_EMPTY', 'DATABASE_INVALID', 'SCHEMA_UNRECOGNIZED', 'GENERATION_CHANGED', 'verifyOpenedMatrix',
  'smartfinOpenExisting', 'SmartFin: registered database missing; not created',
  'metadataParseFailed', 'unparsedText', 'after-corrupt-valid-adoption-',
  'processIdentity', 'readHostEvidence', 'phasec3a-stage-marker.json', 'phasec3a-stageA.json', 'Lcom/smartfin/PhaseC3AProcess;',
  'classifyOpenFailure', 'attemptId', 'OPEN_ATTEMPT_UNKNOWN', 'DATABASE_OPEN_FAILED', 'DATABASE_ACCESS_DENIED', 'DATABASE_IO_ERROR',
  'classificationMatrix', 'race-delete', 'race-corrupt', 'Lcom/smartfin/SmartFinDatabaseLocation$OpenAttempt;'];
const missingNative = nativeStrings.filter(text => !inDex(text));
const bundleStrings = ['RESOLVER_UNAVAILABLE', 'GENERATION_INVALIDATED', 'SQLite connection belongs to an obsolete database generation',
  'phase5b2_synthetic.db', 'phasec3a-native', 'PhaseC3AControl', 'resolveDatabase', 'releaseDatabaseBinding',
  'verifyOpenedDatabase', 'smartfinOpenExisting', 'SCHEMA_UNRECOGNIZED', 'phasec3a-driver-open-existing',
  'classifyOpenFailure', 'attemptId', 'DriverOpenRefused', 'structure verification', 'registered-database-lost-between-resolution-and-open',
  'registered-database-corrupted-between-resolution-and-open-is-not-lost', 'driver-reports-only-generic-open-failure', 'classificationMatrix',
  'phasec3a-js-adopt-wal-verify', 'phasec3a-js-adopt-same-process-restart', 'legacy-installation-adopted-in-new-process', 'c3a-wal-1',
  // C3A r6: the harness's driver runtime (promise runtime for the direct opens, handed back afterwards).
  'Direct driver open outside the promise runtime', 'promise-runtime-present', 'enablePromise(false)', 'Driver runtime not handed back: ',
  'The probe left driver connections open: ',
  // C3A r7: the corrupted-file case of D-5 in its own campaign process.
  'phasec3a-driver-open-corrupt', 'Campaign process is not fresh: ', 'Native open state inherited: ', 'Synthetic package not clean: ',
  // C3A r8: the two accepted adoption scenarios of stage B (phaseC3AAdoptionR8.js bundled with the harness).
  'native-early', 'No trace of the native opener that adopted before JavaScript', 'JS executed a second adoption after the native one',
  'A native recovery overlapped the JS adoption window: the adoption cannot be attributed', 'The early native opener changed the database bytes',
  'Resolver metadata predates the stage B process (it appeared before or between the stages)', ' | diagnostic ',
  // C3A r10: the corrected synthetic legacy builder (phaseC3ALegacyR4.ts bundled with the harness).
  'c3a_preserve_android_metadata', 'android_metadata changed during the synthetic legacy build: ',
  'android_metadata was dropped during the synthetic legacy build', 'SELECT rowid AS rowid, * FROM android_metadata ORDER BY rowid'];
const missingBundle = bundleStrings.filter(text => !bundle.includes(Buffer.from(text)));
if (missingClasses.length || missingNative.length || missingBundle.length)
  throw Error('C3A code missing: ' + JSON.stringify({missingClasses, missingNative, missingBundle}));
// C3A r10: the r9 diagnostic instrumentation is not part of this artifact.
for (const text of ['Lcom/smartfin/PhaseC3APhysical;', 'phasec3a-physical-armed', 'withDatabase.afterOpen', 'physicalExperiment'])
  if (inDex(text)) throw Error('r9 diagnostic instrumentation present in the r10 DEX: ' + text);
for (const text of ['phasec3adiag-stage', 'phasec3adiag-verify']) if (bundle.includes(Buffer.from(text))) throw Error('r9 diagnostic campaign in the r10 bundle: ' + text);
// The resolver regex of the production build accepts 'smartfin\.db'; the synthetic one must not.
if (bundle.includes(Buffer.from('^(smartfin\\.db|smartfin-'))) throw Error('Production database name accepted by the synthetic resolver');
// C3A r5 (D-5): no JavaScript code interprets the native driver text any more.
if (bundle.includes(Buffer.from('registered database missing'))) throw Error('The bundle still interprets the driver text');

const aapt = path.join(process.env.ANDROID_HOME, 'build-tools/36.0.0/aapt.exe');
const badging = execFileSync(aapt, ['dump', 'badging', apkPath]).toString();
if (!/package: name='com\.smartfin\.snapshot5b2\.tests'/.test(badging) || /application-debuggable/.test(badging)) throw Error('APK isolation failed');
const sdk = {min: (badging.match(/sdkVersion:'(\d+)'/) || [])[1], target: (badging.match(/targetSdkVersion:'(\d+)'/) || [])[1]};
if (sdk.min !== '24') throw Error('minSdk is not 24');

fs.mkdirSync(path.dirname(output), {recursive: true});
const identity = {packageId: 'com.smartfin.snapshot5b2.tests', path: apkPath, sha256: apkSha, sizeBytes: apk.length,
  builtAt: fs.statSync(apkPath).mtime.toISOString(), variant: 'release', debuggable: false, minSdk: sdk.min, targetSdk: sdk.target,
  attestationSha256: attestationSha, embeddedAttestationIdentical: true, hermesMagic: hermes, dexFiles: dex.length,
  c3aClassesPresent: classes, c3aNativeStrings: nativeStrings, c3aBundleStrings: bundleStrings,
  purpose: 'C3A r10 (fixture-only: the synthetic legacy builder keeps android_metadata during the synthetic cleanup; production, driver and Kotlin identical to r8; strict r8 assertions unchanged): synthetic artifact for the later API 24/35 instrumental validation (not installed)',
  productionScripts: record.productionScripts, c3aR1Superseded: record.c3aR1Superseded, c3aR2Superseded: record.c3aR2Superseded,
  c3aR3Superseded: record.c3aR3Superseded, c3aR4Superseded: record.c3aR4Superseded, r5DifferencesFromR4: record.r5DifferencesFromR4,
  r5SourceDifferencesFromR4: record.r5SourceDifferencesFromR4, productionTreeSha256: record.productionTreeSha256,
  c3aR4ProductionTreeSha256: record.c3aR4ProductionTreeSha256, sourceBase: record.sourceBase, driverFidelity: record.driverFidelity,
  productionSources: Object.keys(record.originalHashes).length, attestedFiles: Object.keys(record.hashes).length,
  base: record.r5, harnessSources: record.harnessSources, c3aR5Superseded: record.c3aR5Superseded,
  r6DifferencesFromR5: record.r6DifferencesFromR5, r6TreeDifferencesFromR5: record.r6TreeDifferencesFromR5,
  c3aR6Superseded: record.c3aR6Superseded, r7DifferencesFromR6: record.r7DifferencesFromR6, r7TreeDifferencesFromR6: record.r7TreeDifferencesFromR6,
  c3aR7Superseded: record.c3aR7Superseded, r8DifferencesFromR7: record.r8DifferencesFromR7, r8TreeDifferencesFromR7: record.r8TreeDifferencesFromR7,
  c3aR8Superseded: record.c3aR8Superseded, c3aR9Superseded: record.c3aR9Superseded, r10DifferencesFromR8: record.r10DifferencesFromR8,
  r10TreeDifferencesFromR8: record.r10TreeDifferencesFromR8,
  buildCommand: "./gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'",
  buildCwd: workspace + '/android', installed: false};
fs.writeFileSync(output, JSON.stringify(identity, null, 2) + '\n');
console.log(JSON.stringify(identity, null, 1));
