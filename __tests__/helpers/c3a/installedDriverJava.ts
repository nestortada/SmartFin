// C3A: integrity contract of the installed react-native-sqlite-storage SQLitePlugin.java.
// `npm ci` runs the postinstall (scripts/patchReactNativeSqliteStorage.js), so the installed file already carries the two
// SmartFin patches: phase 1.1 recovery and C3A r2 open-existing. Nothing here writes to node_modules. The earlier states
// are reconstructed in memory by reverting the APPROVED patch text, written literally below and independent of the patch
// scripts. They are checked against pins taken from independent sources:
// - ORIGINAL_DRIVER_JAVA_SHA256: package/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java inside
//   react-native-sqlite-storage-6.0.1.tgz, whose sha512 equals the package-lock.json integrity
//   (sha512-1tDFjrint6X6qSYKf3gDyz+XB+X79jfiL6xTugKHPRtF0WvqMtVgdLuNqZunIXjNEvNtNVEbXaeZ6MsguFu00A==). Verified 2026-11-21.
// - driverFidelity.json `files` (recovery patch only, audited in C3A r5) and `patchedSQLitePluginJava` (both patches).
// Finally the REAL patch functions applied to the reconstructed original must reproduce the installed bytes exactly, so
// any unexpected change anywhere in the file is rejected, not only in the patched regions.
// Requirement: node_modules must come from THIS branch's postinstall (`npm ci` here). A node_modules installed by an older
// postinstall (recovery patch only, as on main before C3A) fails on purpose: it is not the driver the APK compiles.
const fs = require('node:fs') as { readFileSync: (file: string, encoding: 'utf8') => string };
const crypto = require('node:crypto') as {
  createHash: (a: string) => { update: (d: Uint8Array | string) => { digest: (e: 'hex') => string } };
};
const { patchSQLiteAndroidRecovery } = require('../../../scripts/sqliteAndroidRecoveryPatch') as {
  patchSQLiteAndroidRecovery: (source: string) => string;
};
const { patchSQLiteOpenExisting } = require('../../../scripts/sqliteAndroidOpenExistingPatch') as {
  patchSQLiteOpenExisting: (source: string) => string;
};

export const sha256 = (data: Uint8Array | string) => crypto.createHash('sha256').update(data).digest('hex');
export const DRIVER_VERSION = '6.0.1';
export const INSTALLED_DRIVER_JAVA =
  'node_modules/react-native-sqlite-storage/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
export const ORIGINAL_DRIVER_JAVA_SHA256 = 'de5a19e07e84214ca25e7fa1ae27faa3b3248b9db1b67501a742c076fe691a5f';

