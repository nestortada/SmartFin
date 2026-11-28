'use strict';
// Attempt 7 (from ../attempt6/apk-identity-integrity-r1-attempt6.cjs): attempt 7 workspace and record; also refuses the attempt 6 APK
// and attestation. Records SHA-256 and size of the APK built (after authorization) from C:/sf-integrity-r1h-20261128, the attestation
// hash, and the attestation embedded in the APK. Never overwrites an existing identity record.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const workspace = 'C:/sf-integrity-r1h-20261128';
const out = path.resolve(__dirname, '../../../../docs/validacion-integridad-migraciones/android/attempt7/authorization/apk-identity.json');
const FORBIDDEN = {apk: ['0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a', '01bccf91', '087fede1', '0eb99966650be89eb417fef114a327508c3ac0bf5ae76ecd93eeab31c3c9d518', '2f9dc39bbbd21abc9608108565aa402dab7d0922cbcdca1c2989f76a47f308b9', 'c7913e8f97fd9ebbd8470b0fbefdcb3a7ef9e16df7f82934f8b1612e2eb10a9e', '4fc2b69e90115d25ea6a717b6b91c75cece40dd20d2c822c7e0c3f6b2f8cc341', 'a5cbf6ad1ca64e8e607fc490b8848576b5702ad4e7db6c3e376c239e48fe1f23', '6fe5f9045cbdb2b1e560cf132d9beb5b90893416fa752148b7708758b8d9557f'],
  attestation: ['1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe', 'd90237a2', '8ce46088', '276a3a984a58b888e40e6f099bb95cebf94c5b094508b80d43d0bd9d856fe362', 'de27dda775da847f2bf3ada3378ab7a82e777e535b6b7ede55abf68225e31778', 'f31d2527a9c0f17f3746df1ea926b631619f86bb33647e8b9fe6d1e04f929e53', 'c37d8939eed7fa887806fba1f3b4b864e0d908b3d1187989e784756d18bd9da3', '35424236aa9bb5b0fe5ac3d3a901436962cdadddd425ee21f3cb150101e18c60', '7409e3548660f0c6e843c2eec6323606c07d975ebabf31b031927a0c2778c87f']};
if (process.argv.length !== 2) throw Error('No arguments');
if (fs.existsSync(out)) throw Error('APK identity already recorded: ' + out);
const apkFile = path.join(workspace, 'android/app/build/outputs/apk/release/app-release.apk');
const apk = fs.readFileSync(apkFile);
const attestation = fs.readFileSync(path.join(workspace, 'source-fingerprints.json'));
const record = JSON.parse(attestation);
if (record.phase !== 'Integrity before migrations r1 attempt 7' || record.packageId !== 'com.smartfin.snapshot5b2.tests') throw Error('Not the integrity r1 attempt 7 attestation');
const apkSha = sha(apk), attestationSha = sha(attestation);
if (FORBIDDEN.apk.some(prefix => apkSha.startsWith(prefix)) || FORBIDDEN.attestation.some(prefix => attestationSha.startsWith(prefix)))
  throw Error('Historical APK or attestation');
// The APK must embed exactly this attestation (the runner checks it again before every campaign).
const asset = fs.readFileSync(path.join(workspace, 'android/app/src/main/assets/phase5b2-source-fingerprints.json'));
if (!asset.equals(attestation)) throw Error('Workspace asset is not the attestation');
const zip = apk.toString('latin1');
if (!zip.includes('assets/phase5b2-source-fingerprints.json')) throw Error('APK lacks the attestation asset');
fs.mkdirSync(path.dirname(out), {recursive: true});
const identity = {phase: record.phase, packageId: record.packageId, workspace, sha256: apkSha, size: apk.length, attestationSha256: attestationSha,
  apkModified: fs.statSync(apkFile).mtime.toISOString(), sourceBase: record.sourceBase, differencesFromAttempt6: record.attempt7DifferencesFromAttempt6,
  sourceDifferencesFromAttempt6: record.attempt7SourceDifferencesFromAttempt6, attempt6: record.integrityAttempt6Superseded, recordedAt: new Date().toISOString()};
fs.writeFileSync(out, JSON.stringify(identity, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(identity, null, 1));
