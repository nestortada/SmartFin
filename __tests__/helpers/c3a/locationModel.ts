// C3A — especificación ejecutable de SmartFinDatabaseLocation.kt (solo pruebas, NO es un segundo resolvedor
// de producción). Port línea a línea de la tabla de decisión Kotlin sobre un sistema de archivos simulado,
// para poder probarla en Node. La conformidad del Kotlin real con estos casos se verifica en Android (C4).

export type Policy = 'RECOVERY_OWNER' | 'NO_RECOVERY';
export const LEGACY_FILE = 'smartfin.db';
const GENERATION_FILE = /^smartfin-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.db$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Simulated device state. `files` maps database file name → device:inode identity. Database bytes are never modelled
 *  because the resolver never reads or writes them. */
export type DeviceState = {
  metadata: string | null;
  journal: boolean;
  files: Map<string, string>;
  /** AtomicFile semantics: a failed write leaves the previous content (here: throws before replacing). */
  failNextMetadataWrite?: boolean;
  metadataWrites: number;
  /** C3A r2: content check of SmartFinDatabaseLocation.inspect (null = SmartFin SQLite database). Absent = valid content.
   *  C3A r11: may answer the internal 'HOT_JOURNAL' (read-only refusal with a hot rollback journal on disk). */
  inspect?: (fileName: string) => string | null;
  /** C3A r11: what SQLite's own rollback (recoverHotJournal) leaves: a failure code of the read-write open, the identity
   *  of the path afterwards (absent = unchanged; null = missing) and the read-only check afterwards (absent = valid). */
  rollback?: (fileName: string) => { failure?: string; identityAfter?: string | null; contentAfter?: string | null };
  /** C3A r11: read-write opens performed by the resolver (only the hot-journal recovery may open for writing). */
  recoveryOpens?: string[];
  /** C3A r5: errno of Os.stat on an existing path (absent from `files` = ENOENT). */
  statError?: (fileName: string) => 'EACCES' | 'EPERM' | 'EIO' | null;
  /** C3A r5: File.canRead() && File.canWrite() (absent = true). */
  accessible?: (fileName: string) => boolean;
  /** C3A r5: reading the header throws IOException. */
  readFails?: (fileName: string) => boolean;
  /** C3A r5: process memory of SmartFinDatabaseLocation (JS bindings and open attempts). */
  jsBindings?: Map<string, string>;
  attempts?: Map<string, OpenAttempt>;
};
export type OpenAttempt = { generationId: string; fileName: string; fileIdentity: string | null };
export const MAX_OPEN_ATTEMPTS = 8;
const inspectContent = (state: DeviceState, fileName: string) => state.inspect?.(fileName) ?? null;
/** C3A r11: the coordinator permit handed to the resolver (exclusive owner token present, still valid). */
export type OwnerPermit = { token: string | null; valid: boolean };
export const JS_OWNER: OwnerPermit = { token: 'owner-token', valid: true };
const HOT_JOURNAL = 'HOT_JOURNAL';
const TRANSIENT = new Set(['DATABASE_RECOVERY_PENDING', 'DATABASE_BUSY']);
const refusal = (code: string) => TRANSIENT.has(code) ? new Unavailable(code, true, false) : new Unavailable(code, false, true);
const pendingIfHot = (code: string) => code === HOT_JOURNAL ? 'DATABASE_RECOVERY_PENDING' : code;

/** Port of SmartFinDatabaseLocation.recoverHotJournal (C3A r11). */
function recoverHotJournal(state: DeviceState, fileName: string, policy: Policy, owner: OwnerPermit | undefined) {
  if (policy !== 'RECOVERY_OWNER' || !owner || owner.token === null) throw refusal('DATABASE_RECOVERY_PENDING');
  if (!owner.valid) throw new Error('Native participant is revoked'); // SmartFinDatabaseCoordinator.assertParticipant
  const before = state.files.get(fileName);
  (state.recoveryOpens ??= []).push(fileName);
  const outcome = state.rollback?.(fileName) ?? {};
  if (outcome.failure) throw refusal(pendingIfHot(outcome.failure));
  const after = outcome.identityAfter === undefined ? before : outcome.identityAfter;
  if (after === null || after === undefined) throw refusal('DATABASE_LOST');
  if (after !== before) throw refusal('FILE_IDENTITY_MISMATCH');
  const content = outcome.contentAfter ?? null;
  if (content) throw refusal(pendingIfHot(content));
}

