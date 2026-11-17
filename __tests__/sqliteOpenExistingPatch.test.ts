// C3A r2 (D-1): driver patch that opens registered generations without CREATE and never deletes a corrupt database.
// Applied to the installed driver source text (which already carries the approved phase 1.1 recovery patch).
export {};
const fs = require('node:fs') as { readFileSync: (file: string, encoding: 'utf8') => string };
const { patchSQLiteOpenExisting } = require('../scripts/sqliteAndroidOpenExistingPatch') as {
  patchSQLiteOpenExisting: (source: string) => string;
};
const installed = fs.readFileSync(
  'node_modules/react-native-sqlite-storage/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java', 'utf8',
).replace(/\r\n/g, '\n');
const patched = patchSQLiteOpenExisting(installed);

test('el parche cambia solo los tres puntos aprobados y es idempotente (LF y CRLF)', () => {
  expect(patched).not.toBe(installed);
  expect(patchSQLiteOpenExisting(patched)).toBe(patched);
  expect(patchSQLiteOpenExisting(installed.replace(/\n/g, '\r\n'))).toBe(patched.replace(/\n/g, '\r\n'));
  const removed = installed.split('\n').filter(line => !patched.split('\n').includes(line));
  expect(removed.map(line => line.trim())).toEqual([
    'openFlags = SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.CREATE_IF_NECESSARY;',
    'SQLiteDatabase mydb = SQLiteDatabase.openDatabase(dbfile.getAbsolutePath(), null, openFlags);',
  ]);
});

test('con smartfinOpenExisting: OPEN_READWRITE sin CREATE y rechazo explícito si el archivo falta', () => {
  expect(patched).toContain('SQLitePluginConverter.getBoolean(options,"smartfinOpenExisting",false)');
  expect(patched).toContain('openFlags = SQLiteDatabase.OPEN_READWRITE;\n            }\n            this.openFlags = openFlags;');
  expect(patched).toContain('boolean smartfinExisting = openFlags == SQLiteDatabase.OPEN_READWRITE && !assetImportRequested;');
  expect(patched).toContain('throw new Exception("SmartFin: registered database missing; not created");');
  // Without the option the driver keeps its original creation behavior (fresh installation).
  expect(patched).toContain(': (SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.CREATE_IF_NECESSARY);');
  // The default handler (which deletes a database reported as corrupt) is never used by the driver open.
  expect(patched).toContain('@Override public void onCorruption(SQLiteDatabase corrupt) { }');
  expect(patched.match(/SQLiteDatabase\.openDatabase\(/g)).toHaveLength(1);
});

test('diseños no revisados, duplicados o parcialmente parcheados fallan en vez de aceptar el parche', () => {
  expect(() => patchSQLiteOpenExisting(installed.replace('this.openFlags = openFlags;', 'this.openFlags=openFlags;'))).toThrow('Unsupported');
  expect(() => patchSQLiteOpenExisting(installed + installed)).toThrow('Unsupported');
  const partial = patched.replace('// SmartFin: a database reported as corrupt is kept for recovery, never deleted by the default handler.\n', '');
  expect(() => patchSQLiteOpenExisting(partial.replace(/new android\.database\.DatabaseErrorHandler\(\) \{[\s\S]*?\}\);/, 'null);'))).toThrow('Unsupported');
});
