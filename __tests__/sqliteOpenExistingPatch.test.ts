// C3A r2 (D-1): driver patch that opens registered generations without CREATE and never deletes a corrupt database.
// `npm ci` runs the postinstall, so the installed driver already carries this patch (and the phase 1.1 recovery patch).
// The patch is therefore exercised on `base`: the installed file with this patch reverted IN MEMORY, proven equal to the
// npm package + recovery patch (helpers/c3a/installedDriverJava.ts). The installed file is never re-patched or written.
export {};
const { patchSQLiteOpenExisting } = require('../scripts/sqliteAndroidOpenExistingPatch') as {
  patchSQLiteOpenExisting: (source: string) => string;
};
import { readInstalledDriverJava, sha256, verifyInstalledDriverJava } from './helpers/c3a/installedDriverJava';
const table = require('./helpers/c3a/driverFidelity.json') as { version: string; files: Record<string, string>; patchedSQLitePluginJava: string };
const RECOVERY_ONLY_SHA256 = table.files['platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java']!;
const fs = require('node:fs') as { readFileSync: (file: string, encoding: 'utf8') => string };
const installedVersion = (JSON.parse(fs.readFileSync('node_modules/react-native-sqlite-storage/package.json', 'utf8')) as { version: string }).version;
const states = verifyInstalledDriverJava(readInstalledDriverJava(), installedVersion, RECOVERY_ONLY_SHA256, table.patchedSQLitePluginJava);
const base = states.recoveryOnly;
const patched = patchSQLiteOpenExisting(base);

test('el parche cambia solo los tres puntos aprobados y es idempotente (LF y CRLF)', () => {
  expect(patched).not.toBe(base);
  expect(patchSQLiteOpenExisting(patched)).toBe(patched);
  expect(patchSQLiteOpenExisting(base.replace(/\n/g, '\r\n'))).toBe(patched.replace(/\n/g, '\r\n'));
  const removed = base.split('\n').filter(line => !patched.split('\n').includes(line));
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
  expect(() => patchSQLiteOpenExisting(base.replace('this.openFlags = openFlags;', 'this.openFlags=openFlags;'))).toThrow('Unsupported');
  expect(() => patchSQLiteOpenExisting(base + base)).toThrow('Unsupported');
  const partial = patched.replace('// SmartFin: a database reported as corrupt is kept for recovery, never deleted by the default handler.\n', '');
  expect(() => patchSQLiteOpenExisting(partial.replace(/new android\.database\.DatabaseErrorHandler\(\) \{[\s\S]*?\}\);/, 'null);'))).toThrow('Unsupported');
});

test('el Java instalado es exactamente paquete npm + recuperación + este parche, sin otras diferencias', () => {
  expect(patched).toBe(states.installed);
  expect(patchSQLiteOpenExisting(states.installed)).toBe(states.installed);
  expect(states.original).not.toContain('SmartFin');
  expect(base).toContain('// SmartFin: release this DBRunner thread\'s abandoned sessions.');
  expect(base).not.toContain('smartfinOpenExisting');
});

