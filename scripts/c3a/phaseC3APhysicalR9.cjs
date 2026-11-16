'use strict';
// C3A r9 (DIAGNOSIS ONLY): host analysis of the physical captures taken by the synthetic APK (PhaseC3APhysical). Reads only
// the pulled evidence; every SQLite inspection runs on a temporary copy opened read-only (node:sqlite), never on a device.
// - verifies every capture against its exact copy (file SHA-256, size, header, every page hash);
// - checks order (elapsedRealtimeNanos, per-process sequence), mandatory points, inert captures and traceability of every
//   native opener (authorized caller in the stack, and for openers before JS a receiver/Worker run of the observation log);
// - for each consecutive pair of captures: changed pages, byte ranges, header fields, owner of every changed page
//   (b-tree walk from sqlite_master, overflow chains, freelist) and the logical state (android_metadata, sqlite_master,
//   sqlite_sequence, sqlite_stat*, schema/user version, application_id, page_size, page_count, freelist_count and the
//   canonical dump of the application tables);
// - classifies each transition and evaluates the android_metadata hypothesis only by correspondence between the logical
//   change and the changed pages. Anything it cannot attribute stays "inconclusive".
//   node phaseC3APhysicalR9.cjs <evidence dir: phasec3adiag-stage/, phasec3adiag-verify/, physical/>  -> analysis.json
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const HEADER_FIELDS = [['magic', 0, 16], ['pageSize', 16, 2], ['writeVersion', 18, 1], ['readVersion', 19, 1], ['reservedSpace', 20, 1],
  ['payloadFractions', 21, 3], ['fileChangeCounter', 24, 4], ['pageCount', 28, 4], ['firstFreelistTrunk', 32, 4], ['freelistCount', 36, 4],
  ['schemaCookie', 40, 4], ['schemaFormat', 44, 4], ['defaultCacheSize', 48, 4], ['largestRootPage', 52, 4], ['textEncoding', 56, 4],
  ['userVersion', 60, 4], ['incrementalVacuum', 64, 4], ['applicationId', 68, 4], ['reservedExpansion', 72, 20], ['versionValidFor', 92, 4],
  ['sqliteVersion', 96, 4]];
const INTERNAL_TABLES = name => name === 'android_metadata' || name === 'sqlite_sequence' || /^sqlite_stat\d$/.test(name);
const AUTHORIZED_CALLERS = ['com.smartfin.SmartFinFinancialDeletion.', 'com.smartfin.SmartFinSubscriptionRecoveryReceiver',
  'com.smartfin.SmartFinSubscriptionWorker', 'com.smartfin.PhaseC3AControl.physicalDirect', 'com.smartfin.SmartFinSubscriptionRemindersModule$Companion.enqueueRecovery'];
const NATIVE_STEPS = ['withDatabase.beforeResolve', 'withDatabase.afterResolve', 'withDatabase.afterOpen', 'withDatabase.afterConfigure',
  'withDatabase.afterBlock', 'withDatabase.afterClose'];
const STAGE_A = ['stageA.closed', 'stageA.selfcheck', 'stageA.afterCopies'];
const STAGE_B = ['stageB.beforeJsCheck', 'stageB.afterDirect', 'stageB.afterJsVerify', 'stageB.afterJsClose'];
const MODES = ['a', 'b', 'c'];
const EXPERIMENT_STEPS = ['before', 'afterOpen', 'afterConfigure', 'afterRead', 'afterClose'];

