// C3A r10: herramientas del reinicio real del HONOR (API 35), v2. Capa: Node, con evidencia FABRICADA en esta prueba
// (incluidas variantes deliberadamente incorrectas). No es evidencia de ningún dispositivo: no conecta ni reinicia nada.
// Contrato: verify-reboot-r10-api35-v2.cjs separa la conclusión A (recuperación tras un reinicio real) de la B (receptor de
// BOOT_COMPLETED) y recalcula el estado de observación desde los archivos; reevaluate-reboot-r10-api35.cjs nunca escribe
// dentro de la evidencia de un intento; el runner del intento 2 exige el consentimiento antes de tocar el dispositivo y
// decide la observabilidad antes del reinicio.
type Fs = {
  readFileSync: { (f: string, e: 'utf8'): string; (f: string): Uint8Array };
  writeFileSync: (f: string, d: string | Uint8Array, o?: { flag: string }) => void; existsSync: (f: string) => boolean;
  mkdtempSync: (p: string) => string; mkdirSync: (p: string, o: { recursive: boolean }) => void;
  rmSync: (f: string, o: { recursive: boolean; force: boolean }) => void; unlinkSync: (f: string) => void;
};
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...parts: string[]) => string };
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: Uint8Array | string) => { digest: (e: 'hex') => string } } };
const { spawnSync } = require('node:child_process') as { spawnSync: (c: string, a: string[], o: { encoding: 'utf8' }) => { status: number | null; stderr: string } };
export {};

type Json = Record<string, unknown>;
interface Verdict {
  approved: boolean;
  conclusionA: { status: string; failures: string[] };
  conclusionB: { status: string; reason: string };
  observation: { status: string; staleLinesIgnored: number; freshLines: number; reasons: string[] };
}
const v2 = require('../scripts/c3a/verify-reboot-r10-api35-v2.cjs') as { verdict: (dir: string) => Verdict };
const reevaluation = require('../scripts/c3a/reevaluate-reboot-r10-api35.cjs') as { reevaluate: (dir: string) => { conclusionA: { status: string }; conclusionB: { status: string } } };

const AT = '2026-11-15T19:51:31.000Z';
const UPTIME_AFTER = 149.6;
const BOOT_START = Date.parse(AT) / 1000 - UPTIME_AFTER;
const PID_B = 13571;
const line = (offset: number, pid: number, message: string) => `${(BOOT_START + offset).toFixed(3)}  u0_a292  ${pid}  ${pid + 9} I SmartFin5E3: ${message}`;
const RECEIVER = (pid = PID_B, offset = 30) => [line(offset, pid, 'receiver.start:android.intent.action.BOOT_COMPLETED'), line(offset + 0.1, pid, 'receiver.recover:none')];
const NATIVE = [{ event: 'cleanup.acquired' }, { event: 'participant.independent' }, { event: 'connection:{"journal":"truncate"}' }];
const JS = [{ event: 'owner.acquired' }, { event: 'participant.borrowed' }, { event: 'owner.released' }];