// [original, patched] for each approved region. Recovery (phase 1.1):
const RECOVERY_BLOCKS: ReadonlyArray<readonly [string, string]> = [[
  `            if (dbq != null && dbq.close) {
                try {
                    closeDatabaseNow(dbname);`,
  `            if (dbq != null && dbq.close) {
                try {
                    // SmartFin: release this DBRunner thread's abandoned sessions.
                    // Native commit flags are preserved; JS command outcome stays unknown.
                    while (this.mydb.inTransaction()) {
                        this.mydb.endTransaction();
                    }
                    closeDatabaseNow(dbname);`,
]];
// Open-existing (C3A r2, D-1):
const OPEN_EXISTING_BLOCKS: ReadonlyArray<readonly [string, string]> = [
  [
    `            this.openFlags = openFlags;
            this.androidLockWorkaround = SQLitePluginConverter.getBoolean(options,"androidLockWorkaround",false);`,
    `            // SmartFin: a registered generation is opened without CREATE (missing file = refusal, never a new database).
            if (SQLitePluginConverter.getBoolean(options,"smartfinOpenExisting",false) &&
                    (this.assetFilename == null || this.assetFilename.length() == 0)) {
                openFlags = SQLiteDatabase.OPEN_READWRITE;
            }
            this.openFlags = openFlags;
            this.androidLockWorkaround = SQLitePluginConverter.getBoolean(options,"androidLockWorkaround",false);`,
  ],
  [
    `            if (dbfile == null) {
                openFlags = SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.CREATE_IF_NECESSARY;
                dbfile = this.getContext().getDatabasePath(dbname);
`,
    `            if (dbfile == null) {
                // SmartFin: OPEN_READWRITE alone (never produced by the driver itself) marks a registered generation.
                boolean smartfinExisting = openFlags == SQLiteDatabase.OPEN_READWRITE && !assetImportRequested;
                openFlags = smartfinExisting ? SQLiteDatabase.OPEN_READWRITE
                    : (SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.CREATE_IF_NECESSARY);
                dbfile = this.getContext().getDatabasePath(dbname);
                if (smartfinExisting && !dbfile.isFile()) {
                    throw new Exception("SmartFin: registered database missing; not created");
                }
`,
  ],
  [
    `            SQLiteDatabase mydb = SQLiteDatabase.openDatabase(dbfile.getAbsolutePath(), null, openFlags);`,
    `            // SmartFin: a database reported as corrupt is kept for recovery, never deleted by the default handler.
            SQLiteDatabase mydb = SQLiteDatabase.openDatabase(dbfile.getAbsolutePath(), null, openFlags,
                new android.database.DatabaseErrorHandler() {
                    @Override public void onCorruption(SQLiteDatabase corrupt) { }
                });`,
  ],
];

function revert(source: string, blocks: ReadonlyArray<readonly [string, string]>, stage: string): string {
  let result = source;
  for (const [original, patched] of blocks) {
    if (result.split(patched).length !== 2) throw new Error(`${stage}: approved patched region missing or duplicated`);
    result = result.replace(patched, () => original);
  }
  return result;
}

export type DriverJavaStates = Readonly<{ installed: string; recoveryOnly: string; original: string }>;

/** Throws unless `installed` is exactly original 6.0.1 + recovery patch + open-existing patch. Memory only. */
export function verifyInstalledDriverJava(
  installed: string, version: string, recoveryOnlySha256: string, patchedSha256: string,
): DriverJavaStates {
  if (version !== DRIVER_VERSION) throw new Error(`unreviewed driver version ${version}`);
  // The file is read as UTF-8: an invalid byte decodes to U+FFFD, which changes the text and therefore its hash.
  // The npm package ships LF; a CR means the file is not the one npm extracted.
  if (installed.includes('\r')) throw new Error('installed driver Java is not the extracted LF file');
  if (sha256(installed) !== patchedSha256)
    throw new Error('installed driver Java differs from the approved patched file (was node_modules installed by the postinstall of this branch?)');
  const recoveryOnly = revert(installed, OPEN_EXISTING_BLOCKS, 'open-existing');
  const original = revert(recoveryOnly, RECOVERY_BLOCKS, 'recovery');
  if (original.includes('SmartFin')) throw new Error('unexpected SmartFin text left in the reconstructed original');
  if (sha256(original) !== ORIGINAL_DRIVER_JAVA_SHA256) throw new Error('reconstructed original differs from the npm package');
  if (sha256(recoveryOnly) !== recoveryOnlySha256) throw new Error('recovery-only state differs from the audited pin');
  // The real postinstall transformation, applied to the reconstructed original, must give the installed bytes exactly.
  if (patchSQLiteAndroidRecovery(original) !== recoveryOnly) throw new Error('recovery patch does not reproduce its state');
  if (patchSQLiteOpenExisting(recoveryOnly) !== installed) throw new Error('open-existing patch does not reproduce the installed file');
  return Object.freeze({ installed, recoveryOnly, original });
}

export function readInstalledDriverJava(file = INSTALLED_DRIVER_JAVA): string {
  return fs.readFileSync(file, 'utf8');
}
