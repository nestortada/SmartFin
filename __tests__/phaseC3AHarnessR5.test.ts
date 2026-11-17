// C3A r5 (D-5): static checks of the synthetic Android harness and probe (scripts/c3a). They only run on the device;
// here we pin that they exercise the REAL contract: the driver's generic error, the classified codes, the release of every
// layer, the negative classification case and the Kotlin classification matrix with the same codes as the Kotlin model.
// Capa: Node (análisis estático). La evidencia de comportamiento es la campaña Android.
export {};
const fs = require('node:fs') as { readFileSync: (file: string, encoding: 'utf8') => string };
const probe = fs.readFileSync('scripts/c3a/PhaseC3AProbe.kt', 'utf8');
const harness = fs.readFileSync('scripts/c3a/phaseC3AHarness.js', 'utf8');
const model = fs.readFileSync('__tests__/helpers/c3a/locationModel.ts', 'utf8');
const kotlin = fs.readFileSync('android/app/src/main/java/com/smartfin/SmartFinDatabaseLocation.kt', 'utf8');
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start); const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error('section not found: ' + start);
  return text.slice(from, to);
};

describe('C3A r5 — arnés Android de D-5', () => {
  const campaign = between(harness, 'async function runDriverOpenExisting(d) {', '\nasync function runStale(d) {');

  test('la interceptación solo actúa en la apertura con smartfinOpenExisting, una vez, y luego llama al driver real sin cambios', () => {
    expect(harness).toMatch(/const sqliteDriver = require\('react-native-sqlite-storage'\);/);
    expect(harness).toMatch(/if \(kind && args\[0\] && args\[0\]\.smartfinOpenExisting === true\) \{\s*race\.armed = null;\s*race\.hits \+= 1;/);
    // Only the real driver's own error callback is counted; the race is always disarmed afterwards.
    expect(harness).toContain('const counted = (...failure) => { race.driverErrors += 1; return error?.(...failure); };');
    expect(harness).toContain('return c3a.arrange(kind).then(() => { race.driverCalled = true; return driverOpen.call(sqliteDriver, params, success, counted); });');
    expect(harness.split('.finally(disarmRace)').length - 1).toBe(2);
    expect(harness).toMatch(/return driverOpen\.apply\(sqliteDriver, args\);/);
    expect(harness).toMatch(/const driverOpen = Object\.getPrototypeOf\(sqliteDriver\)\.openDatabase;/);
  });

  test('el driver real solo entrega el error genérico (ruta O3) y no crea el archivo', () => {
    expect(campaign).toContain("missing.message === 'Could not open database' && missing.code === 0");
    expect(campaign).not.toContain('SmartFin: registered database missing');
  });

  test('pérdida entre resolución y apertura: DATABASE_LOST tipado, tres capas liberadas, segundo intento sin bloqueo ni driver, conexión concurrente intacta', () => {
    const lost = between(campaign, "'registered-database-lost-between-resolution-and-open'", "'registered-database-corrupted");
    expect(lost).toContain("armRace('race-delete')");
    expect(lost).toContain('race.hits === 1 && race.driverCalled && race.driverErrors === 1');
    expect(lost).toContain("lost.code === 'DATABASE_LOST' && lost.recoveryRequired === true");
    expect(lost).toContain('afterLost.jsBinding === null && afterLost.pendingOpenAttempts === 0');
    expect(lost).toContain("second.code === 'DATABASE_LOST'");
    expect(lost).toContain('secondMs < 5000');
    expect(lost).toContain("check(race.hits === 1, 'The driver was reached again')");
    expect(lost).toContain("rows.rows.item(0).n === 1, 'The concurrent connection was affected'");
    expect(lost).toContain('!afterLost.files.includes(SYNTHETIC)');
  });

  test('caso negativo en dispositivo: base corrompida en la ruta registrada ⇒ DATABASE_INVALID, nunca DATABASE_LOST; bytes conservados', () => {
    const corrupt = between(campaign, "'registered-database-corrupted-between-resolution-and-open-is-not-lost'", '\n}');
    expect(corrupt).toContain("armRace('race-corrupt')");
    expect(corrupt).toContain("invalid.code === 'DATABASE_INVALID' && invalid.code !== 'DATABASE_LOST'");
    expect(corrupt).toContain('after.identity === adopted.identity');
    expect(corrupt).toContain("after.fileSizes[SYNTHETIC] === 'synthetic C3A r5: not a SQLite database'.length");
    expect(probe).toContain('java.io.FileOutputStream(legacy(), false).use { it.write("synthetic C3A r5: not a SQLite database".toByteArray()) }');
  });

  test('el arnés exige el método nativo nuevo y ejecuta la matriz de clasificación Kotlin', () => {
    expect(harness).toContain("'verifyOpenedDatabase', 'classifyOpenFailure'])");
    expect(harness).toContain("'verifyOpenedMatrix', 'classificationMatrix', 'identityMatrix'");
  });
});

describe('C3A r5 — matriz de clasificación Kotlin (sonda) frente a la especificación', () => {
  const matrix = between(probe, '@ReactMethod fun classificationMatrix(promise: Promise)', '// ─── Concurrency');
  test.each([
    ['registered-file-deleted-is-lost', 'DATABASE_LOST'],
    ['registered-file-replaced-is-identity-mismatch', 'FILE_IDENTITY_MISMATCH'],
    ['registered-file-overwritten-in-place-is-invalid', 'DATABASE_INVALID'],
    ['registered-file-truncated-in-place-is-empty', 'DATABASE_EMPTY'],
    ['registered-file-without-permission-is-access-denied', 'DATABASE_ACCESS_DENIED'],
    ['intact-file-is-open-failed-not-lost', 'DATABASE_OPEN_FAILED'],
    ['generation-changed-after-resolution', 'GENERATION_CHANGED'],
    ['restore-journal-after-resolution', 'RESTORE_PENDING'],
    ['fresh-installation-is-open-failed-never-lost', 'DATABASE_OPEN_FAILED'],
  ])('%s ⇒ %s (código presente en Kotlin y en la especificación)', (name, code) => {
    expect(matrix).toContain(`case("${name}", "${code}"`);
    expect(kotlin).toContain(`"${code}"`);
    // Content codes come from inspect (D-1 rules, same in Kotlin and in the model's inspect hook).
    if (code === 'DATABASE_INVALID' || code === 'DATABASE_EMPTY') expect(model).toContain('inspectContent(state, attempt.fileName)');
    else expect(model).toContain(`'${code}'`);
  });
  test('consumo, tentativa desconocida, aislamiento, liberación y límite', () => {
    for (const name of ['other-attempt-keeps-binding-and-record', 'classification-consumed-on-read', 'unknown-attempt-never-lost',
      'release-drops-binding-and-records', 'bounded-evicted-attempt-never-lost'])
      expect(matrix).toContain(`"${name}"`);
    expect(kotlin).toContain('const val MAX_OPEN_ATTEMPTS = 8');
    expect(model).toContain('export const MAX_OPEN_ATTEMPTS = 8;');
  });
  test('cada caso exige metadatos intactos, ningún archivo nuevo y el vínculo y el registro de la tentativa liberados', () => {
    expect(matrix).toContain('sha(metadata()) == metaBefore &&');
    expect(matrix).toContain('filesBefore == listing().toString() && SmartFinDatabaseLocation.pendingOpenAttempts() == 0 &&');
    expect(matrix).toContain('SmartFinDatabaseLocation.openJsBinding() == null && extraPassed');
  });
});

describe('C3A r5 — contrato Kotlin de D-5 (fuente de producción)', () => {
  test('DATABASE_LOST solo por ENOENT tras comprobar generación, archivo e identidad registrados de la tentativa', () => {
    const classify = between(kotlin, 'private fun classifyAttempt(', 'fun classifyOpenFailureForJs(');
    const order = ['journalFile(context).exists()', 'meta.generationId != attempt.generationId', 'attempt.fileIdentity ?: return',
      'meta.fileIdentity != registered', 'Os.stat(file.path)', 'OsConstants.ENOENT -> Unavailable("DATABASE_LOST"'];
    let position = -1;
    for (const step of order) { const next = classify.indexOf(step); expect(next).toBeGreaterThan(position); position = next; }
    expect(classify.match(/DATABASE_LOST/g)).toHaveLength(1);
    expect(classify).not.toMatch(/\.exists\(\)\)\s*return Unavailable\("DATABASE_LOST"/);
  });
  test('la clasificación consume el registro y libera solo el vínculo de esa tentativa; no escribe metadatos ni archivos', () => {
    const entry = between(kotlin, 'fun classifyOpenFailure(context: Context, attemptId: String)', 'private fun classifyAttempt(');
    expect(entry).toContain('attempts.remove(attemptId)');
    expect(entry).toContain('jsBindings.remove(attemptId)');
    const classify = between(kotlin, 'private fun classifyAttempt(', 'fun classifyOpenFailureForJs(');
    expect(classify).not.toMatch(/writeMetadata|\.delete\(|renameTo|openOrCreate|CREATE_IF_NECESSARY|OPEN_READWRITE/);
  });
});
