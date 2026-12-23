'use strict';
// Fase 3, stage 3.4 close: reads evidence only. Per device: both campaigns passed with exactly the expected cases,
// com.smartfin unchanged, the same pinned APK, and no synthetic key anywhere in the device logcat of either run.
// Storage campaigns (debuggable APK): the key is absent from smartfin_secrets.xml in clear and in Base64, the entry
// has the AES-GCM shape, and after corruption the entry is gone.
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '../..');
const base = path.join(root, 'docs/validacion-fase3-4');
const EXPECTED = {
  'keystore-main': ['module-present', 'initial-empty', 'bridge-rejects-invalid', 'native-rejects-invalid', 'save-trimmed-and-read',
    'overwrite', 'max-length', 'clear-twice', 'save-after-clear', 'prepare-restart'],
  'keystore-restart': ['restart-read', 'restart-clear'],
  'keystore-at-rest': ['store-synthetic-key'],
  'keystore-corrupt': ['corrupt-entry-is-no-key'],
};
// Must match scripts/phase3_4/KeystoreHarness.jsx.
const KEYS = ['synthetic34KeyA0000000000', 'synthetic34KeyB1111111111', 'synthetic34RestartKey2222', 'S'.repeat(256), 'synthetic34AtRestKey33333'];
const EMPTY_MAP_SHA256 = require('node:crypto').createHash('sha256')
  .update("<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map />").digest('hex');
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const identities = {release: JSON.parse(read(path.join(base, 'authorization/apk-identity.json'))),
  debuggable: JSON.parse(read(path.join(base, 'authorization/apk-identity-debuggable.json')))};
const apis = process.argv.slice(2);
if (apis.length === 0 || apis.some(api => !['24', '35'].includes(api))) throw Error('Usage: check-results.cjs 24 [35]');
for (const api of apis) {
  for (const [campaign, names] of Object.entries(EXPECTED)) {
    const dir = path.join(base, `android/api${api}`, campaign);
    const report = JSON.parse(read(path.join(dir, 'result.json')));
    const got = report.cases.map(c => c.name);
    if (report.campaign !== campaign || !report.passed || report.failure) throw Error(`${api}/${campaign}: not passed`);
    if (JSON.stringify(got) !== JSON.stringify(names) || report.cases.some(c => !c.passed)) throw Error(`${api}/${campaign}: cases differ: ${got}`);
    if (!JSON.parse(read(path.join(dir, 'production-package-unchanged.json'))).unchanged) throw Error(`${api}/${campaign}: com.smartfin changed`);
    const storage = campaign === 'keystore-at-rest' || campaign === 'keystore-corrupt';
    if (JSON.parse(read(path.join(dir, 'environment.json'))).apkSha256 !== identities[storage ? 'debuggable' : 'release'].sha256) throw Error(`${api}/${campaign}: other APK`);
    if (storage) {
      const s = JSON.parse(read(path.join(dir, 'storage-check.json')));
      if (s.plaintextKeyFound || s.base64KeyFound !== 0 || s.syntheticKeysFound !== 0) throw Error(`${api}/${campaign}: key readable in the file`);
      if (campaign === 'keystore-at-rest' && !(s.entryPresent && s.valueShape && s.ivBytes === 12 && s.ciphertextBytes === 25 + 16)) throw Error(`${api}/${campaign}: entry shape`);
      // The file left after removal must be exactly the empty map, not an unreadable answer that merely lacks the entry.
      if (campaign === 'keystore-corrupt' && s.fileSha256 !== EMPTY_MAP_SHA256) throw Error(`${api}/${campaign}: file is not the empty map`);
      if (campaign === 'keystore-corrupt' && (s.entryPresent || !JSON.parse(read(path.join(dir, 'corruption.json'))).entryBefore)) throw Error(`${api}/${campaign}: corrupt entry not removed`);
    }
    // Whole-device scan done by the runner (not saved); the kept logcat holds only the test process's lines.
    const scan = JSON.parse(read(path.join(dir, 'logcat-key-scan.json')));
    if (!scan.coversResult || scan.syntheticKeysFound !== 0 || scan.realKeyShapesFound !== 0) throw Error(`${api}/${campaign}: logcat scan failed`);
    const logcat = read(path.join(dir, 'logcat.txt'));
    if (!logcat.includes('SMARTFIN34_RESULT')) throw Error(`${api}/${campaign}: kept logcat does not cover the run`);
    if (KEYS.some(key => logcat.includes(key))) throw Error(`${api}/${campaign}: a synthetic key appears in logcat`);
    const pids = new Set(logcat.split('\n').map(l => l.split(/\s+/)[2]).filter(p => /^\d+$/.test(p ?? '')));
    if (pids.size !== 1) throw Error(`${api}/${campaign}: kept logcat is not limited to one process`);
    console.log(`API ${api} ${campaign}: ${got.length}/${names.length} cases, com.smartfin unchanged, no key in logcat`);
  }
}
