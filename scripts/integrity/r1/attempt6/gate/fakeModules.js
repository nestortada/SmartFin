'use strict';
// Integrity r1 attempt 6, static gate (offline only): the one module that the gate's Jest config maps every external import
// of phaseIntegrityHarness.js to ('react-native', './src/database/*', the revisions helper, './representativeHistory' and
// 'react-native-sqlite-storage'). One instance per module registry = one simulated process.
const {device, nativeModules} = require('./fakeNative');
const {createProduction, createConnection} = require('./fakeSqliteDatabase');
const NativeModules = nativeModules();
const driver = module.exports;
// The harness replaces driver.openDatabase with its tracing wrapper; production (here, the stand-in) calls the property.
driver.openDatabase = (params, success, error) => {
  try { const db = createConnection(NativeModules, device); setTimeout(() => success(db), 2); } catch (failure) { setTimeout(() => error(failure), 2); }
};
const production = createProduction(NativeModules, driver, device);
class DatabaseResolutionError extends Error {
  constructor(code, retryable, recoveryRequired) { super(code); this.code = code; this.retryable = retryable; this.recoveryRequired = recoveryRequired; }
}
Object.assign(module.exports, {
  NativeModules,
  openSmartFinDatabase: production.openSmartFinDatabase,
  closeSmartFinDatabase: production.closeSmartFinDatabase,
  withDatabaseMaintenance: production.withDatabaseMaintenance,
  borrowSQLiteDatabase: db => db,
  DatabaseResolutionError,
  buildOriginalInstallmentRevision: () => { throw Error('fakeModules: not used by the lock/recovery campaigns'); },
  representativeSeedStatements: () => { throw Error('fakeModules: not used by the lock/recovery campaigns'); },
  enablePromise: () => undefined,
});
