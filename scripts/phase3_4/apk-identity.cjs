'use strict';
// Fase 3, stage 3.4 close: after the authorized build and before any install, records the synthetic APK identity and
// checks that the build carries no compiled Gemini key (D-G3 = A removed react-native-config). Reads files only.
// It prints BuildConfig field NAMES only, never values. The runner refuses an APK or attestation that differs.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
// `debuggable`: the run-as build of prepare-android.cjs debuggable, recorded separately.
const debuggable = process.argv[2] === 'debuggable';
const workspace = debuggable ? 'C:/sf-3-4-20261220-dbg' : 'C:/sf-3-4-20261220-a2';
const phase = debuggable ? '3.4-debuggable' : '3.4';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
if (process.argv.length !== 2 && !(process.argv.length === 3 && debuggable)) throw Error('Only the argument debuggable is authorized');
const output = path.join(root, `docs/validacion-fase3-4/authorization/apk-identity${debuggable ? '-debuggable' : ''}.json`);
if (fs.existsSync(output)) throw Error('APK identity already recorded; do not overwrite');
const apk = path.join(workspace, 'android/app/build/outputs/apk/release/app-release.apk');
const attestation = path.join(workspace, 'source-fingerprints.json');
const record = JSON.parse(fs.readFileSync(attestation, 'utf8'));
if (record.packageId !== 'com.smartfin.snapshot5b2.tests' || record.workspace !== workspace || record.phase !== phase) throw Error('Not the ' + phase + ' attestation');
for (const [file, hash] of Object.entries(record.hashes)) {
  if (sha(path.join(workspace, file)) !== hash) throw Error('Prepared source changed after preparation: ' + file);
}
if (fs.readFileSync(path.join(workspace, 'android/app/src/main/assets/phase34-source-fingerprints.json'), 'utf8') !== fs.readFileSync(attestation, 'utf8')) {
  throw Error('Embedded attestation differs');
}

const buildConfig = path.join(workspace, 'android/app/build/generated/source/buildConfig/release/com/smartfin/BuildConfig.java');
const fields = [...fs.readFileSync(buildConfig, 'utf8').matchAll(/public static final \S+ (\w+)\s*=/g)].map(m => m[1]);
if (fields.length === 0) throw Error('No BuildConfig fields parsed');
if (fields.some(name => /GEMINI|API_KEY/i.test(name))) throw Error('BuildConfig carries a Gemini/API key field');
const apkBytes = fs.readFileSync(apk);
// Inflates every APK entry (dex and bundle are usually deflated) from the zip central directory.
function entries(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw Error('Not a zip');
  const result = [];
  for (let at = zip.readUInt32LE(end + 16), n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28), extra = zip.readUInt16LE(at + 30), comment = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw Error('Unsupported zip method in ' + name);
    result.push({name, bytes: method === 8 ? require('node:zlib').inflateRawSync(raw) : raw});
    at += 46 + nameLength + extra + comment;
  }
  return result;
}
const content = entries(apkBytes);
if (!content.some(e => /^classes\d*\.dex$/.test(e.name)) || !content.some(e => e.name === 'assets/index.android.bundle')) throw Error('APK lacks dex or bundle');
// A compiled react-native-config key leaves a GEMINI_API_KEY field in native code/resources and the library's module
// in the bundle. The bundle is not searched for GEMINI_API_KEY: exported names such as GEMINI_API_KEY_MAX_LENGTH are legit.
const nativeParts = content.filter(e => e.name !== 'assets/index.android.bundle');
const bundle = content.find(e => e.name === 'assets/index.android.bundle');
const embedded = content.find(e => e.name === 'assets/phase34-source-fingerprints.json');
if (!embedded || !embedded.bytes.equals(fs.readFileSync(attestation))) throw Error('APK does not embed this attestation');
const leaks = [
  ...['GEMINI_API_KEY', 'lugg/RNCConfig', 'lugg/ReactNativeConfig'].filter(text => nativeParts.some(e => e.bytes.includes(Buffer.from(text)))),
  ...['react-native-config', 'RNCConfigModule'].filter(text => bundle.bytes.includes(Buffer.from(text))).map(text => 'bundle:' + text),
  // The shape of a real Gemini key, anywhere (only the count is reported, never the match).
  ...(content.some(e => /AIza[0-9A-Za-z_-]{35}/.test(e.bytes.toString('latin1'))) ? ['key-shaped value'] : []),
];

const identity = {
  phase, packageId: record.packageId, workspace, commit: record.commit,
  sha256: sha(apk), attestationSha256: sha(attestation), bytes: apkBytes.length,
  buildConfigFields: fields, compiledKeyMarkersInApk: leaks,
};
if (leaks.length) throw Error('APK still contains compiled-key markers: ' + leaks.join(', '));
fs.mkdirSync(path.dirname(output), {recursive: true});
fs.writeFileSync(output, JSON.stringify(identity, null, 2) + '\n');
console.log(`APK ${identity.sha256} (${identity.bytes} bytes); BuildConfig fields: ${fields.join(', ')}`);
