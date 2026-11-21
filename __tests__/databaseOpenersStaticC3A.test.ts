// C3A: inventario estático de aperturas SQLite. Falla si aparece una apertura nueva que salte el resolvedor
// (nombre fijo, getDatabasePath fuera de SmartFinDatabaseLocation, o una apertura no inventariada).
const fs = require('node:fs') as {
  readdirSync: (dir: string, options: { recursive: boolean }) => string[]; readFileSync: (file: string, encoding: 'utf8') => string;
};
const { join } = require('node:path') as { join: (...parts: string[]) => string };

const read = (root: string, extension: RegExp) => fs.readdirSync(root, { recursive: true })
  .filter(name => extension.test(name))
  .map(name => ({ name: name.replace(/\\/g, '/'), text: fs.readFileSync(join(root, name), 'utf8') }));
const kotlin = read('android/app/src/main/java/com/smartfin', /\.kt$/);
const typescript = read('src', /\.tsx?$/);
const occurrences = (files: { name: string; text: string }[], pattern: RegExp) =>
  files.flatMap(file => (file.text.match(new RegExp(pattern.source, 'g')) ?? []).map(() => file.name)).sort();

describe('C3A — todas las aperturas SQLite pasan por el resolvedor o son copias privadas inventariadas', () => {
  test('getDatabasePath y el nombre smartfin.db solo existen en SmartFinDatabaseLocation (Kotlin)', () => {
    expect(occurrences(kotlin, /getDatabasePath\(/)).toEqual(['SmartFinDatabaseLocation.kt']);
    expect(occurrences(kotlin, /"smartfin\.db"/)).toEqual(['SmartFinDatabaseLocation.kt']);
    expect(occurrences(kotlin, /openOrCreateDatabase|SQLiteOpenHelper|Room\./)).toEqual([]);
  });

  test('aperturas nativas inventariadas: activa solo tras resolver; el resto son copias privadas', () => {
    expect(occurrences(kotlin, /SQLiteDatabase\.openDatabase\(/)).toEqual([
      'SmartFinBackupCsv.kt', 'SmartFinBackupCsv.kt', // snapshot privada
      'SmartFinDatabaseLocation.kt', // C3A r2: inspección de contenido, solo lectura, sin localizar ni borrar
      // C3A r11: recuperación de un journal caliente por SQLite (API 28+ y anterior), solo bajo el dueño exclusivo JS.
      'SmartFinDatabaseLocation.kt', 'SmartFinDatabaseLocation.kt',
      'SmartFinLocalSnapshot.kt', 'SmartFinLocalSnapshot.kt', 'SmartFinLocalSnapshot.kt', // origen resuelto + copia + descarte
      'SmartFinSubscriptionRemindersModule.kt', // withDatabase tras SmartFinDatabaseLocation.resolve
    ]);
    const reminders = kotlin.find(file => file.name === 'SmartFinSubscriptionRemindersModule.kt')!.text;
    expect(reminders.indexOf('SmartFinDatabaseLocation.resolve(')).toBeGreaterThan(-1);
    expect(reminders.indexOf('SmartFinDatabaseLocation.resolve(')).toBeLessThan(reminders.indexOf('SQLiteDatabase.openDatabase('));
    const snapshot = kotlin.find(file => file.name === 'SmartFinLocalSnapshot.kt')!.text;
    expect(snapshot).toContain('val source = SmartFinDatabaseLocation.activeFile(context');
    const location = kotlin.find(file => file.name === 'SmartFinDatabaseLocation.kt')!.text;
    expect(location).toContain('SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY or SQLiteDatabase.NO_LOCALIZED_COLLATORS, KEEP_FILE)');
    // The active database is never handed to Android's default (deleting) corruption handler.
    expect(reminders).toContain('SQLiteDatabase.OPEN_READWRITE,SmartFinDatabaseLocation.KEEP_FILE)');
    expect(snapshot).toContain('SQLiteDatabase.openDatabase(source.path, null, SQLiteDatabase.OPEN_READONLY, SmartFinDatabaseLocation.KEEP_FILE)');
  });

  test('C3A r11: la apertura de recuperación de un journal caliente está acotada y coordinada', () => {
    const location = kotlin.find(file => file.name === 'SmartFinDatabaseLocation.kt')!.text;
    const body = (name: string) => {
      const start = location.indexOf(`private fun ${name}(`);
      expect(start).toBeGreaterThan(-1);
      const next = location.indexOf('\n  private fun ', start + 1);
      return location.slice(start, next === -1 ? undefined : next);
    };
    const opener = body('openForJournalRecovery');
    // Las dos aperturas de escritura de este archivo están solo aquí: sin CREATE, sin locale y sin manejador que borre.
    expect(occurrences([{ name: 'opener', text: opener }], /SQLiteDatabase\.openDatabase\(/)).toEqual(['opener', 'opener']);
    expect(occurrences([{ name: 'location', text: location }], /OPEN_READWRITE/)).toEqual(['location']);
    expect(opener).toContain('val flags = SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS');
    expect(opener).toContain('.setErrorHandler(KEEP_FILE)');
    expect(opener).toContain('SQLiteDatabase.openDatabase(file.path, null, flags, KEEP_FILE)');
    expect(opener).toContain('.setJournalMode("PERSIST")');
    expect(location).not.toMatch(/CREATE_IF_NECESSARY|deleteDatabase\(|\.delete\(\)|execSQL|PRAGMA journal_mode|writeBytes|RandomAccessFile/);
    // Solo la recuperación abre en escritura; exige el dueño exclusivo JS y su permiso vigente antes de abrir.
    expect(occurrences([{ name: 'location', text: location }], /openForJournalRecovery\(/)).toEqual(['location', 'location']);
    const recover = body('recoverHotJournal');
    expect(recover).toContain('if (policy != Policy.RECOVERY_OWNER || owner == null || owner.token == null) throw refusal("DATABASE_RECOVERY_PENDING")');
    expect(recover.indexOf('SmartFinDatabaseCoordinator.assertParticipant(owner)')).toBeLessThan(recover.indexOf('openForJournalRecovery(file)'));
    expect(recover.indexOf('openForJournalRecovery(file)')).toBeLessThan(recover.indexOf('if (identity(file) != before)'));
    expect(recover).toContain('inspect(file)?.let { code -> throw refusal(pendingIfHot(code)) }');
    // Un journal solo se considera caliente con la evidencia de SQLite y de los archivos; nunca se convierte en corrupción.
    expect(body('sqliteFailure')).toContain('is SQLiteReadOnlyDatabaseException -> if (hasHotJournal(file)) HOT_JOURNAL else "DATABASE_OPEN_FAILED"');
    expect(body('sqliteFailure')).toContain('is SQLiteDatabaseCorruptException -> "DATABASE_INVALID"');
    // verifyOpened (driver ya abierto) y la clasificación de fallos nunca recuperan.
    const verify = location.slice(location.indexOf('fun verifyOpened('), location.indexOf('fun verifyOpenedForJs('));
    expect(verify).not.toContain('recoverHotJournal');
    expect(verify).not.toContain('requireContent');
    expect(location.slice(location.indexOf('private fun classifyAttempt('))).not.toMatch(/recoverHotJournal|requireContent/);
    // El módulo entrega el permiso del dueño al resolvedor; los abridores nativos usan NO_RECOVERY sin permiso.
    const module = kotlin.find(file => file.name === 'SmartFinDatabaseLifecycleModule.kt')!.text;
    expect(module).toContain('SmartFinDatabaseCoordinator.withParticipant(token) { owner -> SmartFinDatabaseLocation.resolveForJs(context, owner) }');
    const reminders = kotlin.find(file => file.name === 'SmartFinSubscriptionRemindersModule.kt')!.text;
    expect(reminders).toContain('SmartFinDatabaseLocation.resolve(context, SmartFinDatabaseLocation.Policy.NO_RECOVERY).file');
  });

  test('JS: el driver solo se abre en sqliteLifecycle y con el nombre resuelto; ningún abridor usa el nombre fijo', () => {
    expect(occurrences(typescript, /\bopenDatabase\(/)).toEqual(['database/sqliteLifecycle.ts']);
    expect(occurrences(typescript, /openConfirmedSQLiteConnection\(/)).toEqual(['database/sqliteDatabase.ts', 'database/sqliteLifecycle.ts']);
    const open = typescript.find(file => file.name === 'database/sqliteDatabase.ts')!.text;
    expect(open).toContain('name: resolution.binding.fileName');
    expect(open.indexOf('resolveSmartFinDatabase(owner)')).toBeLessThan(open.indexOf('openConfirmedSQLiteConnection('));
    // La constante histórica sigue exportada por compatibilidad, pero ningún abridor la usa.
    expect(occurrences(typescript, /SMARTFIN_DATABASE_NAME/)).toEqual(['database/index.ts', 'database/sqliteSchema.ts']);
  });

  test('el driver no usa rutas que reabran o creen bases por nombre (attach, delete, asset import, lock workaround)', () => {
    const all = typescript.map(file => file.text).join('\n');
    expect(all).not.toMatch(/androidLockWorkaround|createFromLocation|\.attach\(|deleteDatabase\(/);
  });
});