/** Port of SmartFinDatabaseLocation.requireContent (C3A r11). */
function requireContent(state: DeviceState, fileName: string, policy: Policy, owner: OwnerPermit | undefined) {
  const content = inspectContent(state, fileName);
  if (content === null) return;
  if (content === HOT_JOURNAL) { recoverHotJournal(state, fileName, policy, owner); return; }
  throw refusal(content);
}

export class Unavailable extends Error {
  constructor(readonly code: string, readonly retryable: boolean, readonly recoveryRequired: boolean) { super(code); }
}
export type Active = { fileName: string; installationId: string; datasetId: string; generationId: string;
  locationEpoch: number; fileIdentity: string | null; freshInstall: boolean };

let uuidSequence = 0;
const newUuid = () => `00000000-0000-4000-8000-${(++uuidSequence).toString(16).padStart(12, '0')}`;

function writeMetadata(state: DeviceState, value: Record<string, unknown>) {
  if (state.failNextMetadataWrite) { state.failNextMetadataWrite = false; throw new Error('Injected AtomicFile write failure'); }
  state.metadata = JSON.stringify(value);
  state.metadataWrites += 1;
}

type Meta = { installationId: string; datasetId: string; generationId: string; fileName: string; status: string;
  fileIdentity: string | null; locationEpoch: number };

function parse(value: Record<string, unknown>): Meta {
  if (value.formatVersion !== 1) throw new Unavailable('METADATA_UNSUPPORTED', false, true);
  const active = value.activeGeneration as Record<string, unknown> | undefined;
  if (!active || typeof active.fileName !== 'string') throw new Unavailable('METADATA_INVALID', false, true);
  const fileName = active.fileName;
  if (fileName !== LEGACY_FILE && !GENERATION_FILE.test(fileName)) throw new Unavailable('GENERATION_UNRECOGNIZED', false, true);
  const { status, fileIdentity, generationId } = active;
  const { installationId, datasetId, locationEpoch } = value;
  const identity = fileIdentity === null || fileIdentity === undefined ? null : fileIdentity;
  if ((status !== 'initializing' && status !== 'active') || (status === 'active') !== (identity !== null) ||
      typeof locationEpoch !== 'number' || locationEpoch < 1 ||
      typeof installationId !== 'string' || !UUID.test(installationId) || typeof datasetId !== 'string' || !UUID.test(datasetId) ||
      typeof generationId !== 'string' || !UUID.test(generationId) || (identity !== null && typeof identity !== 'string'))
    throw new Unavailable('METADATA_INVALID', false, true);
  return { installationId, datasetId, generationId, fileName, status, fileIdentity: identity as string | null, locationEpoch };
}

function readMetadata(state: DeviceState): Record<string, unknown> | null {
  if (state.metadata === null) return null;
  try { const value: unknown = JSON.parse(state.metadata); if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>; } // like Kotlin JSONObject(text)
  catch { /* corrupt */ }
  throw new Unavailable('METADATA_CORRUPT', false, true);
}

function newMetadata(status: string, origin: string) {
  return { formatVersion: 1, installationId: newUuid(), datasetId: newUuid(), locationEpoch: 1,
    activeGeneration: { generationId: newUuid(), fileName: LEGACY_FILE, status, origin, fileIdentity: null, recordedAt: '2026-10-11T12:00:00.000Z' } };
}
const toActive = (meta: Meta, freshInstall: boolean): Active => ({ fileName: meta.fileName, installationId: meta.installationId,
  datasetId: meta.datasetId, generationId: meta.generationId, locationEpoch: meta.locationEpoch, fileIdentity: meta.fileIdentity, freshInstall });

