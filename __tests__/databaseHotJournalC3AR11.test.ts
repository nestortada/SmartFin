// C3A r11: decision table of the hot-journal recovery (executable specification of SmartFinDatabaseLocation.kt). The
// real Kotlin is checked against the same cases on Android (PhaseC3AProbe r11); the SQLite engine behaviour behind
// 'HOT_JOURNAL' and the rollback is proven with real journals in sqliteHotJournalEngineC3AR11.test.ts. Layer: Node model.
import {
  classifyOpenFailure, JS_OWNER, LEGACY_FILE, resolve, resolveForJs, Unavailable, verifyOpened, withDatabaseFile, workerResult,
  type DeviceState,
} from './helpers/c3a/locationModel';

const IDENTITY = '64768:1001';
const activeMeta = (fileName = LEGACY_FILE, identity: string | null = IDENTITY) => JSON.stringify({
  formatVersion: 1, installationId: '00000000-0000-4000-8000-00000000aaaa', datasetId: '00000000-0000-4000-8000-00000000bbbb',
  locationEpoch: 1, activeGeneration: { generationId: '00000000-0000-4000-8000-00000000cccc', fileName, status: 'active',
    origin: 'legacyAdoption', fileIdentity: identity, recordedAt: '2026-11-21T00:00:00.000Z' } });
const GENERATION = '00000000-0000-4000-8000-00000000cccc';

function device(overrides: Partial<DeviceState> = {}): DeviceState {
  return { metadata: activeMeta(), journal: false, files: new Map([[LEGACY_FILE, IDENTITY]]), metadataWrites: 0, ...overrides };
}
/** inspect answers HOT_JOURNAL until SQLite rolled back (the rollback hook flips it), as the real file would. */
function hotDevice(rollback: DeviceState['rollback'] = () => ({}), overrides: Partial<DeviceState> = {}): DeviceState {
  return device({ inspect: () => 'HOT_JOURNAL', rollback, ...overrides });
}
const refusalOf = (action: () => unknown): Unavailable => {
  try { action(); } catch (error) { if (error instanceof Unavailable) return error; throw error; }
  throw new Error('expected a refusal');
};