describe('el contrato del driver instalado rechaza', () => {
  const pins = [table.version, RECOVERY_ONLY_SHA256, table.patchedSQLitePluginJava] as const;
  // Second layer: even with the final pin replaced by the hash of the forged file, the reconstruction must reject it.
  const forgedPin = (text: string) => verifyInstalledDriverJava(text, pins[0], pins[1], sha256(text));
  const installed = states.installed;
  const keepOnError = 'SQLiteDatabase mydb = SQLiteDatabase.openDatabase(dbfile.getAbsolutePath(), null, openFlags,\n' +
    '                new android.database.DatabaseErrorHandler() {\n' +
    '                    @Override public void onCorruption(SQLiteDatabase corrupt) { }\n' +
    '                });';
  test('1. otra versión del driver', () => {
    expect(() => verifyInstalledDriverJava(installed, '6.0.2', pins[1], pins[2])).toThrow('unreviewed driver version 6.0.2');
  });
  test('2. Java original con una modificación inesperada fuera de las regiones parcheadas', () => {
    const forged = installed.replace('PLUGIN_NAME = "SQLite";', 'PLUGIN_NAME = "SQLitX";');
    expect(forged).not.toBe(installed);
    expect(() => verifyInstalledDriverJava(forged, ...pins)).toThrow('differs from the approved patched file');
    expect(() => forgedPin(forged)).toThrow('reconstructed original differs from the npm package');
  });
  test('3. parche ausente (solo el de recuperación, como deja el postinstall de main)', () => {
    expect(() => verifyInstalledDriverJava(base, ...pins)).toThrow('differs from the approved patched file');
    expect(() => forgedPin(base)).toThrow('open-existing: approved patched region missing');
  });
  test('4. parche aplicado parcialmente', () => {
    const partial = installed.replace(
      '            // SmartFin: a database reported as corrupt is kept for recovery, never deleted by the default handler.\n' +
      '            ' + keepOnError,
      '            SQLiteDatabase mydb = SQLiteDatabase.openDatabase(dbfile.getAbsolutePath(), null, openFlags);');
    expect(partial).not.toBe(installed);
    expect(() => verifyInstalledDriverJava(partial, ...pins)).toThrow('differs from the approved patched file');
    expect(() => forgedPin(partial)).toThrow('open-existing: approved patched region missing');
    const noRecovery = installed.replace('                    // SmartFin: release this DBRunner thread\'s abandoned sessions.\n', '');
    expect(() => forgedPin(noRecovery)).toThrow('recovery: approved patched region missing');
  });
  test('5. parche con una modificación indebida o duplicado', () => {
    for (const forged of [
      installed.replace('if (smartfinExisting && !dbfile.isFile()) {', 'if (false) {'),
      installed.replace('openFlags = SQLiteDatabase.OPEN_READWRITE;\n            }', 'openFlags = SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.CREATE_IF_NECESSARY;\n            }'),
      installed.replace('@Override public void onCorruption(SQLiteDatabase corrupt) { }', '@Override public void onCorruption(SQLiteDatabase corrupt) { corrupt.close(); }'),
    ]) {
      expect(forged).not.toBe(installed);
      expect(() => verifyInstalledDriverJava(forged, ...pins)).toThrow('differs from the approved patched file');
      expect(() => forgedPin(forged)).toThrow('open-existing: approved patched region missing');
    }
    expect(() => forgedPin(installed + installed)).toThrow('duplicated');
  });
  test('6. Java corrupto, convertido o inexistente', () => {
    const truncated = installed.slice(0, Math.floor(installed.length / 2));
    expect(() => verifyInstalledDriverJava(truncated, ...pins)).toThrow('differs from the approved patched file');
    expect(() => forgedPin(truncated)).toThrow('approved patched region missing');
    expect(() => verifyInstalledDriverJava(installed.replace(/\n/g, '\r\n'), ...pins)).toThrow('not the extracted LF file');
    // An invalid byte inside a patched region, as decoded from the file (U+FFFD), and an empty file.
    const invalidByte = installed.replace('"smartfinOpenExisting"', '"smartfin\uFFFDpenExisting"');
    expect(invalidByte).not.toBe(installed);
    expect(() => verifyInstalledDriverJava(invalidByte, ...pins)).toThrow('differs from the approved patched file');
    expect(() => forgedPin(invalidByte)).toThrow('open-existing: approved patched region missing');
    expect(() => verifyInstalledDriverJava('', ...pins)).toThrow('differs from the approved patched file');
    expect(() => readInstalledDriverJava('node_modules/react-native-sqlite-storage/platforms/android/src/main/java/org/pgsqlite/Missing.java')).toThrow('ENOENT');
  });
  test('un pin del estado intermedio distinto también se rechaza', () => {
    expect(() => verifyInstalledDriverJava(installed, pins[0], '0'.repeat(64), pins[2])).toThrow('recovery-only state differs from the audited pin');
  });
});