interface Scenario {
  stageA: Json; stageB: Json; before: Json; after: Json; prodA: Json; prodB: Json;
  observation: Json | null; receiver: string[] | null; activity: string[] | null;
}
function base(): Scenario {
  const proc = (nonce: string, pid: number, bootCount: number) => ({ name: 'runtime', passed: true, evidence: { process: { nonce, pid, bootCount } } });
  const binding = { managed: true, generationId: '1abc1a27-2b11-4842-adc7-8070c8168b9c', fileName: 'phase5b2_synthetic.db' };
  return {
    stageA: { campaign: 'phasec3a-restart-stage', passed: true, cases: [{ name: 'isolation', passed: true }, proc('nonce-a', 29102, 19),
      { name: 'restart-stage', passed: true, evidence: { binding: { ...binding, fileIdentity: null }, identity: '65050:171545' } }] },
    stageB: { campaign: 'phasec3a-reboot-verify', passed: true, cases: [{ name: 'isolation', passed: true }, proc('nonce-b', PID_B, 20),
      { name: 'device-reboot-same-generation', passed: true, evidence: { binding: { ...binding, fileIdentity: '65050:171545' }, identity: '65050:171545' } }],
    events: [...JS] },
    before: { serial: 'AXCC6R3919012932', api: '35', model: 'CRT-NX3', userState: 'State: RUNNING_UNLOCKED', bootId: 'b9b3f7b9', bootCount: '19',
      uptime: '62802.52 153085.46', syntheticPid: '29102' },
    after: { at: AT, serial: 'AXCC6R3919012932', api: '35', model: 'CRT-NX3', userState: 'State: RUNNING_UNLOCKED', bootId: 'ed66ba74', bootCount: '20',
      uptime: `${UPTIME_AFTER} 509.24`, syntheticPid: '' },
    prodA: { unchanged: true }, prodB: { unchanged: true },
    observation: { version: 2, status: 'not_observed', captureOk: true, sourceVisible: true, bootStartEpoch: BOOT_START },
    receiver: [], activity: [],
  };
}
const roots: string[] = [];
function write(s: Scenario): string {
  const dir = fs.mkdtempSync(join(tmpdir(), 'smartfin-c3a-r10-reboot35-'));
  roots.push(dir);
  for (const sub of ['phasec3a-restart-stage', 'phasec3a-reboot-verify', 'reboot']) fs.mkdirSync(join(dir, sub), { recursive: true });
  const put = (file: string, value: unknown) => fs.writeFileSync(join(dir, file), typeof value === 'string' ? value : JSON.stringify(value));
  put('phasec3a-restart-stage/result.json', s.stageA);
  put('phasec3a-reboot-verify/result.json', s.stageB);
  put('phasec3a-restart-stage/production-package-unchanged.json', s.prodA);
  put('phasec3a-reboot-verify/production-package-unchanged.json', s.prodB);
  const stageASha = crypto.createHash('sha256').update(fs.readFileSync(join(dir, 'phasec3a-restart-stage/result.json'))).digest('hex');
  put('reboot/before.json', { ...s.before, stageASha256: stageASha });
  put('reboot/after.json', s.after);
  if (s.observation) put('reboot/observation.json', s.observation);
  if (s.receiver) put('reboot/boot-receiver-observe.txt', s.receiver.join('\n'));
  if (s.activity) put('reboot/boot-activitymanager-synthetic.txt', s.activity.join('\n'));
  return dir;
}
const run = (mutate: (s: Scenario) => void = () => undefined) => { const s = base(); mutate(s); return v2.verdict(write(s)); };
const cases = (s: Json) => s.cases as Array<{ name: string; passed: boolean; evidence?: Json }>;
const confirmed = (s: Scenario, pid = PID_B) => {
  s.receiver = RECEIVER(pid); s.observation = { ...s.observation, status: 'confirmed' };
  s.stageB.events = [...NATIVE, ...JS];
};
afterAll(() => { for (const dir of roots) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows */ } } });

