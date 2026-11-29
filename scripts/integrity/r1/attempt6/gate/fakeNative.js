'use strict';
// Integrity r1 attempt 6, static gate (offline, Node only; never part of the APK). A simulated synthetic device for running the
// REAL phaseIntegrityHarness.js stage A and stage B code: the PhaseC3AControl probe, the SmartFinDatabaseLifecycle coordinator
// (in-memory quarantine per process), the driver's native bridge (an integrity check sent while the probe holds the exclusive
// lock waits until the lock is released, as observed on API 24 in attempts 4 and 5) and an in-memory database model.
// The device lives in a global so that it survives a simulated process restart (a fresh module registry); everything that
// belongs to a process (quarantine, JS binding, pending attempts, lock holder) is reset by newProcess().
const crypto = require('node:crypto');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const TABLES = ['account_balance_history', 'accounts', 'ai_command_drafts', 'amortization_schedule_items', 'app_settings', 'backup_records',
  'budgets', 'cash_flow_events', 'categories', 'credit_card_billing_rules', 'credit_card_profiles', 'credit_card_statements', 'envelope_movements',
  'envelopes', 'financial_data_revision', 'financial_goals', 'financial_health_scores', 'installment_allocations', 'installment_first_cycles',
  'installment_plan_revisions', 'installment_purchases', 'investment_assets', 'loans', 'merchant_mappings', 'raw_financial_messages',
  'receipt_attachments', 'recurring_subscriptions', 'schema_migrations', 'shared_allocations', 'shared_commands', 'shared_contacts',
  'shared_expenses', 'shared_loss_events', 'shared_receipts', 'shared_returns', 'smart_alerts', 'subcategories', 'subscription_occurrences',
  'subscription_reminders', 'tax_tags', 'transaction_splits', 'transaction_tax_tags', 'transactions'];
const LOSS_OBJECTS = [['index', 'idx_shared_loss_participation'], ['index', 'idx_shared_loss_receipt'], ['index', 'idx_shared_loss_date'],
  ['index', 'idx_shared_loss_related'], ['index', 'idx_shared_loss_reversal'], ['trigger', 'shared_loss_no_update']];
const QUARANTINED = 'Database lifecycle quarantined; restart process';

