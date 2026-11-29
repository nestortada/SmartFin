// Integrity r1 attempt 6, static gate: Jest configuration of the offline execution of the harness (stageManifest.gate.test.js).
// Every external import of phaseIntegrityHarness.js is mapped to the simulated device (gate/fakeModules.js).
const gate = '<rootDir>/scripts/integrity/r1/attempt6/gate';
module.exports = {
  rootDir: 'C:/sf-integrity-20261122',
  roots: [gate],
  testMatch: ['**/stageManifest.gate.test.js'],
  testEnvironment: 'node',
  transform: {'\\.[jt]sx?$': 'babel-jest'},
  moduleNameMapper: {
    '^react-native$': gate + '/fakeModules.js',
    '^react-native-sqlite-storage$': gate + '/fakeModules.js',
    '^\\./src/database/(sqliteDatabase|managedSQLite|databaseCoordination|databaseLocation)$': gate + '/fakeModules.js',
    '^\\./src/modules/creditCards/database/originalInstallmentRevisions$': gate + '/fakeModules.js',
    '^\\./representativeHistory$': gate + '/fakeModules.js',
  },
};
