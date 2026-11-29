'use strict';
// Integrity r1 attempt 6, static gate (offline only). A stand-in for the production open path with the observable sequence of
// sqliteDatabase.ts as recorded on API 24 (attempts 4 and 5): permit (acquire), owner check, native resolution, driver open,
// verifyOpenedDatabase, structure check under its receipt, PRAGMA integrity_check under the 10 s 'state verification'
// receipt (expiry: native quarantine), applySchema + migration 4 in a transaction + post checks; on failure the connection
// is discarded (a refused close quarantines again), the error is latched and the permit released. It calls every native
// method and the driver THROUGH the shared objects, so the harness wrappers (installTrace) see each call as on the device.
// It is not production code and proves nothing about production: it only lets the gate execute the harness for real.
const RECEIPT_MS = 10000;
const STRUCTURE = "SELECT name FROM sqlite_master WHERE type='table' AND name IN (?,?,?)";
function createProduction(NativeModules, driver, device) {
  let cached = null, latched = null;
  const life = () => NativeModules.SmartFinDatabaseLifecycle;
  async function receipt(operation, label) {
    let timer;
    try {
      return await Promise.race([operation, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`SQLite ${label} receipt timed out`)), RECEIPT_MS); })]);
    } catch (error) {
      if (error instanceof Error && error.message.endsWith('receipt timed out')) await life().quarantine();
      throw error;
    } finally { clearTimeout(timer); }
  }
  async function withDatabaseMaintenance(operation, borrowed) {
    if (borrowed) return operation(borrowed);
    const token = await life().acquire();
    const permit = Object.freeze({token});
    try { return await operation(permit); } finally { await life().release(token); }
  }
  async function applySchema(db) {
    await db.executeSql('PRAGMA foreign_keys = ON');
    await db.executeSql('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)');
    if (!device().tables.schema_migrations.some(row => row.version === 4))
      await db.transaction(tx => {
        tx.executeSql('CREATE TABLE IF NOT EXISTS shared_loss_events (id TEXT PRIMARY KEY NOT NULL)');
        for (const name of ['idx_shared_loss_participation', 'idx_shared_loss_receipt', 'idx_shared_loss_date', 'idx_shared_loss_related'])
          tx.executeSql(`CREATE INDEX IF NOT EXISTS ${name} ON shared_loss_events(id)`);
        tx.executeSql('CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_loss_reversal ON shared_loss_events(id)');
        tx.executeSql('CREATE TRIGGER IF NOT EXISTS shared_loss_no_update BEFORE UPDATE ON shared_loss_events BEGIN SELECT 1; END');
        tx.executeSql("INSERT INTO schema_migrations VALUES (4, '2026-11-28T00:00:00.000Z')");
      });
  }
  async function openSmartFinDatabase(permit) {
    return withDatabaseMaintenance(async owner => {
      await life().checkOwner(owner.token);
      if (latched) throw latched.error;
      if (cached) return cached;
      await life().resolveDatabase(owner.token);
      device().driverOpens += 1;
      const db = await new Promise((resolve, reject) => driver.openDatabase({name: 'phase5b2_synthetic.db', location: 'default', smartfinOpenExisting: true}, resolve, reject));
      try {
        await life().verifyOpenedDatabase(owner.token, device().generation);
        await receipt(db.executeSql(STRUCTURE, ['accounts', 'categories', 'transactions']), 'structure verification');
        const [first] = await receipt(db.executeSql('PRAGMA integrity_check;'), 'state verification');
        if (first.rows.length !== 1 || first.rows.item(0).integrity_check !== 'ok') throw new Error('SQLite recovery state/integrity check failed');
        await receipt((async () => {
          await applySchema(db);
          const [mode] = await db.executeSql('PRAGMA foreign_keys;');
          const [fk] = await db.executeSql('PRAGMA foreign_key_check;');
          const [integrity] = await db.executeSql('PRAGMA integrity_check;');
          const [revision] = await db.executeSql('SELECT revision FROM financial_data_revision WHERE id=1;');
          if (mode.rows.item(0).foreign_keys !== 1 || fk.rows.length || integrity.rows.item(0).integrity_check !== 'ok' || revision.rows.length !== 1)
            throw new Error('SQLite recovery state/integrity check failed');
        })(), 'state verification');
        device().pending = 0;
        cached = db;
        return db;
      } catch (error) {
        try { await db.close(); device().jsBinding = null; device().pending = 0; } catch { await life().quarantine(); }
        latched = {error};
        throw error;
      }
    }, permit);
  }
  async function closeSmartFinDatabase() {
    if (!cached) return;
    const db = cached;
    cached = null;
    await db.close();
    device().jsBinding = null;
  }
  return {openSmartFinDatabase, closeSmartFinDatabase, withDatabaseMaintenance};
}
/** The connection object the fake driver hands out; every statement goes through NativeModules.SQLite (looked up per call). */
function createConnection(NativeModules, device) {
  const resultSet = rows => ({rows: {length: rows.length, item: index => rows[index]}});
  return {
    executeSql(sql, params) {
      return new Promise((resolve, reject) => NativeModules.SQLite.backgroundExecuteSqlBatch({executes: [{sql: 'SELECT 1', params: []}, {sql, params: params || []}]},
        rows => resolve([resultSet(rows)]), failure => reject(failure)));
    },
    transaction(operation) {
      return new Promise((resolve, reject) => {
        const tx = {executeSql: sql => { device().apply(sql); return Promise.resolve([resultSet([])]); }};
        try { Promise.resolve(operation(tx)).then(() => resolve(), reject); } catch (failure) { reject(failure); }
      });
    },
    readTransaction(operation) { return this.transaction(operation); },
    close() {
      return device().integrityPending ? Promise.reject(new Error('database cannot be closed while a transaction is in progress')) : Promise.resolve();
    },
  };
}
module.exports = {createProduction, createConnection};
