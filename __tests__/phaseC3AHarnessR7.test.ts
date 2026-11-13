// C3A r7: static and host-side checks of the synthetic Android harness (scripts/c3a) after splitting the corrupted-file case
// of D-5 into its own campaign process (phasec3a-driver-open-corrupt). They catch configuration errors before compiling;
// they do NOT replace the Android run. Capa: Node (texto del arnés, runners y verificador de cobertura del host).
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
const HARNESS = fs.readFileSync('scripts/c3a/phaseC3AHarness.js', 'utf8');
const RUNTIME = fs.readFileSync('scripts/c3a/phaseC3ADriverRuntime.js', 'utf8');
const RUN_ALL = fs.readFileSync('scripts/c3a/run-all-c3a-r7.ps1', 'utf8');
const RUN_ALL_R6 = fs.readFileSync('scripts/c3a/run-all-c3a-r6.ps1', 'utf8');
const RUNNER = fs.readFileSync('scripts/c3a/run-android-c3a-r7.ps1', 'utf8');
const IDENTITY = fs.readFileSync('scripts/c3a/apk-identity-c3a-r7.cjs', 'utf8');
const CHECKER_SOURCE = fs.readFileSync('scripts/c3a/check-coverage-c3a-r7.cjs', 'utf8');
const CHECKER_1A4B = fs.readFileSync('scripts/phase1a4b/r5/check-coverage-r5.cjs', 'utf8');
type Report = { approved: boolean; problems: string[]; c3aCampaigns: string };
const checker = require('../scripts/c3a/check-coverage-c3a-r7.cjs') as {
  check: (dir: string, api: string, scope: 'c3a' | 'all') => Report;
  C3A_RECORDS: Record<string, string[]>; NATIVE_MATRICES: Record<string, number>; TWO_STAGE: Record<string, string>;
  CASES: Record<string, number>; POINTS: Record<string, number>;
};