function canonical(value) {
  if (value instanceof Uint8Array) return JSON.stringify({blob: Buffer.from(value).toString('hex')});
  return JSON.stringify(value && typeof value === 'object'
    ? Array.isArray(value) ? value.map(item => JSON.parse(canonical(item)))
      : Object.fromEntries(Object.keys(value).sort().map(key => [key, JSON.parse(canonical(value[key]))])) : value);
}
function pageSizeOf(buf) {
  if (buf.length < 100) return 0;
  const value = buf.readUInt16BE(16);
  return value === 1 ? 65536 : value;
}
function header(buf) {
  if (buf.length < 100) return null;
  return Object.fromEntries(HEADER_FIELDS.map(([name, offset, length]) =>
    [name, length <= 4 && name !== 'payloadFractions' ? buf.readUIntBE(offset, length) : buf.subarray(offset, offset + length).toString('hex')]));
}
/** What the device records for a capture, recomputed from the bytes (the same algorithm as PhaseC3APhysical). */
function describeBuffer(buf) {
  const pageSize = pageSizeOf(buf);
  const pages = [];
  if (pageSize > 0) for (let offset = 0; offset < buf.length; offset += pageSize) pages.push(sha(buf.subarray(offset, Math.min(offset + pageSize, buf.length))));
  return {size: buf.length, sha256: sha(buf), pageSize, header: buf.subarray(0, Math.min(100, buf.length)).toString('hex'), pages};
}

function diffBuffers(before, after) {
  const pageSize = pageSizeOf(after) || pageSizeOf(before);
  if (!pageSize) throw Error('Not a SQLite file (no page size)');
  const total = Math.max(Math.ceil(before.length / pageSize), Math.ceil(after.length / pageSize));
  const changedPages = [];
  let bytesChanged = 0;
  for (let page = 1; page <= total; page++) {
    const start = (page - 1) * pageSize, end = page * pageSize;
    const a = before.subarray(start, Math.min(end, before.length)), b = after.subarray(start, Math.min(end, after.length));
    if (a.length === b.length && a.equals(b)) continue;
    const ranges = [];
    let bytes = 0;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i < a.length && i < b.length && a[i] === b[i]) continue;
      bytes++;
      const offset = start + i;
      const last = ranges[ranges.length - 1];
      if (last && last[1] === offset) last[1] = offset + 1; else ranges.push([offset, offset + 1]);
    }
    bytesChanged += bytes;
    changedPages.push({page, bytes, ranges, headerOnly: page === 1 && ranges.every(([, e]) => e <= 100)});
  }
  const ha = header(before), hb = header(after);
  const headerChanges = ha && hb ? HEADER_FIELDS.map(([name]) => name).filter(name => ha[name] !== hb[name]).map(name => ({field: name, before: ha[name], after: hb[name]})) : [];
  return {pageSize, sizeBefore: before.length, sizeAfter: after.length, sizeChanged: before.length !== after.length, bytesChanged, changedPages, headerChanges};
}