function createDevice() {
  const dev = {bootCount: 22, origin: Date.now(), inode: 115000, files: {}, external: {}, tables: null, schema: [], generation: null, metadata: null,
    process: null, lockHeld: false, parked: [], integrityPending: false, faults: {}, driverOpens: 0, lockReleases: 0};
  dev.elapsed = () => Date.now() - dev.origin + 900000;
  dev.newProcess = () => {
    const previous = dev.process;
    dev.process = {nonce: crypto.randomUUID(), applicationCreatedAtMs: Date.now(), pid: previous ? previous.pid + 17 : 4262,
      processStartElapsedRealtime: dev.elapsed() + 1};
    Object.assign(dev, {quarantined: false, jsBinding: null, pending: 0, lockHeld: false, parked: [], integrityPending: false, lockReleases: 0});
  };
  dev.reset = () => {
    dev.inode += 1;
    dev.generation = crypto.randomUUID();
    dev.metadata = {formatVersion: 1, installationId: crypto.randomUUID(), datasetId: crypto.randomUUID(), locationEpoch: 1,
      activeGeneration: {generationId: dev.generation, fileName: 'phase5b2_synthetic.db', status: 'active', origin: 'freshInstall',
        fileIdentity: '64512:' + dev.inode, recordedAt: new Date().toISOString()}};
    dev.tables = Object.fromEntries(TABLES.map(name => [name, []]));
    dev.schema = TABLES.map(name => ({type: 'table', name, tbl_name: name}))
      .concat(LOSS_OBJECTS.map(([type, name]) => ({type, name, tbl_name: 'shared_loss_events'})))
      .concat([{type: 'index', name: 'idx_transactions_account_id', tbl_name: 'transactions'}]);
    dev.files = {'phase5b2_synthetic.db': true};
  };
  dev.seed = () => {
    dev.tables.accounts = [{id: 'acc-1', name: 'Cuenta sintética', balance_amount: 1250000, debt_balance_amount: 0}, {id: 'card', name: 'Tarjeta sintética', balance_amount: 0, debt_balance_amount: 300000}];
    dev.tables.transactions = [{id: 'tx-1', account_id: 'acc-1', amount: 50000, date: '2026-11-01'}, {id: 'tx-2', account_id: 'card', amount: 300000, date: '2026-11-02'}];
    dev.tables.installment_purchases = [{id: 'ip-1', total_amount: 300000, monthly_amount: 100000, installment_count: 3}];
    dev.tables.financial_data_revision = [{id: 1, revision: 7}];
    dev.tables.schema_migrations = [1, 2, 3, 4, 5].map(version => ({version, applied_at: '2026-11-0' + version + 'T00:00:00.000Z'}));
  };
  dev.identity = () => '64512:' + dev.inode;
  dev.sha = () => sha(JSON.stringify({tables: dev.tables, schema: dev.schema}));
  dev.has = name => dev.schema.some(row => row.name === name);
  dev.apply = sql => {
    const s = String(sql).trim();
    if (/^DROP TABLE shared_loss_events$/.test(s)) { delete dev.tables.shared_loss_events; dev.schema = dev.schema.filter(row => row.tbl_name !== 'shared_loss_events'); return []; }
    if (/^DELETE FROM schema_migrations WHERE version = 4$/.test(s)) { dev.tables.schema_migrations = dev.tables.schema_migrations.filter(row => row.version !== 4); return []; }
    if (/^CREATE TABLE IF NOT EXISTS shared_loss_events/.test(s)) {
      if (!dev.has('shared_loss_events')) { dev.tables.shared_loss_events = []; dev.schema.push({type: 'table', name: 'shared_loss_events', tbl_name: 'shared_loss_events'}); }
      return [];
    }
    const index = /^CREATE (?:UNIQUE )?(INDEX|TRIGGER) IF NOT EXISTS (\w+)/.exec(s);
    if (index && /shared_loss/.test(index[2])) { if (!dev.has(index[2])) dev.schema.push({type: index[1].toLowerCase(), name: index[2], tbl_name: 'shared_loss_events'}); return []; }
    const insert = /^INSERT INTO schema_migrations VALUES \((\d+)/.exec(s);
    if (insert) { dev.tables.schema_migrations.push({version: Number(insert[1]), applied_at: '2026-11-28T00:00:00.000Z'}); return []; }
    if (/^SELECT name FROM sqlite_master WHERE type='table' AND name IN/.test(s)) return ['accounts', 'categories', 'transactions'].map(name => ({name}));
    if (/^PRAGMA integrity_check;?$/.test(s)) return [{integrity_check: 'ok'}];
    if (/^PRAGMA foreign_keys;$/.test(s)) return [{foreign_keys: 1}];
    if (/^PRAGMA foreign_key_check;$/.test(s)) return [];
    if (/^SELECT revision FROM financial_data_revision WHERE id=1;$/.test(s)) return dev.tables.financial_data_revision.map(row => ({revision: row.revision}));
    if (/^SELECT 1$/.test(s) || /^PRAGMA foreign_keys = ON$/.test(s) || /^CREATE TABLE IF NOT EXISTS schema_migrations/.test(s)) return [];
    throw Error('fakeNative: unmodelled SQL: ' + s);
  };
  dev.dump = () => {
    const names = Object.keys(dev.tables).sort();
    const verbatim = {};
    for (const table of ['accounts', 'transactions', 'installment_purchases', 'installment_plan_revisions', 'financial_data_revision', 'schema_migrations'])
      if (dev.tables[table]) verbatim[table] = JSON.parse(JSON.stringify(dev.tables[table]));
    const order = (a, b) => (a.type + a.name < b.type + b.name ? -1 : a.type + a.name > b.type + b.name ? 1 : 0);
    return {tables: Object.fromEntries(names.map(name => [name, sha(JSON.stringify(dev.tables[name]))])),
      rowCounts: Object.fromEntries(names.map(name => [name, dev.tables[name].length])), verbatim,
      schema: dev.schema.map(row => ({...row})).sort(order), androidMetadata: [{locale: 'en_US'}], journalMode: [{journal_mode: 'persist'}],
      databaseSha256: dev.sha(), identity: dev.identity(), files: Object.keys(dev.files)};
  };
  dev.inspect = () => {
    const state = {files: Object.keys(dev.files), metadata: dev.metadata, journal: true, databaseSha256: dev.sha(), identity: dev.identity(),
      jsBinding: dev.jsBinding, pendingOpenAttempts: dev.pending, fileSizes: {'phase5b2_synthetic.db': 618496, 'phase5b2_synthetic.db-journal': 86696}};
    if (dev.faults.incompleteStateAfter && dev.lockReleases > 0) delete state.pendingOpenAttempts;
    return state;
  };
  dev.fileState = withSha => {
    const state = {exists: true, size: 618496, writeVersion: 1, readVersion: 1, walBytes: null, shmBytes: null, journalBytes: 86696, identity: dev.identity(),
      generationId: dev.generation, generationFileName: 'phase5b2_synthetic.db', generationFileIdentity: dev.identity(), platformDefaultJournalMode: 'PERSIST',
      compatibilityWalFlags: null, databaseSha256: withSha ? dev.sha() : null};
    if (dev.faults.incompleteJournalAfter && dev.lockReleases > 0) state.databaseSha256 = null;
    return state;
  };
  return dev;
}
function device() {
  if (!global.__phaseintGateDevice) global.__phaseintGateDevice = createDevice();
  return global.__phaseintGateDevice;
}
const later = (fn, ms = 1) => setTimeout(fn, ms);
const answer = value => new Promise(resolve => later(() => resolve(value)));
const refuse = message => new Promise((_, reject) => later(() => reject(new Error(message))));

/** The native modules one process sees (a fresh object per module registry, i.e. per simulated process). */
function nativeModules() {
  const dev = device();
  const PhaseC3AControl = {
    arrange: async kind => { if (kind !== 'reset') throw Error('fakeNative: arrangement ' + kind); dev.reset(); return JSON.stringify(dev.inspect()); },
    logicalDump: () => answer(JSON.stringify(dev.dump())),
    inspect: () => answer(JSON.stringify(dev.inspect())),
    fileState: withSha => answer(JSON.stringify(dev.fileState(withSha))),
    nativeIntegrity: () => answer(JSON.stringify([{integrity_check: 'ok'}])),
    corruptPage: () => refuse('fakeNative: corruption not modelled'),
    holdExclusiveLock: () => { if (dev.lockHeld) return refuse('Lock already held'); dev.lockHeld = true; return answer(true, 3); },
    releaseLock: () => {
      if (!dev.lockHeld) return answer(false);
      dev.lockHeld = false; dev.lockReleases += 1;
      // The waiting integrity check completes once the lock is gone (late callback), as on API 24.
      const parked = dev.parked.splice(0);
      later(() => { for (const run of parked) run(); }, 50);
      return answer(true);
    },
    processIdentity: () => answer(JSON.stringify({...dev.process, elapsedRealtime: dev.elapsed(), bootCount: dev.bootCount,
      // Gate negative: a process identity the manifest validator must refuse (nothing else in stage A reads it).
      ...(dev.faults.emptyNonceAfterRelease && dev.lockReleases > 0 ? {nonce: ''} : {})})),
    saveIntegrityRestart: json => { dev.files['phaseint-restart.json'] = String(json); return answer(true); },
    readIntegrityRestart: () => (dev.files['phaseint-restart.json'] === undefined ? refuse('phaseint-restart.json (No such file or directory)') : answer(dev.files['phaseint-restart.json'])),
    readHostEvidence: () => {
      const text = dev.external['phasec3a-stageA.json'];
      return text === undefined ? refuse('Host stage A evidence missing') : answer(JSON.stringify({sha256: sha(text), text}));
    },
    hotJournalEvidence: committed => answer(JSON.stringify({journalExists: true, journalBytes: 86696, journalMagic: false, rollbackMode: true,
      databaseSha256: dev.sha(), differsFromCommitted: dev.sha() !== committed, pid: dev.process.pid})),
  };
  const ok = value => answer(value);
  const SmartFinDatabaseLifecycle = {
    acquire: () => (dev.quarantined ? refuse(QUARANTINED) : ok('owner-' + crypto.randomUUID())),
    checkOwner: () => ok(null),
    release: () => ok(null),
    resolveDatabase: () => { dev.jsBinding = dev.generation; dev.pending = 1; return ok(JSON.stringify({status: 'resolved', generationId: dev.generation})); },
    verifyOpenedDatabase: () => ok(JSON.stringify({status: 'verified'})),
    releaseDatabaseBinding: () => { dev.jsBinding = null; dev.pending = 0; return ok(null); },
    classifyOpenFailure: () => ok(JSON.stringify({status: 'refused', code: 'DATABASE_LOST'})),
    quarantine: () => { dev.quarantined = true; return ok(null); },
    discard: () => ok(null),
    confirmFreshInstall: () => ok(null),
  };
  const SQLite = {
    backgroundExecuteSqlBatch: (options, success, error) => {
      const sql = options.executes[options.executes.length - 1].sql;
      const run = () => {
        if (/^PRAGMA integrity_check;?$/.test(String(sql).trim())) dev.integrityPending = false;
        try { success(dev.apply(sql)); } catch (failure) { error(failure); }
      };
      if (/^PRAGMA integrity_check;?$/.test(String(sql).trim()) && dev.lockHeld && dev.faults.busy) { later(() => error(new Error('database is locked (code 5 SQLITE_BUSY)')), 5); return; }
      if (/^PRAGMA integrity_check;?$/.test(String(sql).trim()) && dev.lockHeld) { dev.integrityPending = true; dev.parked.push(run); return; }
      later(run, 2);
    },
  };
  SQLite.executeSqlBatch = SQLite.backgroundExecuteSqlBatch;
  return {PhaseC3AControl, SmartFinDatabaseLifecycle, SQLite};
}
module.exports = {device, nativeModules, sha, QUARANTINED};
