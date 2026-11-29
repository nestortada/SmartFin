// C3A r9 (DIAGNÓSTICO): comprobaciones estáticas de la instrumentación sintética antes de compilar. Capa: Node (texto de las
// fuentes sintéticas, del archivo de producción y de los runners). No ejecuta Android ni sustituye la ejecución diagnóstica.
type Fs = { readFileSync: (f: string, e: 'utf8') => string };
const fs = require('node:fs') as Fs;
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: string) => { digest: (e: 'hex') => string } } };
export {};

const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const PROBE = read('scripts/c3a/PhaseC3AProbe.kt');
const DIAGNOSTIC = read('scripts/c3a/phaseC3ADiagnosticR9.js');
const HARNESS = read('scripts/c3a/phaseC3AHarness.js');
const PRODUCTION_REMINDERS = read('android/app/src/main/java/com/smartfin/SmartFinSubscriptionRemindersModule.kt');
const RUNNER = read('scripts/c3a/run-android-c3a-r9.ps1');
const RUNNER_R8 = read('scripts/c3a/run-android-c3a-r8.ps1');
const DIAG_RUNNER = read('scripts/c3a/run-c3a-diagnostic-r9.ps1');
const PREPARE = read('scripts/c3a/prepare-android-c3a-r9.cjs');
const adapt = require('../scripts/c3a/adaptR9.cjs') as {
  adaptRemindersModule: (t: string) => { text: string; insertions: Array<{ at: number; text: string }>; restored: string };
  adaptHarnessJsx: (t: string) => { text: string; insertions: Array<{ at: number; text: string }> };
  strip: (t: string, i: Array<{ at: number; text: string }>) => string;
};