describe('C3A r10 — veredicto v2 del reinicio del HONOR: observación del receptor (conclusión B)', () => {
  test('1. receptor observado tras BOOT_COMPLETED en el proceso de la etapa B y abierto con permiso del coordinador', () => {
    const v = run(s => confirmed(s));
    expect(v.observation.status).toBe('confirmed');
    expect(v.conclusionB.status).toBe('confirmed');
    expect(v.conclusionA.status).toBe('approved');
  });
  test('2. receptor no observado (solo receiver.start, sin receiver.recover): not_observed y B no demostrada', () => {
    const v = run(s => { s.receiver = [RECEIVER()[0]!]; });
    expect(v.observation.status).toBe('not_observed');
    expect(v.conclusionB.status).toBe('not_demonstrated');
  });
  test('3. logcat sin resultados con la fuente visible: not_observed, nunca una prueba de que el receptor no corrió', () => {
    const v = run();
    expect(v.observation.status).toBe('not_observed');
    expect(v.conclusionB).toEqual(expect.objectContaining({ status: 'not_demonstrated' }));
  });
  test('4. fuente de logs no disponible (sonda previa al reinicio negativa): unavailable', () => {
    const v = run(s => { s.observation = { ...s.observation, sourceVisible: false, status: 'unavailable' }; });
    expect(v.observation.status).toBe('unavailable');
    expect(v.conclusionB.status).toBe('not_demonstrated');
    expect(v.conclusionA.status).toBe('approved');
  });
  test('5. archivos de observación vacíos pero creados: nunca una observación positiva', () => {
    const v = run(s => { s.receiver = []; s.activity = []; s.observation = { ...s.observation, status: 'confirmed' }; });
    expect(v.observation.status).toBe('incomplete'); // lo declarado (confirmed) no coincide con lo bruto
    expect(v.conclusionB.status).toBe('not_demonstrated');
  });
  test('6. captura incompleta: archivos ausentes (intento 1) o captura fallida', () => {
    expect(run(s => { s.receiver = null; s.activity = null; }).observation.status).toBe('incomplete');
    expect(run(s => { s.observation = { ...s.observation, captureOk: false, status: 'incomplete' }; }).observation.status).toBe('incomplete');
    expect(run(s => { s.observation = { status: 'not_observed' }; }).observation.reasons).toContain('observation record is not version 2');
  });
  test('7. receptor en otro proceso: B no demostrada (su apertura no es observable)', () => {
    const v = run(s => confirmed(s, 4444));
    expect(v.observation.status).toBe('confirmed');
    expect(v.conclusionB.status).toBe('not_demonstrated');
    expect(v.conclusionB.reason).toContain('another process');
  });
  test('8. apertura nativa sin permiso del coordinador: B fallida y A fallida (apertura insegura)', () => {
    const v = run(s => { confirmed(s); s.stageB.events = [{ event: 'connection:{"journal":"truncate"}' }, ...JS]; });
    expect(v.conclusionB.status).toBe('failed');
    expect(v.conclusionA.failures).toContain('A database connection without a preceding coordinator permit');
    expect(v.approved).toBe(false);
  });
  test('9. apertura nativa anterior a JS sin componente identificado: no se atribuye al receptor', () => {
    const v = run(s => { s.stageB.events = [...NATIVE, ...JS]; });
    expect(v.conclusionB.status).toBe('not_demonstrated');
    expect(v.conclusionA.status).toBe('approved');
  });
  test('18. eventos de un arranque anterior: se ignoran y no confirman el nuevo arranque', () => {
    const stale = run(s => { s.receiver = RECEIVER(PID_B, -600); });
    expect(stale.observation).toEqual(expect.objectContaining({ status: 'not_observed', staleLinesIgnored: 2, freshLines: 0 }));
    const claimed = run(s => { s.receiver = RECEIVER(PID_B, -600); s.observation = { ...s.observation, status: 'confirmed' }; s.stageB.events = [...NATIVE, ...JS]; });
    expect(claimed.observation.status).toBe('incomplete');
    expect(claimed.conclusionB.status).toBe('not_demonstrated');
  });
});

