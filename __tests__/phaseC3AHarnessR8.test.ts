// C3A r8: comprobaciones estáticas y del host sobre el arnés sintético (scripts/c3a) tras aceptar, en la etapa B de la
// adopción en dos procesos, la adopción anticipada por un abridor nativo de producción. Detectan errores de configuración
// antes de compilar; NO sustituyen la ejecución Android. Capa: Node (texto del arnés, runners y verificador de cobertura).
type Fs = {
  readFileSync: (f: string, e: 'utf8') => string; mkdtempSync: (p: string) => string; mkdirSync: (p: string, o: { recursive: boolean }) => void;
  writeFileSync: (f: string, d: string) => void; rmSync: (f: string, o: { recursive: boolean; force: boolean }) => void;
};
const fs = require('node:fs') as Fs;
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: string) => { digest: (e: 'hex') => string } } };
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
export {};

const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const read = (file: string) => fs.readFileSync(file, 'utf8');
const HARNESS = read('scripts/c3a/phaseC3AHarness.js');
const RULES = read('scripts/c3a/phaseC3AAdoptionR8.js');
const RUN_ALL = read('scripts/c3a/run-all-c3a-r8.ps1');
const RUN_ALL_R7 = read('scripts/c3a/run-all-c3a-r7.ps1');
const RUNNER = read('scripts/c3a/run-android-c3a-r8.ps1');
const RUNNER_R7 = read('scripts/c3a/run-android-c3a-r7.ps1');
const TWO_STAGE = read('scripts/c3a/run-c3a-twostage-r8.ps1');
const TWO_STAGE_R7 = read('scripts/c3a/run-c3a-twostage-r7.ps1');
const PREPARE = read('scripts/c3a/prepare-android-c3a-r8.cjs');
const IDENTITY = read('scripts/c3a/apk-identity-c3a-r8.cjs');
const INVENTORY = read('scripts/c3a/inventory-c3a-r8.cjs');
type Report = { approved: boolean; problems: string[]; c3aCampaigns: string; adoptionScenarios: Record<string, string> };
type Checker = {
  check: (dir: string, api: string, scope: 'c3a' | 'all') => Report;
  C3A_RECORDS: Record<string, string[]>; NATIVE_MATRICES: Record<string, number>; TWO_STAGE: Record<string, string>;
  CASES: Record<string, number>; POINTS: Record<string, number>;
};
const checker = require('../scripts/c3a/check-coverage-c3a-r8.cjs') as Checker;
const checkerR7 = require('../scripts/c3a/check-coverage-c3a-r7.cjs') as Checker;

const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw Error('Marker not found: ' + start);
  return text.slice(from, to);
};
const code = (text: string) => text.replace(/\/\/.*$/gm, '');
const fn = (name: string) => between(HARNESS, `async function ${name}(`, '\n}\n');
const order = (body: string, ...snippets: string[]) => {
  const positions = snippets.map(snippet => body.indexOf(snippet));
  expect(positions.every(position => position >= 0)).toBe(true);
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
};

