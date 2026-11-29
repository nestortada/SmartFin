// C3A r2 (D-1) driver patch for react-native-sqlite-storage 6.0.1 (SQLitePlugin.java). Fail closed if the layout changes.
// 1. Option `smartfinOpenExisting: true` (sent by SmartFin only for an already registered generation) opens the file
//    with OPEN_READWRITE WITHOUT CREATE_IF_NECESSARY: a missing file is a refusal, never a new empty database. The same
//    flags are reused by the driver's lock workaround reopen.
// 2. The driver never lets Android's DefaultDatabaseErrorHandler delete a database reported as corrupt.
// Without the option the driver behaves exactly as before (fresh installation and every other caller).
const ANCHORS = [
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
function patchSQLiteOpenExisting(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const normalized = source.replace(/\r\n/g, '\n');
  const applied = ANCHORS.filter(([, replacement]) => normalized.includes(replacement));
  if (applied.length === ANCHORS.length && ANCHORS.every(([, replacement]) => normalized.split(replacement).length === 2)) return source;
  if (applied.length !== 0 || normalized.includes('SmartFin: a registered generation') ||
      normalized.includes('SmartFin: OPEN_READWRITE alone') || ANCHORS.some(([anchor]) => normalized.split(anchor).length !== 2))
    throw new Error('Unsupported SQLite driver open layout; open-existing patch not applied');
  let result = normalized;
  for (const [anchor, replacement] of ANCHORS) result = result.replace(anchor, () => replacement);
  return result.replace(/\n/g, newline);
}
module.exports = { patchSQLiteOpenExisting };
