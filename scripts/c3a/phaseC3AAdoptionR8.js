'use strict';
// C3A r8: pure rules of the two-process adoption verdict (phasec3a-js-adopt-verify / -wal-verify). No imports, no I/O:
// the same code runs inside the synthetic APK (harness), on the host (verify-twostage-r8.cjs) and in Jest.
//
// r7 stopped on API 35 because the stage B assertion assumed that nothing resolves the database before JavaScript. On a
// real device a production native opener (SmartFinSubscriptionRecoveryReceiver or SmartFinSubscriptionWorker ->
// SmartFinFinancialDeletion.recover -> SmartFinSubscriptionRemindersModule.withDatabase ->
// SmartFinDatabaseLocation.resolve(NO_RECOVERY)) may run first, and that single resolver adopts a valid legacy file with
// one atomic metadata write (C3A, D-4/D-5). Both orders are legitimate, so stage B accepts exactly two scenarios:
//   'js'            the metadata does not exist when the JS check starts; JS triggers the adoption;
//   'native-early'  the metadata already exists; it must have been written in THIS process (after stage A ended without
//                   metadata), by a traced, authorized native opener, for the same legacy file and physical identity; JS
//                   then recognizes that generation and adopts nothing.
// Every other state fails. The trace comes from the synthetic observation points that already exist in the workspace
// (Phase5E3Observe: receiver.start/receiver.recover, worker.start/worker.result) and from Phase5B2Probe events; it is
// evidence read on the device, never an assumption about which broadcast Android delivers.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IDENTITY = /^-?\d+:-?\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Actions SmartFinSubscriptionRecoveryReceiver is registered for in AndroidManifest.xml. */
const RECOVERY_ACTIONS = ['android.intent.action.BOOT_COMPLETED', 'android.intent.action.MY_PACKAGE_REPLACED',
  'android.intent.action.TIME_SET', 'android.intent.action.TIMEZONE_CHANGED'];
/** Tables whose rows the verdict names explicitly (the full dump is compared as well). */
const NAMED_TABLES = ['transactions', 'installment_purchases', 'installment_allocations', 'installment_plan_revisions',
  'schema_migrations', 'financial_data_revision'];
const EXPECTED_TABLES = 43;

const check = (condition, message) => { if (!condition) throw Error(message); };
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function canonical(value) {
  return JSON.stringify(value && typeof value === 'object'
    ? Array.isArray(value) ? value.map(item => JSON.parse(canonical(item)))
      : Object.fromEntries(Object.keys(value).sort().map(key => [key, JSON.parse(canonical(value[key]))])) : value);
}

/** Phase5E3Observe lines: "<epoch ms> <message>". A malformed line is an error, never skipped. */
function parseObserveLog(text) {
  check(typeof text === 'string', 'Observation log unavailable');
  return text.split('\n').filter(line => line.length > 0).map(line => {
    const match = /^(\d{12,14}) (.+)$/.exec(line);
    check(match, 'Observation log line malformed: ' + line.slice(0, 80));
    return {at: Number(match[1]), message: match[2]};
  });
}

/** Native recovery runs, oldest first. A run is closed by its own completion line; an unclosed run has finishedAt null. */
function recoveryRuns(entries) {
  check(Array.isArray(entries), 'Observation entries missing');
  const runs = [];
  const open = {receiver: [], worker: []};
  for (const entry of entries) {
    check(isObject(entry) && Number.isFinite(entry.at) && typeof entry.message === 'string', 'Observation entry malformed');
    const [, kind, phase, detail] = /^(receiver|worker)\.(start|recover|result):(.*)$/.exec(entry.message) || [];
    if (!kind) continue;
    if (phase === 'start') {
      const run = {component: kind, detail, startedAt: entry.at, finishedAt: null, outcome: null};
      runs.push(run); open[kind].push(run);
    } else {
      check((kind === 'receiver') === (phase === 'recover'), 'Observation line of another component: ' + entry.message);
      const run = open[kind].shift();
      check(run, 'Recovery completion without its start: ' + entry.message);
      check(entry.at >= run.startedAt, 'Recovery completion before its start');
      run.finishedAt = entry.at; run.outcome = detail;
    }
  }
  return runs;
}

