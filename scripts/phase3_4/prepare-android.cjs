'use strict';
// Fase 3, stage 3.4 close: prepares a NEW synthetic workspace for the Keystore campaign. Copies files only: no adb,
// installs, dependency changes or compilation here. Not derived from the 1a.4B preparer: this campaign has no SQL and
// no Node reference (the Keystore has no Node counterpart); its oracle is the expected values in the harness.
// - Copies only git-tracked files of a CLEAN checkout (so .env, keys, builds and databases are never copied), minus
//   docs/tests/agent configuration; node_modules is a junction to the checkout's installed tree.
// - Adaptations, each anchored exactly once: synthetic applicationId, a deep-link filter for the campaign name,
//   index.js renders scripts/phase3_4/KeystoreHarness.jsx instead of App.
// - Attempt 1 (C:/sf-3-4-20261220) failed in Metro before any APK existed; it is kept, not reused.
// - Writes the attestation (source-fingerprints.json) and embeds it as an APK asset.
// - `debuggable` (owner request of 2026-12-20): a second workspace whose release build is debuggable, so the host can
//   run-as on the preferences file, rendering scripts/phase3_4/StorageHarness.jsx. Release mode is unchanged.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const debuggable = process.argv[2] === 'debuggable';
const workspace = debuggable ? 'C:/sf-3-4-20261220-dbg' : 'C:/sf-3-4-20261220-a2';
const harness = debuggable ? 'StorageHarness.jsx' : 'KeystoreHarness.jsx';
const packageId = 'com.smartfin.snapshot5b2.tests';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
if (process.argv.length !== 2 && !(process.argv.length === 3 && debuggable)) throw Error('Only the argument debuggable is authorized');
if (fs.existsSync(workspace)) throw Error('Destination must be new; no overwrite or cleanup');
if (git('status', '--porcelain').trim()) throw Error('Checkout must be clean (commit the campaign scripts first)');

const excluded = ['docs/', '__tests__/', '.claude/', '.agents/', '.codex/', '.github/', 'ios/'];
const files = git('ls-files', '-z').split('\0').filter(f => f && !excluded.some(prefix => f.startsWith(prefix)));
for (const file of files) {
  if (/\.(?:db|sqlite|sqlite3|jks|p12|pem|key)$|(^|\/)\.env/i.test(file)) throw Error('Unexpected sensitive file tracked: ' + file);
  const target = path.join(workspace, file);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.copyFileSync(path.join(root, file), target);
}
fs.symlinkSync(path.join(root, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');

const record = {phase: debuggable ? '3.4-debuggable' : '3.4', packageId, workspace, commit: git('rev-parse', 'HEAD').trim(), originalHashes: {}, hashes: {}, adaptations: {}};
function adapt(file, from, to, reason) {
  const original = fs.readFileSync(path.join(root, file), 'utf8');
  const text = record.adaptations[file] ? fs.readFileSync(path.join(workspace, file), 'utf8') : original;
  if (text.split(from).length !== 2) throw Error('Anchor not found exactly once in ' + file);
  record.originalHashes[file] = sha(original);
  fs.writeFileSync(path.join(workspace, file), text.replace(from, to));
  record.adaptations[file] = record.adaptations[file] ? record.adaptations[file] + '; ' + reason : reason;
}
adapt('android/app/build.gradle', 'applicationId "com.smartfin"', `applicationId "${packageId}"`, 'Synthetic package only');
if (debuggable) {
  adapt('android/app/build.gradle', '            minifyEnabled enableProguardInReleaseBuilds',
    '            debuggable true\n            minifyEnabled enableProguardInReleaseBuilds', 'Debuggable release build, for run-as only');
}
adapt('android/app/src/main/AndroidManifest.xml', '      </activity>',
  '        <intent-filter>\n            <action android:name="android.intent.action.VIEW" />\n            <category android:name="android.intent.category.DEFAULT" />\n            <data android:scheme="smartfin34" />\n        </intent-filter>\n      </activity>',
  'Deep link that carries the campaign name');
// Metro does not follow the node_modules junction out of the project root (as in scripts/androidAtomicityPhase1/prepare.js).
adapt('metro.config.js', 'const config = {};', `const config = {watchFolders: [${JSON.stringify(path.join(root, 'node_modules'))}]};`, 'Lets Metro see the shared node_modules');
adapt('index.js', 'import App from \'./App\';', `import App from './${harness.replace('.jsx', '')}';`, 'Renders the campaign harness instead of the app');
fs.copyFileSync(path.join(root, 'scripts/phase3_4', harness), path.join(workspace, harness));

// Pin the code under test and every adapted file, in the checkout and in the workspace.
for (const file of ['src/native/geminiApiKey.ts', 'android/app/src/main/java/com/smartfin/SmartFinSecretsModule.kt',
  'android/app/src/main/java/com/smartfin/SmartFinNativePackage.kt', 'scripts/phase3_4/' + harness]) {
  record.originalHashes[file] = sha(fs.readFileSync(path.join(root, file)));
}
for (const file of ['src/native/geminiApiKey.ts', 'android/app/src/main/java/com/smartfin/SmartFinSecretsModule.kt',
  'android/app/src/main/java/com/smartfin/SmartFinNativePackage.kt', harness, 'index.js',
  'android/app/build.gradle', 'android/app/src/main/AndroidManifest.xml', 'metro.config.js']) {
  record.hashes[file] = sha(fs.readFileSync(path.join(workspace, file)));
}
const report = JSON.stringify(record, null, 2);
fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), report);
const assets = path.join(workspace, 'android/app/src/main/assets');
fs.mkdirSync(assets, {recursive: true});
fs.writeFileSync(path.join(assets, 'phase34-source-fingerprints.json'), report);
console.log(`${workspace}: ${files.length} files, commit ${record.commit}`);