const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw Error('Marker not found: ' + start);
  return text.slice(from, to);
};
const PHYSICAL = between(PROBE, 'object PhaseC3APhysical {', '\nclass PhaseC3APackage');
const CONTROL_R9 = between(PROBE, '  // ─── C3A r9 (DIAGNOSIS ONLY): physical captures', '\n}\n');
const code = (text: string) => text.replace(/\/\/.*$/gm, '').replace(/\/\*\*[\s\S]*?\*\//g, '');

describe('C3A r9 — la sonda Kotlin es la de r8 más inserciones puras', () => {
  test('quitar los tres bloques r9 devuelve exactamente la sonda r8 (SHA-256 fijado)', () => {
    const r8 = PROBE.replace('import android.os.SystemClock\n', '')
      .replace(PROBE.slice(PROBE.indexOf('\n/**\n * C3A r9 (DIAGNOSIS ONLY). Physical captures'), PROBE.indexOf('\nclass PhaseC3APackage')), '')
      .replace('\n' + CONTROL_R9 + '\n', '');
    expect(sha(r8)).toBe('550b86987fdab6239c3430c3a7a36709e17d462383817d3801ed547228e91896');
  });
});

describe('C3A r9 — las capturas físicas no abren SQLite ni escriben el archivo medido', () => {
  test('solo E/S de archivo: ninguna apertura, consulta, PRAGMA, checkpoint, VACUUM ni cambio de diario', () => {
    expect(code(PHYSICAL)).not.toMatch(/openDatabase|rawQuery|execSQL|PRAGMA|checkpoint|VACUUM|journal_mode|REINDEX|enableWriteAheadLogging|\.close\(\)/i);
    expect(code(PHYSICAL)).toContain('val bytes = file.readBytes()');
  });
  test('las únicas escrituras van a la copia nueva, al registro y al marcador, en directorios del paquete sintético', () => {
    const writes = [...code(PHYSICAL).matchAll(/(\w+)\.(writeBytes|writeText|appendText|delete)\(/g)].map(m => `${m[1]}.${m[2]}`);
    expect(writes.sort()).toEqual(['copy.writeBytes', 'marker.delete', 'marker.writeText']);
    // The only append is the capture log, in the package's external capture directory.
    expect(code(PHYSICAL).match(/appendText\(/g)).toHaveLength(1);
    expect(PHYSICAL).toContain('File(directory(context), "captures.jsonl").appendText(value.toString() + "\\n")');
    expect(PHYSICAL).toContain('File(context.getExternalFilesDir(null), "phasec3a-physical")');
    expect(PHYSICAL).toContain('check(!copy.exists()) { "Capture copy exists" }');
  });
  test('desarmada por defecto, limitada al paquete y a nombres sintéticos, y nunca lanza hacia el llamador', () => {
    expect(PHYSICAL).toContain('if (!armed(context)) return null');
    expect(PHYSICAL).toContain('check(context.packageName == "com.smartfin.snapshot5b2.tests")');
    expect(PHYSICAL).toContain('private val SYNTHETIC = Regex("(phase5b2_synthetic|c3a-exp-[abc])\\\\.db")');
    expect(between(PHYSICAL, 'fun capture(', '@Synchronized private fun record(')).toMatch(/try \{\s*record\([\s\S]*\} catch \(error: Exception\) \{/);
  });
  test('dentro de una conexión abierta solo captura en reposo; con transacción activa o -wal la captura se omite y se registra', () => {
    expect(PHYSICAL).toContain('if (connection != null && connection.isOpen && (connection.inTransaction() || wal.exists()))');
    expect(PHYSICAL).toContain('.put("skipped", if (wal.exists()) "wal-present" else "transaction-active")');
  });
  test('cada captura registra proceso, nonce, reloj monotónico, identidad, tamaño, hashes, cabecera, diarios, conexión, generación, componente y resultado', () => {
    for (const field of ['"pid"', '"nonce"', '"elapsedRealtimeNanos"', '"statBefore"', '"statAfter"', '"size"', '"sha256"', '"pageSize"', '"pages"',
      '"header"', '"sidecars"', '"connection"', '"metadata"', '"component"', '"stack"', '"result"', '"locale"', '"stable"'])
      expect(PHYSICAL).toContain(`.put(${field}`);
  });
});

describe('C3A r9 — experimentos y apertura directa', () => {
  test('cada modo abre solo su copia sintética con los flags declarados', () => {
    expect(CONTROL_R9).toContain('"a" -> SQLiteDatabase.OPEN_READWRITE\n');
    expect(CONTROL_R9).toContain('"b" -> SQLiteDatabase.OPEN_READONLY\n');
    expect(CONTROL_R9).toContain('"c" -> SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS\n');
    expect(CONTROL_R9).toContain('val file = File(directory(), "c3a-exp-$mode.db")');
    expect(CONTROL_R9.match(/SQLiteDatabase\.openDatabase\(/g)).toHaveLength(1);
  });
  test('misma configuración y lectura que la ruta de producción, con una captura tras cada paso', () => {
    const experiment = between(CONTROL_R9, '@ReactMethod fun physicalExperiment(', '@ReactMethod fun physicalDirect(');
    const order = ['cap("before")', 'SQLiteDatabase.openDatabase(file.path, null, flags, SmartFinDatabaseLocation.KEEP_FILE)', 'cap("afterOpen", db)',
      'db.setForeignKeyConstraintsEnabled(true)', 'cap("afterConfigure", db)', 'SmartFinFinancialDeletion.state(db)', 'cap("afterRead", db,', 'db.close()', 'cap("afterClose")'];
    const positions = order.map(step => experiment.indexOf(step));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });
  test('la apertura directa llama al withDatabase de producción con la lectura de recuperación, sin receptor', () => {
    expect(CONTROL_R9).toContain('SmartFinSubscriptionRemindersModule.withDatabase(context) { db -> SmartFinFinancialDeletion.state(db)?.optString("phase") ?: "none" }');
    expect(CONTROL_R9).not.toMatch(/recoveryBroadcast|SmartFinSubscriptionRecoveryReceiver\(\)|sendBroadcast/);
  });
  test('las copias se preparan con la base cerrada y sin vínculo JS, y son idénticas byte a byte al origen', () => {
    const copies = between(CONTROL_R9, '@ReactMethod fun physicalPrepareCopies(', '/**\n   * One open-mode experiment');
    expect(copies).toContain('check(SmartFinDatabaseLocation.openJsBinding() == null)');
    expect(copies).toContain('check(source.isFile && !File(source.path + "-wal").exists())');
    expect(copies).toContain('check(sha(target) == sha(source))');
  });
});

describe('C3A r9 — adaptación de withDatabase: inserciones puras, mismo orden de producción', () => {
  const adapted = adapt.adaptRemindersModule(PRODUCTION_REMINDERS);
  const body = (text: string) => between(text, 'fun <T> withDatabase(context: Context, permit', '\n    }\n');
  test('siete capturas; quitarlas devuelve el archivo byte a byte', () => {
    expect(adapted.insertions).toHaveLength(7);
    expect(adapted.restored).toBe(PRODUCTION_REMINDERS);
    expect(adapt.strip(adapted.text, adapted.insertions)).toBe(PRODUCTION_REMINDERS);
  });
  test('las sentencias de withDatabase (resolución, apertura, configuración, bloque, cierre) siguen en el mismo orden y sin cambios', () => {
    const statements = (text: string) => body(text).replace(/PhaseC3APhysical\.capture\([^)]*\)(; )?/g, '').replace(/\.also \{ {2}\}/g, '')
      .split('\n').map(line => line.trim()).filter(Boolean);
    expect(statements(adapted.text)).toEqual(statements(PRODUCTION_REMINDERS));
  });
  test('cada paso de la apertura nativa tiene su captura, en el orden de la operación', () => {
    const labels = [...body(adapted.text).matchAll(/"withDatabase\.(\w+)"/g)].map(m => m[1]);
    expect(labels).toEqual(['beforeResolve', 'refused', 'afterResolve', 'afterOpen', 'afterConfigure', 'afterBlock', 'afterClose']);
    expect(body(adapted.text)).toMatch(/try \{ db\.close\(\) \}\n\s+catch \(error: Exception\) \{[^\n]+\}\n\s+PhaseC3APhysical\.capture\(context, "withDatabase\.afterClose", file\)/);
  });
  test('un ancla ausente o repetida detiene la adaptación (no se adapta un archivo distinto del auditado)', () => {
    expect(() => adapt.adaptRemindersModule(PRODUCTION_REMINDERS.replace('      if (!file.exists()) return null\n', ''))).toThrow('anchor found 0 times');
    expect(() => adapt.adaptRemindersModule(PRODUCTION_REMINDERS + PRODUCTION_REMINDERS)).toThrow('anchor found 2 times');
  });
  test('Harness.jsx: importación y despacho de las campañas de diagnóstico antes del despacho C3A, reversibles', () => {
    const jsx = "import {runPhaseC3A} from './phaseC3AHarness';\nasync function run(campaign) {\n  if(campaign.startsWith('phasec3a-')) { await runPhaseC3A(campaign,{owned,seed,record,control,backup}); return; }\n}\n";
    const result = adapt.adaptHarnessJsx(jsx);
    expect(result.text.indexOf("startsWith('phasec3adiag-')")).toBeLessThan(result.text.indexOf("startsWith('phasec3a-')"));
    expect(adapt.strip(result.text, result.insertions)).toBe(jsx);
  });
});

describe('C3A r9 — las campañas C3A r8 no cambian; el diagnóstico va aparte', () => {
  test('phaseC3AHarness.js es exactamente el de r8 y no conoce las campañas de diagnóstico', () => {
    expect(sha(HARNESS)).toBe('43adb260dad17728b8e2aaa6e4acbff97a5cde0faf9b8e480f487610d54378d7');
    expect(HARNESS).not.toContain('phasec3adiag');
  });
  test('las campañas de diagnóstico no usan el prefijo phasec3a- y no afirman que la base quede igual', () => {
    expect(DIAGNOSTIC).toContain("export const PHASE_C3A_DIAGNOSTIC_CAMPAIGNS = ['phasec3adiag-stage', 'phasec3adiag-verify'];");
    const verify = between(DIAGNOSTIC, 'async function runVerify(d) {', '\n}\n');
    expect(verify).not.toMatch(/sha256 === |databaseSha256 === |changed the database/);
    expect(code(DIAGNOSTIC)).not.toMatch(/VACUUM|wal_checkpoint|journal_mode\s*=|REINDEX|executeSql\(\s*['"`](?:UPDATE|INSERT|DELETE|CREATE|DROP)/i);
  });
  test('orden de la verificación: espera a la recuperación nativa, captura antes de JS, apertura directa, apertura JS, cierre y experimentos', () => {
    const verify = between(DIAGNOSTIC, 'async function runVerify(d) {', '\n}\n');
    const order = ['await settle(d, proc)', "capture('stageB.beforeJsCheck')", 'c3a.physicalDirect()', "capture('stageB.afterDirect')",
      'await openSmartFinDatabase();', "capture('stageB.afterJsVerify')", 'await closeSmartFinDatabase();', "capture('stageB.afterJsClose')", 'c3a.physicalExperiment(mode)'];
    const positions = order.map(step => verify.indexOf(step));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });
  test('la etapa A demuestra que la captura es inerte antes de preparar las copias', () => {
    const stage = between(DIAGNOSTIC, 'async function runStage(d) {', '\n}\n');
    expect(stage).toContain("check(selfcheck.sha256 === closed.sha256 && JSON.stringify(selfcheck.statAfter) === JSON.stringify(closed.statBefore),");
    expect(stage.indexOf("capture('stageA.selfcheck')")).toBeLessThan(stage.indexOf('c3a.physicalPrepareCopies()'));
  });
});

describe('C3A r9 — runners y preparación', () => {
  const normalize = (text: string) => text.split('\n').filter(line => !line.startsWith('#')).join('\n')
    .replace(/c3a-r9/g, 'c3a-rN').replace(/c3a-r8/g, 'c3a-rN').replace(/C3A r[89]/g, 'C3A rN').replace(/20261115|20261110/g, 'DATE');
  test('el runner de campaña r9 es el de r8 más las dos campañas de diagnóstico (autorizadas, limpieza de la etapa A, datos preservados en B)', () => {
    const r9 = normalize(RUNNER).replace("'phasec3adiag-stage','phasec3adiag-verify',", '').replace("'phasec3adiag-verify',", '').replace('^phasec3adiag-stage$|', '');
    expect(r9).toBe(normalize(RUNNER_R8));
    expect(RUNNER).toContain('if($LASTEXITCODE -ne 0){throw "ADB failed: $($Arguments -join \' \'): $response"}');
  });
  test('el runner de diagnóstico solo ejecuta el par de diagnóstico, verifica la terminación y no sobrescribe ni reinicia', () => {
    const campaigns = [...DIAG_RUNNER.matchAll(/-Campaign '([^']+)'/g)].map(m => m[1]);
    expect(campaigns).toEqual(['phasec3adiag-stage', 'phasec3adiag-verify']);
    expect(DIAG_RUNNER).toContain("if(Test-Path -LiteralPath $out){throw 'Diagnostic evidence exists; do not overwrite'}");
    expect(DIAG_RUNNER).toContain("if($pidAfter){throw \"Stage A process still alive after force-stop: $pidAfter\"}");
    const commands = DIAG_RUNNER.split('\n').filter(line => !line.startsWith('#')).join('\n');
    expect(commands).not.toMatch(/reboot|pm clear|pm uninstall|com\.smartfin[^.]|run-all|wipe/);
    expect(commands).toContain('& node "$tools/phaseC3APhysicalR9.cjs" "$evidence"');
  });
  test('la preparación parte de r8 auditado, solo admite la instrumentación y prueba la reversibilidad de cada cambio', () => {
    expect(PREPARE).toContain("attestationSha256: '50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d'");
    expect(PREPARE).toContain("if (JSON.stringify(modified) !== JSON.stringify([PROBE])) throw Error('r9 tree modifies files beyond the synthetic probe: '");
    expect(PREPARE).toContain("if (strip(probeR9, probeInsertions) !== probeR8) throw Error('Removing the probe insertions does not restore r8');");
    expect(PREPARE).toContain("if (!read(checkout, 'scripts/c3a/phaseC3AHarness.js').equals(read(R8.workspace, 'phaseC3AHarness.js'))) throw Error('The C3A harness differs from r8');");
    expect(PREPARE).toContain("record.phase = 'C3A r9';");
    expect(PREPARE).toContain("fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});");
  });
});