function assertNewProcess(current, previous) {
  check(isObject(current) && isObject(previous), 'Process identity missing');
  check(typeof current.nonce === 'string' && typeof previous.nonce === 'string' && current.nonce.length > 0 &&
    current.nonce !== previous.nonce, 'Same Application.onCreate nonce: not a new process');
  check(Number.isFinite(current.applicationCreatedAtMs) && Number.isFinite(previous.applicationCreatedAtMs) &&
    current.applicationCreatedAtMs > previous.applicationCreatedAtMs, 'Process not created after stage A');
  check(current.processStartElapsedRealtime !== previous.processStartElapsedRealtime || current.bootCount !== previous.bootCount,
    'Same process start time');
}

/** Stage A evidence as the host pulled it: complete, and ended WITHOUT resolver metadata. */
function assertStageA(a, wal) {
  check(isObject(a) && isObject(a.process) && isObject(a.native) && isObject(a.dump) && isObject(a.summary), 'Stage A evidence incomplete');
  check(a.walPending === wal, 'Stage A evidence belongs to the other pair');
  check(a.native.metadata === null, 'Resolver metadata appeared before stage A finished');
  check(a.native.jsBinding === null, 'A JS binding existed when stage A finished');
  check(a.native.journal === false, 'A restore journal existed when stage A finished');
  check(typeof a.native.identity === 'string' && IDENTITY.test(a.native.identity), 'Stage A physical identity missing');
  check(typeof a.native.databaseSha256 === 'string' && SHA256.test(a.native.databaseSha256), 'Stage A database hash missing');
  check(Object.keys(a.dump).length === EXPECTED_TABLES && a.summary.tables === EXPECTED_TABLES,
    `Stage A dump does not cover the ${EXPECTED_TABLES} tables`);
  for (const table of NAMED_TABLES) check(Array.isArray(a.dump[table]) && a.dump[table].length > 0, 'Stage A dump lacks rows of ' + table);
}

/** Resolver metadata of a legacy adoption of `fileName` with the physical identity stage A recorded. */
function assertAdoptedMetadata(metadata, fileName, identity, label) {
  check(isObject(metadata), label + ' metadata missing');
  check(metadata.parseFailed !== true && metadata.formatVersion === 1 && isObject(metadata.activeGeneration) &&
    UUID.test(String(metadata.installationId)) && UUID.test(String(metadata.datasetId)) && metadata.locationEpoch === 1,
    label + ' metadata corrupt or not format 1');
  const active = metadata.activeGeneration;
  check(UUID.test(String(active.generationId)) && Number.isFinite(Date.parse(active.recordedAt)), label + ' metadata corrupt or not format 1');
  check(active.fileName === fileName, label + ' metadata points to another file: ' + active.fileName);
  check(active.fileIdentity === identity, `${label} physical identity mismatch: ${active.fileIdentity}, expected ${identity}`);
  check(active.status === 'active' && active.origin === 'legacyAdoption', `${label} is not an active legacy adoption: ${active.status}/${active.origin}`);
  return active;
}

/**
 * Decision taken when the stage B JS check starts, BEFORE JS resolves anything.
 * input: {wal, fileName, stageA, process, markerNonce, before (PhaseC3AControl.inspect), observe (parsed entries),
 *         nativeEvents (Phase5B2Probe events drained at that moment)}
 */
