'use strict';
// C3A r9 (DIAGNOSIS ONLY): the two workspace adaptations of r9, as PURE INSERTIONS at counted anchors. Removing exactly the
// inserted text restores the input byte for byte (checked here, by the preparer and by the tests).
// - SmartFinSubscriptionRemindersModule.kt (synthetic workspace copy of the production file): physical captures inside
//   withDatabase at the steps of the native open. No statement is moved, removed or reordered; the captures are disarmed
//   unless the diagnostic campaign armed them, never throw and never open SQLite. The production file is not touched.
// - Harness.jsx (synthetic): dispatch of the two diagnostic campaigns before the C3A dispatch (phaseC3AHarness.js unchanged).
const CAPTURE = (label, args = '') => `PhaseC3APhysical.capture(context, "withDatabase.${label}"${args})`;
const REMINDERS = [
  // [anchor, insertion, where] — 'after' inserts right after the anchor, 'before' right before it.
  ['      SmartFinDatabaseCoordinator.assertParticipant(permit)\n', `      ${CAPTURE('beforeResolve')}\n`, 'after'],
  ['      } catch (error: SmartFinDatabaseLocation.Unavailable) {\n', `        ${CAPTURE('refused', ', result = error.code')}\n`, 'after'],
  ['      if (!file.exists()) return null\n', `      ${CAPTURE('afterResolve', ', file')}\n`, 'before'],
  ['      val db = SQLiteDatabase.openDatabase(file.path,null,SQLiteDatabase.OPEN_READWRITE,SmartFinDatabaseLocation.KEEP_FILE)\n', `      ${CAPTURE('afterOpen', ', file, db')}\n`, 'after'],
  ['return block(db)', `${CAPTURE('afterConfigure', ', file, db')}; `, 'before'],
  ['return block(db)', `.also { ${CAPTURE('afterBlock', ', file, db')} }`, 'after'],
  ['        catch (error: Exception) { SmartFinDatabaseCoordinator.quarantine(); throw error }\n', `        ${CAPTURE('afterClose', ', file')}\n`, 'after'],
];
const HARNESS_JSX = [
  ["import {runPhaseC3A} from './phaseC3AHarness';\n", "import {runPhaseC3ADiagnostic} from './phaseC3ADiagnosticR9';\n", 'after'],
  ["  if(campaign.startsWith('phasec3a-')) {", "  if(campaign.startsWith('phasec3adiag-')) { await runPhaseC3ADiagnostic(campaign,{owned,seed,record,control,backup}); return; }\n", 'before'],
];

function insert(input, plan, name) {
  let text = input;
  const insertions = [];
  for (const [anchor, addition, where] of plan) {
    // 'return block(db)' carries two insertions; it stays unique because the first only adds text before it.
    const count = text.split(anchor).length - 1;
    if (count !== 1) throw Error(`${name}: anchor found ${count} times: ${anchor.trim().slice(0, 70)}`);
    const at = text.indexOf(anchor) + (where === 'after' ? anchor.length : 0);
    text = text.slice(0, at) + addition + text.slice(at);
    insertions.push({at, text: addition});
  }
  return {text, insertions, restored: strip(text, insertions)};
}
/** Removes the insertions (latest first, each at its recorded offset adjusted for the later ones). */
function strip(text, insertions) {
  let out = text;
  for (let i = insertions.length - 1; i >= 0; i--) {
    const {at, text: addition} = insertions[i];
    if (out.slice(at, at + addition.length) !== addition) throw Error('Insertion not found at its offset');
    out = out.slice(0, at) + out.slice(at + addition.length);
  }
  return out;
}
function adapt(input, plan, name) {
  const result = insert(input, plan, name);
  if (result.restored !== input) throw Error(name + ': removing the insertions does not restore the input');
  return result;
}
const adaptRemindersModule = input => adapt(input, REMINDERS, 'SmartFinSubscriptionRemindersModule.kt');
const adaptHarnessJsx = input => adapt(input, HARNESS_JSX, 'Harness.jsx');

module.exports = {adaptRemindersModule, adaptHarnessJsx, strip, REMINDERS, HARNESS_JSX};