function varint(buf, offset) {
  let value = 0;
  for (let i = 0; i < 9; i++) {
    const byte = buf[offset + i];
    if (byte === undefined) throw Error('Truncated varint');
    if (i === 8) return [value * 256 + byte, 9];
    value = value * 128 + (byte & 0x7f);
    if (!(byte & 0x80)) return [value, i + 1];
  }
  throw Error('Bad varint');
}
/** Owner of every page reachable from sqlite_master, the overflow chains and the freelist. Unreached pages stay unknown. */
function pageOwners(buf, master) {
  const pageSize = pageSizeOf(buf);
  const usable = pageSize - buf[20];
  const pageCount = Math.floor(buf.length / pageSize);
  const owners = new Map();
  const own = (page, owner) => { if (page >= 1 && page <= pageCount && !owners.has(page)) owners.set(page, owner); };
  const walk = (root, owner) => {
    const stack = [root];
    const seen = new Set();
    while (stack.length) {
      const page = stack.pop();
      if (seen.has(page) || page < 1 || page > pageCount) continue;
      seen.add(page);
      own(page, owner);
      const base = (page - 1) * pageSize, h = page === 1 ? base + 100 : base, type = buf[h];
      if (![2, 5, 10, 13].includes(type)) { owners.set(page, {...owner, malformed: true}); continue; }
      const interior = type === 2 || type === 5;
      const cells = buf.readUInt16BE(h + 3);
      const pointers = h + (interior ? 12 : 8);
      if (interior) stack.push(buf.readUInt32BE(h + 8));
      for (let i = 0; i < cells; i++) {
        let offset = base + buf.readUInt16BE(pointers + 2 * i);
        if (interior) { stack.push(buf.readUInt32BE(offset)); offset += 4; if (type === 5) continue; }
        const [payload, n] = varint(buf, offset); offset += n;
        if (type === 13) offset += varint(buf, offset)[1];
        const maxLocal = type === 13 ? usable - 35 : Math.floor((usable - 12) * 64 / 255) - 23;
        if (payload <= maxLocal) continue;
        const minLocal = Math.floor((usable - 12) * 32 / 255) - 23;
        const k = minLocal + ((payload - minLocal) % (usable - 4));
        let overflow = buf.readUInt32BE(offset + (k <= maxLocal ? k : minLocal));
        while (overflow && !seen.has(overflow) && overflow <= pageCount) {
          seen.add(overflow); own(overflow, {...owner, kind: 'overflow'});
          overflow = buf.readUInt32BE((overflow - 1) * pageSize);
        }
      }
    }
  };
  walk(1, {kind: 'schema', name: 'sqlite_master'});
  for (const row of master) if (row.rootpage > 0) walk(row.rootpage, {kind: row.type, name: row.name, table: row.tbl_name});
  let trunk = buf.readUInt32BE(32);
  const trunks = new Set();
  while (trunk && !trunks.has(trunk) && trunk <= pageCount) {
    trunks.add(trunk); own(trunk, {kind: 'freelist-trunk'});
    const base = (trunk - 1) * pageSize, leaves = buf.readUInt32BE(base + 4);
    for (let i = 0; i < leaves && 8 + 4 * i + 4 <= pageSize; i++) own(buf.readUInt32BE(base + 8 + 4 * i), {kind: 'freelist-leaf'});
    trunk = buf.readUInt32BE(base);
  }
  return owners;
}