describe('C3A r10 — veredicto v2: recuperación tras el reinicio real (conclusión A)', () => {
  test('10. identificador de arranque sin cambio: rechazada', () => {
    expect(run(s => { s.after.bootId = s.before.bootId; }).conclusionA.failures).toContain('boot_id unchanged: no real reboot');
  });
  test('11. reinicio no demostrado (boot_count y uptime): rechazada', () => {
    const v = run(s => { s.after.bootCount = '19'; s.after.uptime = '70000 1'; });
    expect(v.conclusionA.failures).toEqual(expect.arrayContaining(['boot_count did not increase', 'Uptime did not restart']));
  });
  test('12. teléfono sin desbloquear: rechazada', () => {
    expect(run(s => { s.after.userState = 'State: RUNNING_LOCKED'; }).conclusionA.failures).toContain('The phone was not unlocked after the reboot');
  });
  test('13. datos financieros distintos (el registro del dispositivo falla): rechazada', () => {
    const v = run(s => { s.stageB.passed = false; cases(s.stageB)[2]!.passed = false; });
    expect(v.conclusionA.status).toBe('failed');
    expect(v.conclusionA.failures).toContain('Stage B not passed');
  });
  test('14. generación distinta: rechazada', () => {
    const v = run(s => { (cases(s.stageB)[2]!.evidence!.binding as Json).generationId = '22222222-2222-4222-8222-222222222222'; });
    expect(v.conclusionA.failures).toContain('Generation changed across the reboot');
  });
  test('15. evidencia faltante: rechazada', () => {
    const s = base(); const dir = write(s); fs.unlinkSync(join(dir, 'reboot/after.json'));
    expect(v2.verdict(dir).conclusionA.failures).toContain('Evidence missing: reboot/after.json');
  });
  test('16. A aprobada y B no demostrada (el caso del intento 1, con la observación ausente)', () => {
    const v = run(s => { s.receiver = null; s.activity = null; s.observation = { uid: '10292', receiverStart: false }; s.stageB.events = [...NATIVE, ...JS]; });
    expect(v.conclusionA.status).toBe('approved');
    expect(v.conclusionB.status).toBe('not_demonstrated');
    expect(v.approved).toBe(true);
  });
  test('17. A rechazada aunque B esté confirmada', () => {
    const v = run(s => { confirmed(s); (cases(s.stageB)[2]!.evidence as Json).identity = '65050:999'; });
    expect(v.conclusionB.status).toBe('confirmed');
    expect(v.conclusionA.status).toBe('failed');
    expect(v.approved).toBe(false);
  });
  test('otro dispositivo, otro proceso u evidencia de la etapa A alterada: rechazada', () => {
    expect(run(s => { s.after.serial = 'emulator-5554'; }).conclusionA.failures).toContain('Not the authorized HONOR');
    expect(run(s => { (cases(s.stageB)[1]!.evidence!.process as Json).nonce = 'nonce-a'; }).conclusionA.failures).toContain('Same Application.onCreate nonce: not a new process');
    const s = base(); const dir = write(s);
    fs.writeFileSync(join(dir, 'phasec3a-restart-stage/result.json'), JSON.stringify({ ...s.stageA, tampered: true }));
    expect(v2.verdict(dir).conclusionA.failures).toContain('Stage A evidence changed after the reboot');
  });
});

describe('C3A r10 — protección de evidencias y autorización', () => {
  test('19. no se sobrescribe evidencia: veredicto v2 existente y reevaluación dentro del intento', () => {
    const dir = write(base());
    fs.writeFileSync(join(dir, 'verdict-v2.json'), '{}');
    const verdictRun = spawnSync('node', ['scripts/c3a/verify-reboot-r10-api35-v2.cjs', dir], { encoding: 'utf8' });
    expect(verdictRun.status).not.toBe(0);
    expect(verdictRun.stderr).toContain('Verdict exists; do not overwrite');
    const inside = spawnSync('node', ['scripts/c3a/reevaluate-reboot-r10-api35.cjs', dir, join(dir, 'reboot', 'x.json')], { encoding: 'utf8' });
    expect(inside.stderr).toContain('Refusing to write inside the attempt evidence');
    expect(fs.existsSync(join(dir, 'reboot', 'x.json'))).toBe(false);
    expect(reevaluation.reevaluate(dir).conclusionA.status).toBe('approved'); // lectura pura
  });
  test('20. el runner del intento 2 exige el consentimiento presencial antes de cualquier operación y decide la observabilidad antes del reinicio', () => {
    const source = fs.readFileSync('scripts/c3a/run-c3a-reboot-r10-api35-attempt2.ps1', 'utf8');
    const code = source.split(/\r?\n/).filter(text => !/^\s*#/.test(text));
    const index = (pattern: RegExp) => code.findIndex(text => pattern.test(text));
    const gate = index(/if\(-not \(\$OwnerReady -and \$RebootAuthorized\)\)\{throw/);
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(index(/New-Item|& adb|& "\$tools/));
    expect(index(/Observation source unavailable for the synthetic app: stopping BEFORE the reboot/)).toBeLessThan(index(/^& adb -s \$Serial reboot$/));
    expect(code.filter(text => /adb -s \$Serial reboot/.test(text))).toHaveLength(1);
    expect(source).toContain("-cne 'AXCC6R3919012932'");
    expect(source).toContain('/reboot-api35-attempt2');
    expect(source).not.toMatch(/Set-Content -LiteralPath "\$evidence\/reboot\/boot-/);
    expect(source).toContain('write-boot-observation-r10.ps1');
    expect(source).toContain('verify-reboot-r10-api35-v2.cjs');
  });
});