describe('C3A r11 — journal caliente: recuperación solo por el dueño exclusivo JS', () => {
  test('2/3/12. base válida con journal caliente: el dueño la recupera con SQLite y obtiene la misma generación', () => {
    const state = hotDevice();
    const active = resolve(state, 'RECOVERY_OWNER', JS_OWNER);
    expect(active).toMatchObject({ fileName: LEGACY_FILE, generationId: GENERATION, fileIdentity: IDENTITY, freshInstall: false });
    expect(state.recoveryOpens).toEqual([LEGACY_FILE]);
    expect(state.metadataWrites).toBe(0);
    const answer = JSON.parse(resolveForJs(hotDevice()));
    expect(answer).toMatchObject({ status: 'open', generationId: GENERATION });
  });

  test('1/6. base válida sin journal: no hay apertura de escritura', () => {
    const state = device();
    expect(resolve(state, 'RECOVERY_OWNER', JS_OWNER).generationId).toBe(GENERATION);
    expect(state.recoveryOpens ?? []).toEqual([]);
  });

  test('16. sin permiso del coordinador (abridores nativos, sin dueño, token nulo o revocado) nunca se abre en escritura', () => {
    for (const [policy, owner] of [['NO_RECOVERY', JS_OWNER], ['RECOVERY_OWNER', undefined], ['RECOVERY_OWNER', { token: null, valid: true }]] as const) {
      const state = hotDevice();
      const refusal = refusalOf(() => resolve(state, policy, owner));
      expect(refusal).toMatchObject({ code: 'DATABASE_RECOVERY_PENDING', retryable: true, recoveryRequired: false });
      expect(state.recoveryOpens ?? []).toEqual([]);
    }
    const revoked = hotDevice();
    expect(() => resolve(revoked, 'RECOVERY_OWNER', { token: 'owner-token', valid: false })).toThrow('Native participant is revoked');
    expect(revoked.recoveryOpens ?? []).toEqual([]);
    // Receivers and the Worker: pending is retryable (WorkManager retry), never a permanent corruption.
    const receiver = hotDevice();
    const pending = refusalOf(() => withDatabaseFile(receiver));
    expect(workerResult(pending)).toBe('retry');
    expect(receiver.recoveryOpens ?? []).toEqual([]);
  });

  test('8/9/7. una recuperación fallida por permisos, almacenamiento, bloqueo o journal aún caliente no se declara corrupción', () => {
    const cases: [string, string, boolean, boolean][] = [
      ['DATABASE_ACCESS_DENIED', 'DATABASE_ACCESS_DENIED', false, true],
      ['DATABASE_IO_ERROR', 'DATABASE_IO_ERROR', false, true],
      ['DATABASE_BUSY', 'DATABASE_BUSY', true, false],
      ['HOT_JOURNAL', 'DATABASE_RECOVERY_PENDING', true, false],
      ['DATABASE_OPEN_FAILED', 'DATABASE_OPEN_FAILED', false, true],
    ];
    for (const [failure, code, retryable, recoveryRequired] of cases) {
      const refusal = refusalOf(() => resolve(hotDevice(() => ({ failure })), 'RECOVERY_OWNER', JS_OWNER));
      expect({ code: refusal.code, retryable: refusal.retryable, recoveryRequired: refusal.recoveryRequired })
        .toEqual({ code, retryable, recoveryRequired });
      expect(refusal.code).not.toBe('DATABASE_INVALID');
    }
  });

  test('5. una base realmente corrupta se sigue rechazando: antes de recuperar o tras el rollback de SQLite', () => {
    const corrupt = device({ inspect: () => 'DATABASE_INVALID' });
    expect(refusalOf(() => resolve(corrupt, 'RECOVERY_OWNER', JS_OWNER))).toMatchObject({ code: 'DATABASE_INVALID', retryable: false, recoveryRequired: true });
    expect(corrupt.recoveryOpens ?? []).toEqual([]);
    const corruptAfter = hotDevice(() => ({ contentAfter: 'DATABASE_INVALID' }));
    expect(refusalOf(() => resolve(corruptAfter, 'RECOVERY_OWNER', JS_OWNER)).code).toBe('DATABASE_INVALID');
    const foreignAfter = hotDevice(() => ({ contentAfter: 'SCHEMA_UNRECOGNIZED' }));
    expect(refusalOf(() => resolve(foreignAfter, 'RECOVERY_OWNER', JS_OWNER)).code).toBe('SCHEMA_UNRECOGNIZED');
  });

  test('15. identidad física distinta: antes de recuperar no se abre; si cambia durante la recuperación se rechaza', () => {
    const swapped = hotDevice(() => ({}), { files: new Map([[LEGACY_FILE, '64768:2002']]) });
    expect(refusalOf(() => resolve(swapped, 'RECOVERY_OWNER', JS_OWNER)).code).toBe('FILE_IDENTITY_MISMATCH');
    expect(swapped.recoveryOpens ?? []).toEqual([]);
    const replacedDuring = hotDevice(() => ({ identityAfter: '64768:3003' }));
    expect(refusalOf(() => resolve(replacedDuring, 'RECOVERY_OWNER', JS_OWNER)).code).toBe('FILE_IDENTITY_MISMATCH');
  });

  test('4/18. base inexistente: perdida, sin apertura ni creación; desaparecida durante la recuperación: perdida', () => {
    const lost = hotDevice(() => ({}), { files: new Map() });
    expect(refusalOf(() => resolve(lost, 'RECOVERY_OWNER', JS_OWNER)).code).toBe('DATABASE_LOST');
    expect(lost.recoveryOpens ?? []).toEqual([]);
    expect(lost.files.size).toBe(0);
    const vanished = hotDevice(() => ({ identityAfter: null }));
    expect(refusalOf(() => resolve(vanished, 'RECOVERY_OWNER', JS_OWNER)).code).toBe('DATABASE_LOST');
  });

  test('14. generación distinta: verifyOpened y la clasificación la rechazan sin recuperar', () => {
    const state = hotDevice();
    expect(refusalOf(() => verifyOpened(state, '00000000-0000-4000-8000-00000000dddd')).code).toBe('GENERATION_CHANGED');
    expect(state.recoveryOpens ?? []).toEqual([]);
  });

  test('verifyOpened (driver ya abierto) y la clasificación de fallos nunca recuperan: pendiente reintentable', () => {
    const state = hotDevice();
    expect(refusalOf(() => verifyOpened(state, GENERATION))).toMatchObject({ code: 'DATABASE_RECOVERY_PENDING', retryable: true, recoveryRequired: false });
    expect(state.recoveryOpens ?? []).toEqual([]);
    // A driver open failure whose file now shows a hot journal is classified as pending, without recovering.
    const fresh = device();
    const id = (JSON.parse(resolveForJs(fresh)) as { attemptId: string }).attemptId;
    fresh.inspect = () => 'HOT_JOURNAL';
    expect(classifyOpenFailure(fresh, id)).toMatchObject({ code: 'DATABASE_RECOVERY_PENDING', retryable: true, recoveryRequired: false });
    expect(fresh.recoveryOpens ?? []).toEqual([]);
  });

  test('17. la resolución no migra ni escribe: solo la adopción única de un legado escribe metadatos', () => {
    const adoption = hotDevice(() => ({}), { metadata: null });
    const active = resolve(adoption, 'RECOVERY_OWNER', JS_OWNER);
    expect(active.fileIdentity).toBe(IDENTITY);
    expect(adoption.metadataWrites).toBe(1);
    expect(adoption.recoveryOpens).toEqual([LEGACY_FILE]);
    const nativeAdoption = hotDevice(() => ({}), { metadata: null });
    expect(refusalOf(() => resolve(nativeAdoption, 'NO_RECOVERY')).code).toBe('DATABASE_RECOVERY_PENDING');
    expect(nativeAdoption.metadataWrites).toBe(0);
    expect(nativeAdoption.metadata).toBeNull();
  });

  test('las negativas de contenido conservan su clasificación; ocupado es reintentable', () => {
    for (const code of ['DATABASE_INVALID', 'DATABASE_EMPTY', 'SCHEMA_UNRECOGNIZED', 'DATABASE_IO_ERROR', 'DATABASE_ACCESS_DENIED', 'DATABASE_OPEN_FAILED'])
      expect(refusalOf(() => resolve(device({ inspect: () => code }), 'NO_RECOVERY'))).toMatchObject({ code, retryable: false, recoveryRequired: true });
    expect(refusalOf(() => resolve(device({ inspect: () => 'DATABASE_BUSY' }), 'NO_RECOVERY'))).toMatchObject({ code: 'DATABASE_BUSY', retryable: true, recoveryRequired: false });
    const refused = JSON.parse(resolveForJs(hotDevice(() => ({ failure: 'HOT_JOURNAL' }))));
    expect(refused).toEqual({ status: 'refused', code: 'DATABASE_RECOVERY_PENDING', retryable: true, recoveryRequired: false });
  });
});
