'use strict';
// C3A r10: joint verdict of a two-process campaign pair, computed on the HOST. It is the r8 verdict (verify-twostage-r8.cjs,
// unchanged and reused: the r4 verdict plus the r8 adoption rules, including the strict byte equality of a closed database
// after an early native adoption) plus one stage A requirement of the r10 fixture correction, for the adoption pairs: the
// synthetic legacy build recorded android_metadata as Android created it, and the cleanup kept it exactly (same rows before
// and after, at least one row with a locale). Nothing here relaxes an r8 rule: a pair the r8 verdict refuses stays refused.
// The locale recorded in stage A is reported next to the process locale, so a real locale change between the stages
// (another circumstance) can be told apart from the artificial empty table that r10 corrects. Reads only; writes one
// verdict file (never overwrites).
//   node verify-twostage-r10.cjs <pair> <stageA result.json> <stageB result.json> <twostage manifest.json> <verdict.json>
const fs = require('node:fs');
const r8 = require('./verify-twostage-r8.cjs');
const {canonical} = require('./phaseC3AAdoptionR8.js');

/** Stage A android_metadata record (phaseC3ALegacyR4.ts r10, inside the stage A summary). Throws on the first violation. */
function assertStageAAndroidMetadata(evidence) {
  const record = evidence && evidence.summary && evidence.summary.androidMetadata;
  if (!record || typeof record !== 'object') throw Error('Stage A evidence lacks the r10 android_metadata record');
  if (record.exists !== true) throw Error('android_metadata did not exist when the legacy file was built (Android always creates it)');
  if (!Array.isArray(record.rowsBeforeCleanup) || record.rowsBeforeCleanup.length === 0) throw Error('android_metadata had no row before the synthetic cleanup');
  if (!Array.isArray(record.rowsAfterCleanup) || canonical(record.rowsAfterCleanup) !== canonical(record.rowsBeforeCleanup))
    throw Error('android_metadata changed during the synthetic cleanup');
  if (record.preserved !== true) throw Error('Stage A did not confirm the preservation of android_metadata');
  if (typeof record.locale !== 'string' || record.locale.length === 0) throw Error('android_metadata holds no locale');
  return {locale: record.locale, rows: record.rowsAfterCleanup.length, processLocale: record.processLocale || null};
}

function verdict(pairName, stageAFile, stageBFile, manifestFile) {
  const result = r8.verdict(pairName, stageAFile, stageBFile, manifestFile);
  if (!(pairName in r8.ADOPTION_PAIRS)) return {...result, androidMetadata: null};
  const failures = [...result.failures];
  let androidMetadata = null;
  try {
    const report = JSON.parse(fs.readFileSync(stageAFile, 'utf8'));
    const item = (report.cases || []).find(entry => entry.name === 'legacy-installation-stage' && entry.passed === true);
    androidMetadata = assertStageAAndroidMetadata(item ? item.evidence : null);
  } catch (error) { failures.push('Stage A android_metadata (r10): ' + error.message); }
  return {...result, approved: failures.length === 0, failures, androidMetadata};
}

module.exports = {verdict, assertStageAAndroidMetadata, ADOPTION_PAIRS: r8.ADOPTION_PAIRS};
if (require.main === module) {
  const [pairName, stageA, stageB, manifest, out] = process.argv.slice(2);
  if (!out) throw Error('Usage: <pair> <stageA result.json> <stageB result.json> <manifest.json> <verdict.json>');
  if (fs.existsSync(out)) throw Error('Verdict exists; do not overwrite');
  const result = verdict(pairName, stageA, stageB, manifest);
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
  if (!result.approved) process.exitCode = 1;
}