const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw Error('Marker not found: ' + start);
  return text.slice(from, to);
};
const code = (text: string) => text.replace(/\/\/.*$/gm, '');
const fn = (name: string) => between(HARNESS, `async function ${name}(`, '\n}\n');
const records = (body: string) => [...body.matchAll(/d\.record\('([^']+)'/g)].map(m => m[1]);
const campaignList = () => {
  const literal = between(HARNESS, 'export const PHASE_C3A_CAMPAIGNS = [', '];');
  const refused = between(HARNESS, 'export const PHASE_C3A_REFUSALS = {', '};');
  const kinds = [...refused.matchAll(/'?([a-z-]+)'?: '[A-Z_]+'/g)].map(m => m[1]);
  return literal.replace('...Object.keys(PHASE_C3A_REFUSALS).map(kind => \'phasec3a-refused-\' + kind)', kinds.map(k => `'phasec3a-refused-${k}'`).join(','))
    .match(/'phasec3a-[a-z-]+'/g)!.map(s => s.slice(1, -1));
};
/** PowerShell @('a','b',...) lists inside run-all, in order. */
const psLists = (text: string) => [...text.matchAll(/foreach\(\$(?:campaign|pair) in @\(([^)]*)\)\)/g)].map(m => (m[1] ?? '').match(/'[^']+'/g)!.map(s => s.slice(1, -1)));
const PAIRS: Record<string, string[]> = { adopt: ['phasec3a-js-adopt-stage', 'phasec3a-js-adopt-verify'],
  'adopt-wal': ['phasec3a-js-adopt-wal-stage', 'phasec3a-js-adopt-wal-verify'],
  'same-process': ['phasec3a-js-adopt-same-process', 'phasec3a-js-adopt-same-process-restart'] };
const runAllC3A = (text: string) => psLists(text).flatMap(list => list.flatMap(item => PAIRS[item] ?? [item])).filter(c => c.startsWith('phasec3a-'));
const runAllRegressions = (text: string) => psLists(text).flat().filter(c => !c.startsWith('phasec3a-') && !PAIRS[c]);

// ─── One positive generation per campaign process ────────────────────────────
// Source-order events of a campaign handler: R = the resolver state is reset or forgotten (arrange reset/forget-metadata),
// A = a new generation is persisted outside JS (adoptOnly), O = a production open (seed, openSmartFinDatabase, openBinding,
// withOwned). O … (R|A) … O means a second generation in the same JS process: refused by design (same-process guarantee).
function generationFlow(body: string) {
  const events = [...code(body).matchAll(/c3a\.arrange\('(?:reset|forget-metadata)'\)|c3a\.adoptOnly\(\)|\bd\.seed\(|openSmartFinDatabase\(|openBinding\(|withOwned\(/g)]
    .map(m => (m[0].startsWith('c3a.arrange') ? 'R' : m[0].startsWith('c3a.adoptOnly') ? 'A' : 'O'));
  return { events: events.join(''), secondGeneration: /O[^O]*[RA][^O]*O/.test(events.join('')) };
}
const HANDLERS: Record<string, string> = {
  'phasec3a-js-fresh': 'runFresh', 'phasec3a-js-adopt-stage': 'runAdoptStage', 'phasec3a-js-adopt-verify': 'runAdoptVerify',
  'phasec3a-js-adopt-wal-stage': 'runAdoptStage', 'phasec3a-js-adopt-wal-verify': 'runAdoptVerify',
  'phasec3a-js-adopt-same-process': 'runAdoptSameProcess', 'phasec3a-js-adopt-same-process-restart': 'runAdoptSameProcessRestart',
  'phasec3a-driver-open-existing': 'runDriverOpenExisting', 'phasec3a-driver-open-corrupt': 'runDriverOpenCorrupt', 'phasec3a-stale': 'runStale',
  'phasec3a-capture': 'runCapture', 'phasec3a-init-interrupted': 'runInitInterrupted', 'phasec3a-init-resume': 'runInitResume',
  'phasec3a-restart-stage': 'runRestartStage', 'phasec3a-restart-verify': 'runRestartVerify', 'phasec3a-reboot-verify': 'runRestartVerify',
};
const NEGATIVE_SAME_PROCESS = new Set(['phasec3a-js-adopt-same-process']); // must refuse the second generation

describe('C3A r7 — separación de driver-open-existing y driver-open-corrupt', () => {
  test('la campaña nueva existe, va justo después de driver-open-existing y C3A suma 29 campañas ejecutables', () => {
    const campaigns = campaignList();
    expect(campaigns.indexOf('phasec3a-driver-open-corrupt')).toBe(campaigns.indexOf('phasec3a-driver-open-existing') + 1);
    expect(campaigns.filter(c => c !== 'phasec3a-reboot-verify')).toHaveLength(29);
    expect(HARNESS).toContain("if (campaign === 'phasec3a-driver-open-corrupt') return runDriverOpenCorrupt(d);");
  });

  test('driver-open-existing conserva solo los registros que pueden compartir proceso; el caso de corrupción ya no está ahí', () => {
    const existing = fn('runDriverOpenExisting');
    expect(records(existing)).toEqual(['driver-reports-only-generic-open-failure', 'registered-database-lost-between-resolution-and-open']);
    expect(existing).not.toContain("armRace('race-corrupt')");
    expect(records(fn('runDriverOpenCorrupt'))).toEqual(['registered-database-corrupted-between-resolution-and-open-is-not-lost']);
  });

  test('las aserciones de r6 se conservan byte a byte (registros 1 y 2, y el bloque de corrupción)', () => {
    const rec1 = between(HARNESS, "await d.record('driver-reports-only-generic-open-failure'", "\n  await d.record('registered-database-lost");
    const rec2 = between(HARNESS, "await d.record('registered-database-lost-between-resolution-and-open'", '\n  });\n');
    const block = between(HARNESS, "    await d.seed();\n    await closeSmartFinDatabase();\n    const adopted = await state();\n    armRace('race-corrupt');",
      "    await c3a.arrange('reset');\n    return {code: invalid.code");
    // SHA-256 of the same texts in the audited r6 harness (C:/sf-c3a-r6-20261108/phaseC3AHarness.js).
    expect(sha(rec1)).toBe('5f00f73cea4d9f59a51c214785de94c7824331159243c8d38fdcbcbe667a1e6b');
    expect(sha(rec2)).toBe('c9db1a9b7b07861aed4e735671dafb2fc5f1dae508f888e88c9b554ad01fbf7c');
    expect(sha(block)).toBe('29b60b4553a0e0c996d4819dc88b1cbb18df1fa9b7ff39288b7583361b8afd53');
  });

  test('driver-open-corrupt parte de un proceso limpio: sin apertura de producción, sin generación actual en JS ni vínculo nativo, antes de reset y siembra', () => {
    const corrupt = fn('runDriverOpenCorrupt');
    const precondition = corrupt.indexOf("check(driverRuntime.mode() === 'callback' && currentDatabaseBinding() === undefined,");
    const inherited = corrupt.indexOf("check(inherited.jsBinding === null && inherited.pendingOpenAttempts === 0,");
    const reset = corrupt.indexOf("await c3a.arrange('reset');");
    const clean = corrupt.indexOf('check(clean.files.length === 0 && clean.metadata === null,');
    const seed = corrupt.indexOf('await d.seed();');
    expect(precondition).toBeGreaterThan(0);
    expect(precondition).toBeLessThan(inherited);
    expect(inherited).toBeLessThan(reset);
    expect(reset).toBeLessThan(clean);
    expect(clean).toBeLessThan(seed);
    expect(HARNESS).toContain("import {currentDatabaseBinding, DatabaseResolutionError, invalidateDatabaseGeneration} from './src/database/databaseLocation';");
    // Evidence to verify the result on the host: process identity, seeded generation and identity, corrupted size.
    expect(corrupt).toContain('process: proc, seededGeneration: adopted.metadata.activeGeneration.generationId, seededIdentity: adopted.identity,');
  });

  test('la inicialización y el cierre del driver de r6 no cambian (módulo de runtime idéntico a r6)', () => {
    expect(sha(RUNTIME)).toBe('b453ef4787f2fecd5ca9d5821e29e2a7816ceda3a02ede0be1c21cd32801362f');
    expect(HARNESS).toContain('const driverRuntime = createDriverRuntime(sqliteDriver);');
    expect(code(HARNESS)).not.toMatch(/react-native-sqlite-storage\//);
  });
});

describe('C3A r7 — auditoría de secuencia: una generación positiva por proceso', () => {
  test('ninguna campaña positiva siembra o abre una segunda generación en el mismo proceso', () => {
    const flows = Object.fromEntries(Object.entries(HANDLERS).map(([campaign, handler]) => [campaign, generationFlow(fn(handler))]));
    const violations = Object.entries(flows).filter(([campaign, flow]) => flow.secondGeneration && !NEGATIVE_SAME_PROCESS.has(campaign)).map(([c]) => c);
    expect(violations).toEqual([]);
    // Every dispatched campaign has a handler in this audit (native only runs Kotlin matrices; refused: one refusal).
    for (const campaign of campaignList()) if (campaign !== 'phasec3a-native' && !campaign.startsWith('phasec3a-refused-')) expect(HANDLERS[campaign]).toBeDefined();
    expect(generationFlow(fn('runRefused')).secondGeneration).toBe(false);
  });

  test('la prueba negativa same-process sigue provocando a propósito la segunda generación y exige su rechazo', () => {
    const flow = generationFlow(fn('runAdoptSameProcess'));
    expect(flow.secondGeneration).toBe(true);
    expect(fn('runAdoptSameProcess')).toContain("check(String(error).includes('obsolete database generation'),");
  });

  test('variante incorrecta: el arnés de r6 (corrupción dentro de driver-open-existing) se detecta como segunda generación', () => {
    const r6Like = fn('runDriverOpenExisting') + fn('runDriverOpenCorrupt'); // both records in one process, as in r6
    expect(generationFlow(r6Like).secondGeneration).toBe(true);
    expect(generationFlow(fn('runDriverOpenExisting')).secondGeneration).toBe(false);
    expect(generationFlow(fn('runDriverOpenCorrupt')).secondGeneration).toBe(false);
  });

  test('el único enablePromise directo fuera del runtime es el del constructor heredado, y solo lo usa adopt-stage (sin apertura de producción previa)', () => {
    const legacy = fs.readFileSync('scripts/c3a/phaseC3ALegacyR4.ts', 'utf8');
    expect(legacy.match(/enablePromise\(true\)/g)).toEqual(['enablePromise(true)']);
    expect(HARNESS.match(/buildLegacyInstallation\(/g)).toHaveLength(1);
    const stage = fn('runAdoptStage');
    expect(stage).toContain('await buildLegacyInstallation(');
    expect(generationFlow(stage).events).toBe('R'); // reset only: no production open in that process
  });
});

describe('C3A r7 — runners, manifiesto y verificador de cobertura', () => {
  test('run-all r7 = orden de r6 con driver-open-corrupt tras driver-open-existing; las 32 regresiones sin cambios', () => {
    const r6 = runAllC3A(RUN_ALL_R6);
    const expected = [...r6];
    expected.splice(r6.indexOf('phasec3a-driver-open-existing') + 1, 0, 'phasec3a-driver-open-corrupt');
    expect(runAllC3A(RUN_ALL)).toEqual(expected);
    expect(runAllC3A(RUN_ALL)).toHaveLength(29);
    expect(runAllRegressions(RUN_ALL)).toEqual(runAllRegressions(RUN_ALL_R6));
    expect(runAllRegressions(RUN_ALL)).toHaveLength(32);
    expect(new Set(runAllC3A(RUN_ALL))).toEqual(new Set(campaignList().filter(c => c !== 'phasec3a-reboot-verify')));
  });

  test('detección de campañas incompletas: el runner autoriza todas, la puerta C3A va entre C3A y regresiones y la comprobación final al terminar', () => {
    for (const campaign of [...runAllC3A(RUN_ALL), ...runAllRegressions(RUN_ALL)]) expect(RUNNER).toContain(`'${campaign}'`);
    const gate = RUN_ALL.indexOf('& node "$tools/check-coverage-c3a-r7.cjs" "$Api" c3a');
    expect(gate).toBeGreaterThan(RUN_ALL.indexOf("'phasec3a-restart-verify')){ Invoke-Campaign $campaign }"));
    expect(gate).toBeLessThan(RUN_ALL.indexOf("foreach($campaign in @('phase1a4b-register'"));
    expect(RUN_ALL).toContain('if($LASTEXITCODE -ne 0){throw "C3A coverage gate failed on API $Api; regressions not started"}');
    expect(RUN_ALL.trimEnd().endsWith('if($LASTEXITCODE -ne 0){throw "Final coverage check failed on API $Api"}')).toBe(true);
    expect(RUNNER).toContain('if($report.campaign -ne $Campaign -or -not $report.passed){throw "Synthetic campaign failed: $($report.failure)"}');
    expect(IDENTITY).toContain("'phasec3a-driver-open-corrupt'");
  });

  test('el manifiesto del verificador coincide con el arnés (campañas y nombres de registros)', () => {
    expect(new Set(Object.keys(checker.C3A_RECORDS))).toEqual(new Set(runAllC3A(RUN_ALL)));
    for (const [campaign, handler] of Object.entries(HANDLERS)) {
      if (!checker.C3A_RECORDS[campaign]) continue;
      const expected = campaign === 'phasec3a-restart-verify' ? ['process-restart-same-generation'] : records(fn(handler));
      expect(checker.C3A_RECORDS[campaign]).toEqual(['isolation', 'runtime', ...expected]);
    }
    expect(Object.values(checker.NATIVE_MATRICES).reduce((a, b) => a + b, 0)).toBe(113);
    // The regression tables are verbatim copies of the audited 1a.4B r5 checker (568 cases, 356 failure points).
    // Line endings normalized: the worktree checkout may hold the 1a.4B checker with CRLF (the LF tree holds it with LF).
    const table = (text: string, name: string) => between(text.replace(/\r\n/g, '\n'), `const ${name} = {`, '};');
    expect(table(CHECKER_SOURCE, 'CASES')).toBe(table(CHECKER_1A4B, 'CASES'));
    expect(table(CHECKER_SOURCE, 'POINTS')).toBe(table(CHECKER_1A4B, 'POINTS'));
    expect(Object.values(checker.CASES).reduce((a, b) => a + b, 0)).toBe(568);
    expect(Object.values(checker.POINTS).reduce((a, b) => a + b, 0)).toBe(356);
  });
});

describe('C3A r7 — veredicto negativo si falta evidencia (verificador del host sobre evidencia sintética)', () => {
  let dir: string;
  const write = (campaign: string, report: object, production: object = { unchanged: true }) => {
    fs.mkdirSync(join(dir, campaign), { recursive: true });
    fs.writeFileSync(join(dir, campaign, 'result.json'), JSON.stringify(report));
    fs.writeFileSync(join(dir, campaign, 'production-package-unchanged.json'), JSON.stringify(production));
  };
  const c3aReport = (campaign: string, names = checker.C3A_RECORDS[campaign]!) => ({ campaign, passed: true, config: { api: 24 },
    cases: names.map(name => ({ name, passed: true, evidence: checker.NATIVE_MATRICES[name]
      ? { passed: true, cases: Array.from({ length: checker.NATIVE_MATRICES[name]! }, (_, i) => ({ name: 'c' + i, passed: true })) } : {} })) });
  const complete = () => {
    for (const campaign of Object.keys(checker.C3A_RECORDS)) write(campaign, c3aReport(campaign));
    for (const [folder, pair] of Object.entries(checker.TWO_STAGE)) {
      fs.mkdirSync(join(dir, folder), { recursive: true });
      fs.writeFileSync(join(dir, folder, 'verdict.json'), JSON.stringify({ pair, approved: true, failures: [] }));
    }
  };
  beforeEach(() => { dir = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r7-coverage-')); complete(); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('evidencia C3A completa ⇒ aprobada (29/29)', () => {
    const result = checker.check(dir, '24', 'c3a');
    expect(result.problems).toEqual([]);
    expect(result).toMatchObject({ approved: true, c3aCampaigns: '29/29' });
  });

  test.each([
    ['campaña sin ejecutar', () => fs.rmSync(join(dir, 'phasec3a-driver-open-corrupt'), { recursive: true, force: true }), 'phasec3a-driver-open-corrupt: not executed'],
    ['registro ausente (campaña incompleta)', () => write('phasec3a-driver-open-existing', c3aReport('phasec3a-driver-open-existing', ['isolation', 'runtime', 'driver-reports-only-generic-open-failure'])), 'phasec3a-driver-open-existing: records'],
    ['registro de más (el caso de r6 dentro de existing)', () => write('phasec3a-driver-open-existing', c3aReport('phasec3a-driver-open-existing', [...checker.C3A_RECORDS['phasec3a-driver-open-existing']!, 'registered-database-corrupted-between-resolution-and-open-is-not-lost'])), 'phasec3a-driver-open-existing: records'],
    ['registro fallido', () => { const r = c3aReport('phasec3a-stale'); r.cases[2]!.passed = false; write('phasec3a-stale', r); }, 'phasec3a-stale: failed records'],
    ['resultado de otra campaña', () => write('phasec3a-capture', { ...c3aReport('phasec3a-capture'), campaign: 'phasec3a-stale' }), 'phasec3a-capture: not passed'],
    ['passed=false', () => write('phasec3a-js-fresh', { ...c3aReport('phasec3a-js-fresh'), passed: false, failure: 'x' }), 'phasec3a-js-fresh: not passed'],
    ['otra API', () => write('phasec3a-js-fresh', { ...c3aReport('phasec3a-js-fresh'), config: { api: 35 } }), 'phasec3a-js-fresh: api 35'],
    ['matriz nativa incompleta', () => { const r = c3aReport('phasec3a-native'); (r.cases[2]!.evidence as { cases: unknown[] }).cases.pop(); write('phasec3a-native', r); }, 'phasec3a-native: resolverMatrix not 65/65'],
    ['sin evidencia de com.smartfin', () => fs.rmSync(join(dir, 'phasec3a-capture', 'production-package-unchanged.json'), { recursive: false, force: true }), 'phasec3a-capture: com.smartfin evidence missing'],
    ['com.smartfin cambiado', () => write('phasec3a-capture', c3aReport('phasec3a-capture'), { unchanged: false }), 'phasec3a-capture: com.smartfin metadata changed'],
    ['veredicto del host ausente', () => fs.rmSync(join(dir, 'adopt-wal-twostage'), { recursive: true, force: true }), 'adopt-wal-twostage: host verdict missing'],
    ['veredicto del host no aprobado', () => fs.writeFileSync(join(dir, 'same-process-twostage', 'verdict.json'), JSON.stringify({ pair: 'same-process', approved: false, failures: ['x'] })), 'same-process-twostage: host verdict not approved'],
  ])('%s ⇒ no aprobada', (_label, mutate, problem) => {
    (mutate as () => void)();
    const result = checker.check(dir, '24', 'c3a');
    expect(result.approved).toBe(false);
    expect(result.problems.some(p => p.startsWith(problem as string))).toBe(true);
  });

  test('alcance completo sin las regresiones ⇒ no aprobada (32 sin ejecutar)', () => {
    const result = checker.check(dir, '24', 'all') as Report & { regressionCampaigns: string };
    expect(result.approved).toBe(false);
    expect(result.regressionCampaigns).toBe('0/32');
    expect(result.problems.filter(p => p.endsWith(': not executed'))).toHaveLength(32);
  });

  test('veredicto de dos procesos sin la etapa B ⇒ no aprobado (verify-twostage-r4)', () => {
    const { verdict } = require('../scripts/c3a/verify-twostage-r4.cjs') as { verdict: (...a: string[]) => { approved: boolean; failures: string[] } };
    const stageA = join(dir, 'stageA.json');
    fs.writeFileSync(stageA, JSON.stringify({ campaign: 'phasec3a-js-adopt-stage', passed: true, cases: [] }));
    const result = verdict('adopt', stageA, join(dir, 'missing.json'), join(dir, 'missing-manifest.json'));
    expect(result.approved).toBe(false);
    expect(result.failures).toEqual(expect.arrayContaining(['Stage B evidence missing', 'Two-stage manifest evidence missing']));
  });
});