function classifyAdoption(input) {
  check(isObject(input), 'Adoption evidence missing');
  const {wal, fileName, stageA: a, process: proc, markerNonce, before, observe, nativeEvents} = input;
  check(typeof wal === 'boolean' && typeof fileName === 'string' && isObject(before) && Array.isArray(nativeEvents), 'Stage B evidence incomplete');
  assertStageA(a, wal);
  assertNewProcess(proc, a.process);
  check(markerNonce === a.process.nonce, 'App data cleared or replaced between stages');
  check(before.journal === false, 'A restore journal is pending: no opener may adopt or open');
  check(before.jsBinding === null, 'A JS connection binding survived the previous process');
  check(before.identity === a.native.identity, 'Database file replaced between stages: ' + a.native.identity + ' -> ' + before.identity);
  check(Array.isArray(before.files) && before.files.includes(fileName) && isObject(before.fileSizes), 'Stage B file listing incomplete');
  const runs = recoveryRuns(observe).filter(run => run.startedAt >= proc.applicationCreatedAtMs);
  check(runs.every(run => run.finishedAt !== null), 'A native recovery is still running when the JS check starts');

  if (before.metadata === null) {
    // Scenario 'js': nothing adopted yet. The file is exactly what stage A left.
    if (wal) check((before.fileSizes[fileName + '-wal'] || 0) > 0, 'Pending WAL frames lost before adoption');
    else check(before.databaseSha256 === a.native.databaseSha256, 'Database bytes changed between stages');
    return {scenario: 'js', runs, trace: null};
  }

  // Scenario 'native-early'.
  const active = assertAdoptedMetadata(before.metadata, fileName, a.native.identity, 'Early adoption');
  const recordedAt = Date.parse(active.recordedAt);
  check(recordedAt >= proc.applicationCreatedAtMs, 'Resolver metadata predates the stage B process (it appeared before or between the stages)');
  const trace = runs.find(run => run.startedAt <= recordedAt && recordedAt <= run.finishedAt);
  check(trace, 'No trace of the native opener that adopted before JavaScript');
  if (trace.component === 'receiver') check(RECOVERY_ACTIONS.includes(trace.detail), 'Recovery receiver started by an unregistered action: ' + trace.detail);
  else check(trace.outcome !== 'Failure', 'The Worker that brackets the adoption reported a failure');
  // The opener went through the coordinator: a participant permit was recorded before any JS owner.
  const names = nativeEvents.map(event => (isObject(event) ? String(event.event) : ''));
  const owner = names.indexOf('owner.acquired');
  const permit = names.findIndex(name => name === 'participant.independent' || name === 'participant.borrowed');
  check(permit >= 0 && (owner < 0 || permit < owner), 'The early native opener shows no coordinator participant permit');
  check(names.some(name => name.startsWith('connection:')), 'The early native opener shows no database connection');
  // A closed, rollback-journal database must be byte-identical: the adoption writes only the external metadata.
  if (!wal) check(before.databaseSha256 === a.native.databaseSha256, 'The early native opener changed the database bytes');
  return {scenario: 'native-early', runs, trace: {component: trace.component, detail: trace.detail, outcome: trace.outcome,
    startedAt: trace.startedAt, finishedAt: trace.finishedAt, recordedAt, generationId: active.generationId}};
}

function firstDifferentTable(expected, actual) {
  const names = [...NAMED_TABLES, ...Object.keys(expected).sort(), ...Object.keys(actual).sort()];
  return names.find(name => canonical(expected[name]) !== canonical(actual[name]));
}

/**
 * Whole stage B verdict from its evidence `b` and the host copy of the stage A evidence `a`. Runs on the device before
 * the record is accepted and again on the host. Returns the scenario; throws on the first violated rule.
 */