/** Port of SmartFinDatabaseLocation.resolve (same order of checks). */
export function resolve(state: DeviceState, policy: Policy, owner?: OwnerPermit): Active {
  if (state.journal) throw new Unavailable('RESTORE_PENDING', true, true);
  const recorded = readMetadata(state);
  if (recorded !== null) {
    const meta = parse(recorded);
    if (meta.status === 'initializing') {
      if (policy !== 'RECOVERY_OWNER') throw new Unavailable('NOT_INITIALIZED', false, false);
      return toActive(meta, true);
    }
    const identity = state.files.get(meta.fileName);
    if (identity === undefined) throw new Unavailable('DATABASE_LOST', false, true);
    if (identity !== meta.fileIdentity) throw new Unavailable('FILE_IDENTITY_MISMATCH', false, true);
    requireContent(state, meta.fileName, policy, owner);
    return toActive(meta, false);
  }
  if ([...state.files.keys()].some(name => GENERATION_FILE.test(name))) throw new Unavailable('POINTER_LOST', false, true);
  const legacy = state.files.get(LEGACY_FILE);
  if (legacy !== undefined) {
    requireContent(state, LEGACY_FILE, policy, owner);
    const adopted = newMetadata('active', 'legacyAdoption');
    adopted.activeGeneration.fileIdentity = legacy as unknown as null;
    writeMetadata(state, adopted);
    return toActive(parse(adopted), false);
  }
  if (policy !== 'RECOVERY_OWNER') throw new Unavailable('NOT_INITIALIZED', false, false);
  const fresh = newMetadata('initializing', 'freshInstall');
  writeMetadata(state, fresh);
  return toActive(parse(fresh), true);
}

/** Port of SmartFinDatabaseLocation.confirmFreshInstall (idempotent). */
export function confirmFreshInstall(state: DeviceState, generationId: string) {
  if (state.journal) throw new Unavailable('RESTORE_PENDING', true, true);
  const recorded = readMetadata(state);
  if (recorded === null) throw new Unavailable('METADATA_MISSING', false, true);
  const meta = parse(recorded);
  if (meta.generationId !== generationId) throw new Error('Generation changed during initialization');
  if (meta.status === 'active') return;
  const identity = state.files.get(meta.fileName);
  if (identity === undefined) throw new Error('Initialized database file missing');
  const active = recorded.activeGeneration as Record<string, unknown>;
  writeMetadata(state, { ...recorded, activeGeneration: { ...active, status: 'active', fileIdentity: identity } });
}

/** Port of SmartFinDatabaseLocation.verifyOpened (C3A r2): the opened file is still the expected generation. */
export function verifyOpened(state: DeviceState, generationId: string) {
  if (state.journal) throw new Unavailable('RESTORE_PENDING', true, true);
  const recorded = readMetadata(state);
  if (recorded === null) throw new Unavailable('METADATA_MISSING', false, true);
  const meta = parse(recorded);
  if (meta.generationId !== generationId) throw new Unavailable('GENERATION_CHANGED', false, true);
  const identity = state.files.get(meta.fileName);
  if (identity === undefined) throw new Unavailable('DATABASE_LOST', false, true);
  if (meta.status === 'active') {
    if (identity !== meta.fileIdentity) throw new Unavailable('FILE_IDENTITY_MISMATCH', false, true);
    // C3A r11: never recovers here (the driver connection is open); a hot journal stays pending.
    const content = inspectContent(state, meta.fileName);
    if (content) throw refusal(pendingIfHot(content));
  }
}

/** Port of SmartFinDatabaseLocation.activeFile (capture source). */
export function activeFile(state: DeviceState, expectedGenerationId: string | null): string {
  const active = resolve(state, 'NO_RECOVERY');
  if (expectedGenerationId !== null && active.generationId !== expectedGenerationId) throw new Error('Active generation changed');
  return active.fileName;
}

/** Port of SmartFinSubscriptionWorker's classification of Unavailable. */
export function workerResult(error: Unavailable): 'retry' | 'failure' {
  return error.retryable ? 'retry' : 'failure';
}

/** Port of SmartFinSubscriptionRemindersModule.withDatabase resolution step. */
export function withDatabaseFile(state: DeviceState): string | null {
  try { return resolve(state, 'NO_RECOVERY').fileName; }
  catch (error) { if (error instanceof Unavailable && error.code === 'NOT_INITIALIZED') return null; throw error; }
}