describe('C3A r8 — la aserción de r7 se sustituye por dos escenarios verificados, no se elimina', () => {
  const verifyBody = code(fn('runAdoptVerify'));
  test('la etapa B decide el escenario ANTES de que JS resuelva nada y lo verifica entero antes de aceptar el registro', () => {
    expect(HARNESS).not.toContain("check(before.metadata === null, 'Resolver metadata appeared before adoption');");
    expect(HARNESS).toContain("import {classifyAdoption, parseObserveLog, recoveryRuns, verifyAdoption} from './phaseC3AAdoptionR8';");
    order(verifyBody, 'assertNewProcess(proc, a.process);', 'await settleNativeRecovery(d, proc);', 'const before = await state();',
      'decision = classifyAdoption({', "if (decision.scenario === 'js') {", 'await openBinding();', 'await withOwned(db => legacyDump(db));',
      'await closeSmartFinDatabase();', 'verifyAdoption(a, evidence, {fileName: SYNTHETIC, walRows: WAL_PENDING_ROWS});', 'return evidence;');
  });
  test('JS solo adopta en el escenario js: adoptOnly queda dentro de esa rama y no hay ninguna otra llamada en la etapa B', () => {
    expect(verifyBody.split('c3a.adoptOnly()')).toHaveLength(2);
    const branch = between(verifyBody, "if (decision.scenario === 'js') {", '\n    }\n');
    expect(branch).toContain('adoption = JSON.parse(await c3a.adoptOnly());');
    expect(branch).toContain("check(adoption.before === before.databaseSha256 && adoption.after === before.databaseSha256, 'Adoption modified the database bytes');");
    expect(branch).toContain('jsAdoptionCalls += 1;');
    expect(verifyBody).toContain('let adoption = null, filesAfterAdoption = null, jsAdoptionCalls = 0;');
  });
  test('cada comprobación de la etapa B de r7 sigue exigida (en el arnés o en las reglas); ninguna desaparece', () => {
    const r7Messages = ['Same Application.onCreate nonce: not a new process', 'Process not created after stage A', 'Same process start time',
      'App data cleared or replaced between stages', 'A JS connection binding survived the previous process', 'Database file replaced between stages: ',
      'Pending WAL frames lost before adoption', 'Database bytes changed between stages', 'Adoption modified the database bytes',
      'Adoption created or removed database files', 'JS opened another generation', 'Financial rows differ from the host stage A evidence',
      'schema_migrations changed', 'financial_data_revision changed', 'WAL row lost: '];
    for (const message of r7Messages) expect(RULES).toContain(message);
    // Las dos que cambian de texto se vuelven más estrictas: metadatos campo a campo y recuento de filas de las 43 tablas.
    expect(RULES).toContain("check(active.status === 'active' && active.origin === 'legacyAdoption'");
    expect(RULES).toContain("check(active.fileName === fileName, label + ' metadata points to another file: ' + active.fileName);");
    expect(RULES).toContain("check(canonical(b.summary.rowCounts) === canonical(a.summary.rowCounts), 'Row counts changed');");
  });
  test('un estado rechazado sigue fallando el registro; el diagnóstico adjunto es de solo lectura y no cambia el veredicto', () => {
    const guard = between(verifyBody, 'let decision;', 'let adoption = null');
    expect(guard).toContain("throw Error(error.message + ' | diagnostic ' + JSON.stringify(await adoptionDiagnostic(a, before, settled.entries, nativeEvents)));");
    const diagnostic = code(fn('adoptionDiagnostic'));
    expect(diagnostic).not.toMatch(/adoptOnly|arrange\(|executeSql|d\.seed/);
    expect(diagnostic).toContain('if (before.metadata === null || before.journal !== false) return diagnostic;');
  });
  test('la etapa A espera a la recuperación nativa en curso y termina sin metadatos, sin vínculo JS y sin diario de restauración', () => {
    const stage = code(fn('runAdoptStage'));
    order(stage, 'const settledAtStart = await settleNativeRecovery(d, proc);', "await c3a.arrange('reset');", 'await buildLegacyInstallation(',
      "check(native.metadata === null && native.jsBinding === null, 'Resolver metadata or JS binding exists after the legacy stage');",
      'const settledAtEnd = await settleNativeRecovery(d, proc);', 'check(final.metadata === null && final.jsBinding === null && final.journal === false,');
    expect(stage).toContain("check(settledAtStart.pending === 0, 'A native recovery is still running at the start of the legacy stage');");
    expect(stage).toContain('observe: settledAtEnd.entries');
  });
  test('la espera es acotada y solo lee el log de observación sintético', () => {
    const settle = code(fn('settleNativeRecovery'));
    expect(settle).toContain('const deadline = Date.now() + 5000;');
    expect(settle).toContain('parseObserveLog(await d.control.observeLog())');
    expect(settle).not.toMatch(/recoveryBroadcast|recoveryEnabled|arrange\(/); // no provoca ni suprime ninguna recuperación
  });
});

describe('C3A r8 — reglas puras, compartidas por dispositivo, host y Jest', () => {
  test('el módulo de reglas no importa nada ni hace E/S; el verificador del host lo carga tal cual', () => {
    expect(code(RULES)).not.toMatch(/\brequire\(|^import |NativeModules|fetch\(|readFileSync/m);
    expect(RULES).toContain('module.exports = {');
    expect(read('scripts/c3a/verify-twostage-r8.cjs')).toContain("require('./phaseC3AAdoptionR8.js')");
    expect(read('scripts/c3a/verify-twostage-r8.cjs')).toContain("require('./verify-twostage-r4.cjs')");
  });
  test('las reglas no dan por hecho qué difusión entrega Android: la acción se lee de la traza y solo se exige que esté registrada', () => {
    const classify = code(between(RULES, 'function classifyAdoption(', '\nfunction firstDifferentTable'));
    expect(classify).not.toContain('BOOT_COMPLETED');
    expect(classify).toContain('RECOVERY_ACTIONS.includes(trace.detail)');
    expect(classify).toContain('const trace = runs.find(run => run.startedAt <= recordedAt && recordedAt <= run.finishedAt);');
  });
});

describe('C3A r8 — el resto de campañas no cambia', () => {
  // SHA-256 (16 primeros hex) de cada manejador en el arnés r7 (b9f49cd4…): idénticos byte a byte en r8.
  const R7_HANDLERS: Record<string, string> = {
    runFresh: 'd22a171b8535471b', runAdoptSameProcess: 'b25216a8ff1e83b1', runAdoptSameProcessRestart: '6af825aecf000c51', runRefused: '7f664e52b442f611',
    runDriverOpenExisting: 'ca88e087b3f1a5f4', runDriverOpenCorrupt: '345c5c89baf18511', runStale: '1d7174f161cda947', runCapture: '088fab77daf78f04',
    runInitInterrupted: '79a90bd57f7518ed', runInitResume: 'd674db89a32e47df', runRestartStage: '64b5abb08ba33d77', runRestartVerify: 'd8565a0289209711',
    runPhaseC3A: '159236174e9a569e', hostStageA: '488594226145da75', financialDump: 'eee1b77efe7f6f97', withOwned: '8fc3a6416ff4a795', openBinding: 'f48834f637b7b208',
  };
  test.each(Object.entries(R7_HANDLERS))('%s idéntico a r7', (name, digest) => { expect(sha(fn(name)).slice(0, 16)).toBe(digest); });
  test('la cabecera (interceptor del driver, runtime, lista de campañas) es idéntica a r7', () => {
    expect(sha(between(HARNESS, 'const c3a = NativeModules', '// ─── C3A r4: adoption of a pre-C3A')).slice(0, 16)).toBe('17331f4e9d34ad5b');
  });
  test('auditoría de orden de inicialización: las únicas exigencias de "sin metadatos" son la etapa A y el paquete recién reiniciado', () => {
    // Fuera de la adopción en dos procesos, ninguna campaña presupone que nadie resolvió antes que JS: o parte de reset
    // (sin base: un abridor nativo NO_RECOVERY no puede crear nada) o compara contra el estado guardado por la etapa previa.
    const owners = HARNESS.split('\n').map((line, index) => ({ line: code(line), index })).filter(item => item.line.includes('metadata === null'))
      .map(item => HARNESS.split('\n').slice(0, item.index + 1).reverse().find(line => /^(?:export )?async function /.test(line))!.replace(/^(?:export )?async function (\w+).*/, '$1'));
    expect(owners).toEqual(['runAdoptStage', 'runAdoptStage', 'adoptionDiagnostic', 'runDriverOpenCorrupt']);
    expect(code(fn('runDriverOpenCorrupt'))).toMatch(/await c3a\.arrange\('reset'\);\s*const clean = await state\(\);\s*check\(clean\.files\.length === 0 && clean\.metadata === null/);
  });
});

describe('C3A r8 — runners, preparación y verificador de cobertura', () => {
  const psLists = (text: string) => [...text.matchAll(/foreach\(\$(?:campaign|pair) in @\(([^)]*)\)\)/g)].map(m => (m[1] ?? '').match(/'[^']+'/g)!.map(s => s.slice(1, -1)));
  const normalize = (text: string) => text.split('\n').filter(line => !line.startsWith('#')).join('\n')
    .replace(/c3a-r8/g, 'c3a-rN').replace(/c3a-r7/g, 'c3a-rN').replace(/twostage-r[78]/g, 'twostage-rN').replace(/C3A r[78]/g, 'C3A rN').replace(/20261110|20261108/g, 'DATE');
  test('run-all r8 ejecuta exactamente las mismas 61 campañas que r7, en el mismo orden y con las mismas puertas', () => {
    expect(psLists(RUN_ALL)).toEqual(psLists(RUN_ALL_R7));
    expect(psLists(RUN_ALL).flat()).toHaveLength(2 + 3 + 21 + 32);
    expect(normalize(RUN_ALL)).toBe(normalize(RUN_ALL_R7));
    expect(RUN_ALL).toContain('& node "$tools/check-coverage-c3a-r8.cjs" "$Api" c3a');
    expect(RUN_ALL).toContain('& node "$tools/check-coverage-c3a-r8.cjs" "$Api" all');
  });
  test('el runner de campaña r8 es el de r7 sobre el workspace r8 (mismas campañas, mismos comandos adb, misma política de detención)', () => {
    expect(normalize(RUNNER)).toBe(normalize(RUNNER_R7));
    expect(RUNNER).toContain("if($Harness -ne 'C:/sf-c3a-r8-20261110'){throw 'Only the C3A r8 synthetic workspace is authorized'}");
    expect(RUNNER).toContain("if(Test-Path -LiteralPath $Output){throw 'Evidence exists; do not overwrite'}");
    expect(RUNNER).toContain('if($LASTEXITCODE -ne 0){throw "ADB failed: $($Arguments -join \' \'): $response"}'); // un código de salida ≠ 0 nunca se ignora
  });
  test('el runner de dos etapas r8 solo cambia el veredicto conjunto: verify-twostage-r8.cjs', () => {
    expect(normalize(TWO_STAGE).replace('verify-twostage-rN.cjs', 'verify-twostage-r4.cjs')).toBe(normalize(TWO_STAGE_R7));
    expect(TWO_STAGE).toContain('& node "$tools/verify-twostage-r8.cjs" $Pair $stageA "$evidence/$stageBCampaign/result.json" "$out/twostage-manifest.json" "$out/verdict.json"');
    expect(TWO_STAGE).toContain('if($LASTEXITCODE -ne 0){throw "Two-stage verdict not approved for $Pair"}');
  });
  test('la preparación r8 parte de r7 auditado, admite solo el arnés y su módulo de reglas y no reutiliza la atestación r7', () => {
    expect(PREPARE).toContain("attestationSha256: '4080b75c263498dc1187fe7820d4fdaf2ca45f61e314dd74556c73c193484cd0'");
    expect(PREPARE).toContain("apkSha256: 'a388eba66cc7723d3593b71f59b054f69e5e73b6f05c0a1962be7369b4244123'");
    expect(PREPARE).toContain("const R8_FILES = {'phaseC3AHarness.js': HARNESS, 'phaseC3AAdoptionR8.js': ADOPTION};");
    expect(PREPARE).toContain("if (JSON.stringify(modified) !== JSON.stringify([HARNESS])) throw Error('r8 tree modifies files beyond the harness: ' + modified.join(', '));");
    expect(PREPARE).toContain("if (JSON.stringify(treeDifferences) !== JSON.stringify(Object.keys(R8_FILES).sort())) throw Error('Workspace tree differs from r7: ' + treeDifferences.join(', '));");
    expect(PREPARE).toContain("return relative === 'source-fingerprints.json' ||"); // la atestación r7 nunca se copia
    expect(PREPARE).toContain("record.phase = 'C3A r8';");
    expect(PREPARE).toContain("fs.writeFileSync(path.join(workspace, 'source-fingerprints.json'), encoded, {flag: 'wx'});");
    expect(PREPARE).toContain("if (harnessText.includes(\"check(before.metadata === null, 'Resolver metadata appeared before adoption');\")) throw Error('The r7 stage B assertion is still in the harness');");
    expect(IDENTITY).toContain("'C3A r7': 'a388eba66cc7723d3593b71f59b054f69e5e73b6f05c0a1962be7369b4244123'"); // el APK r7 se rechaza como r8
    expect(IDENTITY).toContain("'C3A r7': '4080b75c263498dc1187fe7820d4fdaf2ca45f61e314dd74556c73c193484cd0'");
    expect(INVENTORY).toContain("'scripts/c3a/phaseC3AAdoptionR8.js'");
  });
  test('el manifiesto de cobertura r8 es el de r7 (29 campañas C3A, 113 casos Kotlin, 32 regresiones, 568 casos, 356 puntos)', () => {
    expect(checker.C3A_RECORDS).toEqual(checkerR7.C3A_RECORDS);
    expect(checker.NATIVE_MATRICES).toEqual(checkerR7.NATIVE_MATRICES);
    expect(checker.TWO_STAGE).toEqual(checkerR7.TWO_STAGE);
    expect(checker.CASES).toEqual(checkerR7.CASES);
    expect(checker.POINTS).toEqual(checkerR7.POINTS);
  });

  describe('puerta de cobertura sobre evidencia sintética', () => {
    let dir = '';
    const adoption = (scenario: string) => ({ scenario, tables: 43, financialFingerprintSha256: 'f'.repeat(64),
      trace: scenario === 'native-early' ? { component: 'receiver', detail: 'android.intent.action.BOOT_COMPLETED' } : null });
    const verdict = (folder: string, value: object) => {
      fs.mkdirSync(join(dir, folder), { recursive: true });
      fs.writeFileSync(join(dir, folder, 'verdict.json'), JSON.stringify(value));
    };
    beforeEach(() => {
      dir = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r8-coverage-'));
      for (const [campaign, names] of Object.entries(checker.C3A_RECORDS)) {
        fs.mkdirSync(join(dir, campaign), { recursive: true });
        fs.writeFileSync(join(dir, campaign, 'result.json'), JSON.stringify({ campaign, passed: true, config: { api: 35 },
          cases: names.map(name => ({ name, passed: true, evidence: checker.NATIVE_MATRICES[name]
            ? { passed: true, cases: Array.from({ length: checker.NATIVE_MATRICES[name]! }, (_, i) => ({ name: 'c' + i, passed: true })) } : {} })) }));
        fs.writeFileSync(join(dir, campaign, 'production-package-unchanged.json'), JSON.stringify({ unchanged: true }));
      }
      verdict('adopt-twostage', { pair: 'adopt', approved: true, failures: [], adoption: adoption('native-early') });
      verdict('adopt-wal-twostage', { pair: 'adopt-wal', approved: true, failures: [], adoption: adoption('js') });
      verdict('same-process-twostage', { pair: 'same-process', approved: true, failures: [], adoption: null });
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('evidencia completa con el escenario de adopción establecido ⇒ aprobada, y el escenario queda registrado', () => {
      const result = checker.check(dir, '35', 'c3a');
      expect(result.problems).toEqual([]);
      expect(result).toMatchObject({ approved: true, c3aCampaigns: '29/29', adoptionScenarios: { 'adopt-twostage': 'native-early', 'adopt-wal-twostage': 'js' } });
    });
    test.each([
      ['veredicto r4 sin reglas de adopción', { pair: 'adopt', approved: true, failures: [] }, 'adopt-twostage: adoption scenario not established by the host verdict'],
      ['escenario desconocido', { pair: 'adopt', approved: true, failures: [], adoption: { ...adoption('js'), scenario: 'other' } }, 'adopt-twostage: adoption scenario not established by the host verdict'],
      ['volcado incompleto', { pair: 'adopt', approved: true, failures: [], adoption: { ...adoption('js'), tables: 42 } }, 'adopt-twostage: adoption scenario not established by the host verdict'],
      ['adopción anticipada sin traza', { pair: 'adopt', approved: true, failures: [], adoption: { ...adoption('native-early'), trace: null } }, 'adopt-twostage: early native adoption without trace'],
      ['veredicto no aprobado', { pair: 'adopt', approved: false, failures: ['x'], adoption: adoption('js') }, 'adopt-twostage: host verdict not approved'],
    ])('%s ⇒ no aprobada', (_label, value, problem) => {
      verdict('adopt-twostage', value);
      const result = checker.check(dir, '35', 'c3a');
      expect(result.approved).toBe(false);
      expect(result.problems).toContain(problem);
    });
  });
});