let sqliteModule = null;
/** Logical state of a database image, read on a temporary copy opened read-only. */
function logicalState(buf) {
  sqliteModule = sqliteModule || require('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c3a-r9-'));
  const file = path.join(dir, 'copy.db');
  fs.writeFileSync(file, buf);
  const db = new sqliteModule.DatabaseSync(file, {readOnly: true});
  try {
    const all = sql => db.prepare(sql).all().map(row => ({...row}));
    const master = all('SELECT type, name, tbl_name, rootpage, sql FROM sqlite_master ORDER BY type, name');
    const tableNames = master.filter(row => row.type === 'table').map(row => row.name);
    const appTables = tableNames.filter(name => !INTERNAL_TABLES(name) && !name.startsWith('sqlite_')).sort();
    const tables = {};
    for (const name of appTables) tables[name] = sha(canonical(all(`SELECT * FROM "${name.replace(/"/g, '""')}" ORDER BY rowid`)));
    const pragma = name => { const row = db.prepare(`PRAGMA ${name}`).get(); return row ? Object.values(row)[0] : null; };
    const internal = name => (tableNames.includes(name) ? {sql: master.find(row => row.name === name).sql, rows: all(`SELECT * FROM "${name}" ORDER BY rowid`)} : null);
    return {
      master, androidMetadata: internal('android_metadata'), sqliteSequence: internal('sqlite_sequence'),
      stats: Object.fromEntries(tableNames.filter(name => /^sqlite_stat\d$/.test(name)).map(name => [name, internal(name)])),
      pragmas: Object.fromEntries(['schema_version', 'user_version', 'application_id', 'page_size', 'page_count', 'freelist_count'].map(name => [name, pragma(name)])),
      journalFormat: {writeVersion: buf[18], readVersion: buf[19]},
      appTableCount: appTables.length, tables, financialFingerprint: sha(canonical(tables)),
    };
  } finally {
    db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

/** Classification of one transition between two images of the same file. */
function classifyTransition(before, after, cache = new Map()) {
  const state = buf => { const key = sha(buf); if (!cache.has(key)) cache.set(key, logicalState(buf)); return cache.get(key); };
  if (before.equals(after)) return {classification: 'unchanged', changed: false};
  const diff = diffBuffers(before, after);
  const lb = state(before), la = state(after);
  const differentTables = [...new Set([...Object.keys(lb.tables), ...Object.keys(la.tables)])].filter(name => lb.tables[name] !== la.tables[name]).sort();
  const ownersBefore = pageOwners(before, lb.master), ownersAfter = pageOwners(after, la.master);
  const pages = diff.changedPages.map(item => ({...item, ownerBefore: ownersBefore.get(item.page) || null, ownerAfter: ownersAfter.get(item.page) || null}));
  const isInternal = owner => !!owner && !owner.malformed && (owner.kind === 'schema' || owner.kind.startsWith('freelist') ||
    INTERNAL_TABLES(owner.table || owner.name || ''));
  const internalChanges = {
    androidMetadata: canonical(lb.androidMetadata) !== canonical(la.androidMetadata) ? {before: lb.androidMetadata, after: la.androidMetadata} : null,
    master: canonical(lb.master) !== canonical(la.master),
    sqliteSequence: canonical(lb.sqliteSequence) !== canonical(la.sqliteSequence),
    stats: canonical(lb.stats) !== canonical(la.stats),
    pragmas: Object.keys(la.pragmas).filter(name => lb.pragmas[name] !== la.pragmas[name]).map(name => ({name, before: lb.pragmas[name], after: la.pragmas[name]})),
  };
  const result = {changed: true, diff: {...diff, changedPages: pages}, logical: {appTablesBefore: lb.appTableCount, appTablesAfter: la.appTableCount,
    financialFingerprintBefore: lb.financialFingerprint, financialFingerprintAfter: la.financialFingerprint, differentTables, internalChanges}};
  if (differentTables.length || lb.appTableCount !== la.appTableCount) return {...result, classification: 'financial-change'};
  if (pages.every(item => item.headerOnly)) return {...result, classification: 'header-only'};
  // A page is attributed when it belongs to an internal object before or after (a free page can become android_metadata's).
  const unattributed = pages.filter(item => !item.headerOnly && !(isInternal(item.ownerBefore) || isInternal(item.ownerAfter)));
  if (unattributed.length) return {...result, classification: 'inconclusive',
    reason: 'pages changed outside the header and internal objects while the application tables are identical', unattributed: unattributed.map(item => item.page)};
  return {...result, classification: 'internal-only'};
}

/** android_metadata hypothesis for one transition: confirmed only by correspondence of logical change and changed pages. */
function androidMetadataHypothesis(transition) {
  if (!transition || !transition.changed) return {status: 'not-applicable'};
  const change = transition.logical && transition.logical.internalChanges.androidMetadata;
  if (!change) return {status: 'refuted', reason: 'android_metadata identical before and after the first physical change'};
  if (transition.classification !== 'internal-only' && transition.classification !== 'header-only')
    return {status: 'inconclusive', reason: 'android_metadata changed but the transition is ' + transition.classification};
  const touches = transition.diff.changedPages.some(item => [item.ownerBefore, item.ownerAfter].some(owner => owner &&
    ((owner.table || owner.name) === 'android_metadata' || (change.before === null && owner.kind === 'schema'))));
  return touches ? {status: 'confirmed', before: change.before, after: change.after}
    : {status: 'inconclusive', reason: 'android_metadata changed but no changed page belongs to it or to the schema'};
}

/**
 * Whole analysis. input: {records: captures.jsonl objects (with pages), copy(name) -> Buffer|null, stageA, stageB}
 * (stageA/stageB = evidence of the two diagnostic records). Never throws on bad evidence: it is reported in errors.
 */
function analyze(input) {
  const errors = [], warnings = [];
  const records = (input.records || []).filter(item => !item.captureError);
  for (const item of (input.records || []).filter(entry => entry.captureError)) errors.push(`capture failed on the device: ${item.label} (${item.captureError})`);
  const stageA = input.stageA || {}, stageB = input.stageB || {};
  const nonceA = stageA.process && stageA.process.nonce, nonceB = stageB.process && stageB.process.nonce;
  if (!nonceA || !nonceB || nonceA === nonceB) errors.push('stage processes missing or identical');
  const images = new Map();
  for (const item of records) {
    if (item.present !== true || item.skipped) continue;
    const buf = input.copy(item.copy);
    if (!buf) { errors.push('copy missing: ' + item.label); continue; }
    const described = describeBuffer(buf);
    if (described.size !== item.size || described.sha256 !== item.sha256 || described.header !== item.header ||
      !Array.isArray(item.pages) || canonical(described.pages) !== canonical(item.pages)) { errors.push('copy does not match its capture (incomplete or altered page data): ' + item.label); continue; }
    if (item.stable !== true || canonical(item.statBefore) !== canonical(item.statAfter)) errors.push('file changed while it was captured: ' + item.label);
    images.set(item, buf);
  }
  // Order: one monotonic clock for both processes; strictly increasing sequence inside each process.
  const byTime = [...records].sort((x, y) => x.elapsedRealtimeNanos - y.elapsedRealtimeNanos);
  const lastSeq = {};
  for (const item of byTime) {
    if (lastSeq[item.nonce] !== undefined && item.seq <= lastSeq[item.nonce]) errors.push('captures out of order: ' + item.label);
    lastSeq[item.nonce] = item.seq;
  }
  const of = (nonce, label) => byTime.filter(item => item.nonce === nonce && item.label === label);
  const one = (nonce, label) => {
    const found = of(nonce, label);
    if (found.length !== 1) { errors.push(`mandatory capture ${found.length ? 'repeated' : 'missing'}: ${label}`); return null; }
    if (found[0].present !== true || found[0].skipped) { errors.push('mandatory capture without the file: ' + label); return null; }
    return found[0];
  };
  const a = Object.fromEntries(STAGE_A.map(label => [label, one(nonceA, label)]));
  const b = Object.fromEntries(STAGE_B.map(label => [label, one(nonceB, label)]));
  const lastA = a['stageA.afterCopies'], firstB = byTime.find(item => item.nonce === nonceB);
  if (lastA && firstB && firstB.elapsedRealtimeNanos <= lastA.elapsedRealtimeNanos) errors.push('captures out of order: stage B before the end of stage A');
  for (let i = 1; i < STAGE_B.length; i++) if (b[STAGE_B[i - 1]] && b[STAGE_B[i]] && b[STAGE_B[i]].elapsedRealtimeNanos <= b[STAGE_B[i - 1]].elapsedRealtimeNanos)
    errors.push('captures out of order: ' + STAGE_B[i]);
  // Inert capture: two consecutive captures with nothing in between are identical, times and identity included.
  if (a['stageA.closed'] && a['stageA.selfcheck'] && (a['stageA.closed'].sha256 !== a['stageA.selfcheck'].sha256 ||
    canonical(a['stageA.closed'].statBefore) !== canonical(a['stageA.selfcheck'].statAfter))) errors.push('capture-not-inert: the self-check pair differs');
  // Native openers: complete step sequences, authorized caller, and (before JS) a traced receiver/Worker run.
  const native = byTime.filter(item => item.nonce === nonceB && item.label.startsWith('withDatabase.'));
  const runs = [];
  for (const item of native) {
    if (item.label === 'withDatabase.beforeResolve') runs.push([item]);
    else if (runs.length) runs[runs.length - 1].push(item);
    else errors.push('native capture outside a withDatabase run: ' + item.label);
  }
  const observeRuns = (stageB.observe || []).reduce((acc, entry) => {
    const match = /^(receiver|worker)\.(start|recover|result):(.*)$/.exec(entry.message || '');
    if (!match) return acc;
    if (match[2] === 'start') acc.push({component: match[1], detail: match[3], startedAt: entry.at, finishedAt: null});
    else { const open = acc.find(run => run.component === match[1] && run.finishedAt === null); if (open) open.finishedAt = entry.at; }
    return acc;
  }, []);
  const beforeJs = b['stageB.beforeJsCheck'], afterDirect = b['stageB.afterDirect'];
  const nativeRuns = runs.map(run => {
    const labels = run.map(item => item.label);
    const refused = labels.includes('withDatabase.refused');
    const noFile = run.some(item => item.label === 'withDatabase.afterResolve' && item.present === false);
    const complete = refused ? labels[labels.length - 1] === 'withDatabase.refused'
      : noFile ? canonical(labels) === canonical(NATIVE_STEPS.slice(0, 2)) : canonical(labels) === canonical(NATIVE_STEPS);
    if (!complete) errors.push('incomplete native opener sequence: ' + labels.join(' > '));
    const callers = AUTHORIZED_CALLERS.filter(caller => run.every(item => (item.stack || []).some(frame => frame.startsWith(caller))));
    const phase = beforeJs && run[0].elapsedRealtimeNanos < beforeJs.elapsedRealtimeNanos ? 'before-js'
      : afterDirect && run[run.length - 1].elapsedRealtimeNanos < afterDirect.elapsedRealtimeNanos ? 'direct' : 'later';
    let trace = null;
    if (phase === 'before-js') {
      trace = observeRuns.find(entry => entry.finishedAt !== null && entry.startedAt <= run[0].wallMs && run[run.length - 1].wallMs <= entry.finishedAt) || null;
      if (!trace) errors.push('untraced native opener before JS (no receiver/Worker run brackets it): ' + labels.join(' > '));
    }
    if (!callers.length) errors.push('untraced native opener (no authorized caller in the stack): ' + labels.join(' > '));
    return {phase, labels, callers, trace, stack: run[0].stack, records: run};
  });
  if (!nativeRuns.some(run => run.phase === 'direct')) errors.push('mandatory capture missing: the direct production opener run');
  // Flows of consecutive images of the legacy file.
  const present = list => list.filter(item => item && images.has(item));
  const preJs = nativeRuns.filter(run => run.phase === 'before-js').flatMap(run => run.records);
  const direct = nativeRuns.filter(run => run.phase === 'direct').flatMap(run => run.records);
  const flows = {
    nativeBeforeJs: present([a['stageA.afterCopies'], ...preJs, beforeJs]),
    directOpener: present([beforeJs, ...direct, afterDirect]),
    jsOpen: present([afterDirect, b['stageB.afterJsVerify'], b['stageB.afterJsClose']]),
  };
  for (const mode of MODES) {
    flows['experiment-' + mode] = EXPERIMENT_STEPS.map(step => one(nonceB, `exp-${mode}.${step}`)).filter(Boolean).filter(item => images.has(item));
    if (flows['experiment-' + mode].length !== EXPERIMENT_STEPS.length) errors.push('experiment incomplete: ' + mode);
  }
  const cache = new Map();
  const transitions = {};
  for (const [name, list] of Object.entries(flows)) {
    transitions[name] = [];
    for (let i = 1; i < list.length; i++) {
      const from = list[i - 1], to = list[i];
      const base = {from: from.label, to: to.label, fromSeq: from.seq, toSeq: to.seq, sha256Before: from.sha256, sha256After: to.sha256,
        identityBefore: from.statAfter && from.statAfter.identity, identityAfter: to.statBefore && to.statBefore.identity,
        sizeBefore: from.size, sizeAfter: to.size, sidecarsBefore: from.sidecars, sidecarsAfter: to.sidecars,
        sidecarsChanged: canonical(from.sidecars) !== canonical(to.sidecars), connection: to.connection, locale: to.locale};
      if (base.identityBefore !== base.identityAfter) { transitions[name].push({...base, classification: 'replaced', changed: true}); continue; }
      let classified;
      try { classified = classifyTransition(images.get(from), images.get(to), cache); }
      catch (error) { classified = {classification: 'inconclusive', changed: true, reason: 'analysis failed: ' + error.message}; }
      if (classified.classification === 'unchanged' && base.sidecarsChanged) classified = {...classified, classification: 'sidecar-only'};
      transitions[name].push({...base, ...classified});
    }
  }
  const all = Object.values(transitions).flat();
  const first = list => list.find(item => item.changed) || null;
  const firstNative = first(transitions.nativeBeforeJs) || first(transitions.directOpener);
  const blocking = all.filter(item => ['financial-change', 'replaced'].includes(item.classification));
  const experiments = Object.fromEntries(MODES.map(mode => {
    const list = transitions['experiment-' + mode];
    const change = first(list);
    return [mode, {changed: !!change, firstChangeAt: change ? change.to : null, classification: change ? change.classification : 'unchanged',
      androidMetadata: androidMetadataHypothesis(change)}];
  }));
  if (experiments.b.changed) warnings.push('the read-only experiment changed the file');
  const locales = [...new Set(records.map(item => item.locale).filter(Boolean))];
  const conclusion = errors.length ? {verdict: 'incomplete', reason: 'the evidence does not satisfy the diagnostic requirements'} : {
    verdict: blocking.length ? 'blocking' : firstNative && firstNative.classification === 'inconclusive' ? 'inconclusive' : 'complete',
    firstNativeChange: firstNative ? {from: firstNative.from, to: firstNative.to, classification: firstNative.classification,
      pages: firstNative.diff ? firstNative.diff.changedPages.map(item => item.page) : [], headerChanges: firstNative.diff ? firstNative.diff.headerChanges : []} : null,
    androidMetadataHypothesis: androidMetadataHypothesis(firstNative), financialChange: blocking.some(item => item.classification === 'financial-change'),
    experiments, locales,
  };
  return {diagnosticOnly: true, errors, warnings, conclusion, nativeRuns: nativeRuns.map(({records: _r, ...rest}) => rest), transitions};
}

module.exports = {HEADER_FIELDS, describeBuffer, diffBuffers, header, pageOwners, logicalState, classifyTransition, androidMetadataHypothesis, analyze, canonical};

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir || process.argv.length !== 3) throw Error('Use: phaseC3APhysicalR9.cjs <evidence dir>');
  const output = path.join(dir, 'analysis.json');
  if (fs.existsSync(output)) throw Error('Analysis exists; do not overwrite');
  const evidence = (campaign, name) => {
    const report = JSON.parse(fs.readFileSync(path.join(dir, campaign, 'result.json'), 'utf8').replace(/^﻿/, ''));
    const item = (report.cases || []).find(entry => entry.name === name);
    return item && item.passed === true ? item.evidence : (item && {failed: item.error}) || null;
  };
  const physical = path.join(dir, 'physical');
  const records = fs.readFileSync(path.join(physical, 'captures.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const result = analyze({records, stageA: evidence('phasec3adiag-stage', 'diagnostic-legacy-stage'),
    stageB: evidence('phasec3adiag-verify', 'diagnostic-native-adoption-and-open-modes'),
    copy: name => (typeof name === 'string' && /^[0-9]{3}-[0-9a-f-]{1,8}-[A-Za-z0-9._-]+\.db$/.test(name) && fs.existsSync(path.join(physical, name)) ? fs.readFileSync(path.join(physical, name)) : null)});
  fs.writeFileSync(output, JSON.stringify(result, null, 1) + '\n', {flag: 'wx'});
  console.log(JSON.stringify({errors: result.errors, warnings: result.warnings, conclusion: result.conclusion}, null, 1));
  if (result.errors.length) process.exitCode = 1;
}