function verifyAdoption(a, b, options) {
  check(isObject(b) && isObject(options) && typeof options.fileName === 'string', 'Stage B evidence incomplete');
  const {fileName, walRows = []} = options;
  for (const field of ['process', 'before', 'observe', 'observeAfter', 'nativeEvents', 'binding', 'dump', 'summary', 'closedAfterJs', 'metadataAfterJsOpen', 'window'])
    check(b[field] !== undefined && b[field] !== null, 'Stage B evidence incomplete: ' + field);
  check(typeof b.walPending === 'boolean' && typeof b.stageANonce === 'string' && SHA256.test(String(b.hostStageASha256)), 'Stage B evidence incomplete');
  const decision = classifyAdoption({wal: b.walPending, fileName, stageA: a, process: b.process, markerNonce: b.stageANonce,
    before: b.before, observe: b.observe, nativeEvents: b.nativeEvents});
  check(b.scenario === decision.scenario, `Stage B reported scenario ${b.scenario}, the evidence shows ${decision.scenario}`);

  let generationId;
  if (decision.scenario === 'js') {
    check(b.jsAdoptionCalls === 1 && isObject(b.adoption), 'Scenario js without its adoption evidence');
    const adopted = assertAdoptedMetadata(b.adoption.metadata, fileName, a.native.identity, 'JS adoption');
    check(b.adoption.generationId === adopted.generationId, 'Adoption result and metadata disagree');
    // Metadata live OUTSIDE SQLite (noBackupFilesDir): adoption must not change one byte of the database file.
    check(b.adoption.before === b.before.databaseSha256 && b.adoption.after === b.before.databaseSha256, 'Adoption modified the database bytes');
    check(canonical(b.filesAfterAdoption) === canonical(b.before.files), 'Adoption created or removed database files');
    check(Number.isFinite(b.window.startedAt) && Number.isFinite(b.window.adoptedAt) && b.window.adoptedAt >= b.window.startedAt, 'Adoption window missing');
    // Attribution: no native recovery may overlap the window in which JS adopted (runs seen before and after it).
    const overlapping = recoveryRuns(b.observeAfter).filter(run => run.startedAt >= b.process.applicationCreatedAtMs &&
      run.startedAt <= b.window.adoptedAt && (run.finishedAt === null || run.finishedAt > b.window.startedAt));
    check(overlapping.length === 0, 'A native recovery overlapped the JS adoption window: the adoption cannot be attributed');
    generationId = adopted.generationId;
  } else {
    // JS must not adopt again: no adoption call, no adoption evidence, and the metadata it finds is the one it keeps.
    check(b.jsAdoptionCalls === 0 && b.adoption === null, 'JS executed a second adoption after the native one');
    check(isObject(b.trace) && canonical(b.trace) === canonical(decision.trace), 'Stage B trace differs from its own evidence');
    generationId = decision.trace.generationId;
  }
  const expectedMetadata = decision.scenario === 'js' ? b.adoption.metadata : b.before.metadata;
  check(canonical(b.metadataAfterJsOpen) === canonical(expectedMetadata),
    'The resolver metadata changed after the adoption (second or incompatible adoption)');
  check(isObject(b.binding) && b.binding.generationId === generationId, 'JS opened another generation');
  check(b.binding.fileName === fileName && b.binding.managed === true, 'JS binding is not the managed legacy file');

  // Financial integrity against the HOST copy of stage A (every table, every row).
  check(isObject(b.dump) && Object.keys(b.dump).length === EXPECTED_TABLES &&
    canonical(Object.keys(b.dump).sort()) === canonical(Object.keys(a.dump).sort()), `Stage B dump does not cover the ${EXPECTED_TABLES} tables of stage A`);
  const different = firstDifferentTable(a.dump, b.dump);
  check(different === undefined, 'Financial rows differ from the host stage A evidence: ' + different);
  check(isObject(b.summary) && canonical(b.summary.schemaMigrations) === canonical(a.summary.schemaMigrations), 'schema_migrations changed');
  check(canonical(b.summary.financialDataRevision) === canonical(a.summary.financialDataRevision), 'financial_data_revision changed');
  check(canonical(b.summary.commandIds) === canonical(a.summary.commandIds), 'command_id values changed');
  check(canonical(b.summary.rowCounts) === canonical(a.summary.rowCounts), 'Row counts changed');
  if (b.walPending) for (const id of walRows) check(b.dump.accounts.some(row => row.id === id), 'WAL row lost: ' + id);
  check(b.closedAfterJs.identity === a.native.identity && b.closedAfterJs.jsBinding === null, 'Identity or JS binding wrong after the JS close');
  return {scenario: decision.scenario, generationId, trace: decision.trace, financialFingerprintSource: canonical(b.dump)};
}

module.exports = {RECOVERY_ACTIONS, NAMED_TABLES, EXPECTED_TABLES, canonical, parseObserveLog, recoveryRuns, assertNewProcess,
  assertStageA, assertAdoptedMetadata, classifyAdoption, verifyAdoption};