// ─── C3A r5 (D-5): open attempts and classification of a driver open failure ────────────────────────────────
const bindingsOf = (state: DeviceState) => (state.jsBindings ??= new Map());
const attemptsOf = (state: DeviceState) => (state.attempts ??= new Map());
let attemptSequence = 0;

/** Port of SmartFinDatabaseLocation.resolveForJs (C3A r5): each resolution is an attempt with its own binding/record. */
export function resolveForJs(state: DeviceState, owner: OwnerPermit = JS_OWNER): string {
  try {
    const active = resolve(state, 'RECOVERY_OWNER', owner);
    const attemptId = `00000000-0000-4000-9000-${(++attemptSequence).toString(16).padStart(12, '0')}`;
    bindingsOf(state).set(attemptId, active.generationId);
    const attempts = attemptsOf(state);
    attempts.set(attemptId, { generationId: active.generationId, fileName: active.fileName, fileIdentity: active.fileIdentity });
    while (attempts.size > MAX_OPEN_ATTEMPTS) attempts.delete(attempts.keys().next().value as string);
    const { freshInstall, ...rest } = active;
    return JSON.stringify({ ...rest, status: freshInstall ? 'create' : 'open', attemptId });
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    return JSON.stringify({ status: 'refused', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired });
  }
}

/** Port of SmartFinDatabaseLocation.releaseJsBinding (C3A r5). */
export function releaseJsBinding(state: DeviceState, generationId: string) {
  for (const [id, generation] of [...bindingsOf(state)]) if (generation === generationId) bindingsOf(state).delete(id);
  for (const [id, attempt] of [...attemptsOf(state)]) if (attempt.generationId === generationId) attemptsOf(state).delete(id);
}
export const openJsBinding = (state: DeviceState): string | null => [...bindingsOf(state).values()][0] ?? null;

/** Port of SmartFinDatabaseLocation.classifyOpenFailure / classifyAttempt (C3A r5), same order of checks. */
export function classifyOpenFailure(state: DeviceState, attemptId: string): Unavailable {
  const attempt = attemptsOf(state).get(attemptId);
  attemptsOf(state).delete(attemptId);
  bindingsOf(state).delete(attemptId);
  if (!attempt) return new Unavailable('OPEN_ATTEMPT_UNKNOWN', false, true);
  // Same as Kotlin: any unexpected exception while classifying is typed, never a loss.
  try { return classifyAttempt(state, attempt); } catch { return new Unavailable('DATABASE_IO_ERROR', false, true); }
}

function classifyAttempt(state: DeviceState, attempt: OpenAttempt): Unavailable {
  if (state.journal) return new Unavailable('RESTORE_PENDING', true, true);
  let meta: Meta;
  try {
    const recorded = readMetadata(state);
    if (recorded === null) return new Unavailable('METADATA_MISSING', false, true);
    meta = parse(recorded);
  } catch (error) { if (error instanceof Unavailable) return error; throw error; }
  if (meta.generationId !== attempt.generationId || meta.fileName !== attempt.fileName) return new Unavailable('GENERATION_CHANGED', false, true);
  const registered = attempt.fileIdentity;
  if (registered === null) return new Unavailable('DATABASE_OPEN_FAILED', false, true);
  if (meta.fileIdentity !== registered) return new Unavailable('GENERATION_CHANGED', false, true);
  const identity = state.files.get(attempt.fileName);
  if (identity === undefined) return new Unavailable('DATABASE_LOST', false, true); // ENOENT
  const errno = state.statError?.(attempt.fileName) ?? null;
  if (errno === 'EACCES' || errno === 'EPERM') return new Unavailable('DATABASE_ACCESS_DENIED', false, true);
  if (errno) return new Unavailable('DATABASE_IO_ERROR', false, true);
  if (identity !== registered) return new Unavailable('FILE_IDENTITY_MISMATCH', false, true);
  if (state.accessible && !state.accessible(attempt.fileName)) return new Unavailable('DATABASE_ACCESS_DENIED', false, true);
  if (state.readFails?.(attempt.fileName)) return new Unavailable('DATABASE_IO_ERROR', false, true);
  const content = inspectContent(state, attempt.fileName);
  return content ? refusal(pendingIfHot(content)) : new Unavailable('DATABASE_OPEN_FAILED', false, true);
}
