// C3A r3: diagnostic capture of resolver metadata in the synthetic Kotlin probe (scripts/c3a/PhaseC3AProbe.kt).
// LIMIT: Node cannot execute Kotlin or org.json. These tests (A) check the Kotlin source statically, (B) run the same
// contract as an executable specification next to the resolver specification (helpers/c3a/locationModel.ts). The real
// Kotlin behavior is exercised on the device by resolverMatrix (instrumental, phasec3a-native) and phasec3a-refused-corrupt.
import * as model from './helpers/c3a/locationModel';
import type { DeviceState } from './helpers/c3a/locationModel';

const fs = require('node:fs') as { readFileSync: (file: string, encoding: 'utf8') => string };
const probe = fs.readFileSync('scripts/c3a/PhaseC3AProbe.kt', 'utf8');
const harness = fs.readFileSync('scripts/c3a/phaseC3AHarness.js', 'utf8');
const LEGACY = 'smartfin.db';
const UNPARSABLE: [string, string][] = [
  ['malformado', '{not json'], ['truncado', '{"formatVersion":1,"installationId":"'], ['vacío', ''],
  ['array', '[1,2]'], ['null JSON', 'null'], ['cadena JSON', '"metadata"'], ['número JSON', '1'],
];

/** Executable specification of PhaseC3AProbe.metadataJson (JSON object, or the exact text flagged as unparsable). */
function diagnosticMetadata(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    throw new SyntaxError('not a JSON object');
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error; // only the expected JSON interpretation error is captured
    return { diagnostic: 'metadataParseFailed', parseFailed: true, parseError: error.message, unparsedText: text };
  }
}
const device = (changes: Partial<DeviceState>): DeviceState => ({ metadata: null, journal: false, files: new Map(), metadataWrites: 0, ...changes });
/** Same order as PhaseC3AProbe.case(): resolve first, then record the diagnostic copy. */
function probeCase(state: DeviceState, policy: model.Policy) {
  const before = { metadata: state.metadata, files: new Map(state.files), writes: state.metadataWrites };
  let observed: Record<string, unknown>;
  try { const active = model.resolve(state, policy); observed = { result: 'active', generationId: active.generationId }; }
  catch (error) {
    if (!(error instanceof model.Unavailable)) throw error;
    observed = { result: 'unavailable', code: error.code, retryable: error.retryable, recoveryRequired: error.recoveryRequired };
  }
  return { observed, metadata: diagnosticMetadata(state.metadata), before };
}

describe('C3A r3 (A) — fuente Kotlin de la sonda', () => {
  const body = probe.slice(probe.indexOf('private fun metadataJson()'), probe.indexOf('private fun parseFailedWith('));

  test('metadataJson captura solo org.json.JSONException, sin catch general, y no escribe nada', () => {
    expect(body).toContain('catch (error: org.json.JSONException)');
    expect(body).not.toMatch(/catch \((_|error): (Exception|Throwable)\)/);
    expect(body).toContain('.put("parseFailed", true)');
    expect(body).toContain('.put("unparsedText", text)');
    expect(body).not.toMatch(/writeMetadata|writeText|writeBytes|delete\(|AtomicFile/);
  });

  test('la evidencia de case() y de state() (phasec3a-refused-corrupt) usa la captura diagnóstica', () => {
    expect(probe).toContain('.put("databaseUnchanged", dbBefore == sha(legacy())).put("metadata", metadataJson() ?: JSONObject.NULL)');
    expect(probe).toContain('private fun state(): String = JSONObject().put("files", listing()).put("metadata", metadataJson() ?: JSONObject.NULL)');
    // case(): the resolver outcome is computed BEFORE the diagnostic copy, so the copy cannot change the observed code.
    const caseBody = probe.slice(probe.indexOf('private fun case('), probe.indexOf('// ─── A/B/C'));
    expect(caseBody.indexOf('val observed = outcome(policy)')).toBeLessThan(caseBody.indexOf('metadataJson()'));
    expect(harness).toContain("corrupt: 'METADATA_CORRUPT'");
  });

  test('resolverMatrix conserva todos los casos de r2 y añade las formas no interpretables y la continuación', () => {
    for (const name of ['fresh-owner-initializes-metadata-only', 'fresh-native-never-initializes', 'fresh-resume-same-generation',
      'initializing-native-refused', 'legacy-adoption-owner', 'legacy-adoption-native-before-js', 'adoption-repeated-without-writes',
      'metadata-corrupt-$p', 'metadata-future-format-$p', 'metadata-incomplete-$p', 'metadata-without-active-generation-$p',
      'metadata-active-without-identity-$p', 'generation-with-path-$p', 'generation-unknown-name-$p', 'registered-database-lost-$p',
      'registered-generation-lost-$p', 'recorded-identity-differs-$p', 'pointer-lost-$p', 'restore-journal-with-adopted-database-$p',
      'restore-journal-blocks-fresh-installation', 'legacy-empty-not-adopted-$p', 'legacy-not-sqlite-not-adopted-$p',
      'legacy-foreign-schema-not-adopted-$p', 'registered-empty-refused-$p', 'registered-foreign-schema-refused-$p',
      'format-version-$kind-refused', 'metadata-unparsable-$shape-$p', 'after-corrupt-valid-adoption-$p'])
      expect(probe).toContain(`"${name}"`);
    expect(probe.match(/case\(r, /g)).toHaveLength(28); // r2 had 26 case() calls; r3 adds 2, removes none
    for (const shape of ['"truncated"', '"empty"', '"array"', '"json-null"', '"json-string"', '"json-number"']) expect(probe).toContain(shape);
    expect(probe).toContain('parseFailedWith(it, "{not json") && recoveryRequired(it)');
  });
});

describe('C3A r3 (B) — contrato de la captura diagnóstica (especificación ejecutable)', () => {
  test('JSON válido: se conserva la representación exacta', () => {
    const text = JSON.stringify({ formatVersion: 1, installationId: 'x', activeGeneration: { status: 'active' } });
    expect(diagnosticMetadata(text)).toEqual(JSON.parse(text));
    expect(diagnosticMetadata(null)).toBeNull();
  });

  test.each(UNPARSABLE)('%s: rechazo tipado METADATA_CORRUPT intacto, texto original registrado, archivos sin cambios', (_label, text) => {
    for (const policy of ['RECOVERY_OWNER', 'NO_RECOVERY'] as const) {
      const state = device({ metadata: text, files: new Map([[LEGACY, '1:1']]) });
      const result = probeCase(state, policy);
      expect(result.observed).toEqual({ result: 'unavailable', code: 'METADATA_CORRUPT', retryable: false, recoveryRequired: true });
      expect(result.metadata).toMatchObject({ diagnostic: 'metadataParseFailed', parseFailed: true, unparsedText: text });
      expect(state.metadata).toBe(result.before.metadata); // never repaired or rewritten
      expect(state.metadataWrites).toBe(result.before.writes);
      expect(state.files).toEqual(result.before.files);
    }
  });

  test('formato futuro (JSON válido): METADATA_UNSUPPORTED con los metadatos tal cual, sin marca de fallo de interpretación', () => {
    const text = JSON.stringify({ formatVersion: 2, installationId: '00000000-0000-4000-8000-0000000000a1' });
    const result = probeCase(device({ metadata: text, files: new Map([[LEGACY, '1:1']]) }), 'NO_RECOVERY');
    expect(result.observed).toMatchObject({ code: 'METADATA_UNSUPPORTED', recoveryRequired: true });
    expect(result.metadata).toEqual(JSON.parse(text));
    expect(result.metadata).not.toHaveProperty('parseFailed');
  });

  test('recuperación requerida tras un diario pendiente: la captura no altera el código reintentable', () => {
    const result = probeCase(device({ journal: true, metadata: '{not json', files: new Map([[LEGACY, '1:1']]) }), 'RECOVERY_OWNER');
    expect(result.observed).toEqual({ result: 'unavailable', code: 'RESTORE_PENDING', retryable: true, recoveryRequired: true });
    expect(result.metadata).toMatchObject({ parseFailed: true, unparsedText: '{not json' });
  });

  test('la matriz continúa: tras todos los rechazos esperados, un caso posterior en estado limpio adopta normalmente', () => {
    const outcomes = UNPARSABLE.map(([, text]) => probeCase(device({ metadata: text, files: new Map([[LEGACY, '1:1']]) }), 'NO_RECOVERY').observed.code);
    expect(new Set(outcomes)).toEqual(new Set(['METADATA_CORRUPT']));
    const clean = device({ files: new Map([[LEGACY, '1:7']]) });
    const after = probeCase(clean, 'NO_RECOVERY');
    expect(after.observed.result).toBe('active');
    expect(after.metadata).toMatchObject({ activeGeneration: { origin: 'legacyAdoption', fileIdentity: '1:7' } });
    expect(after.metadata).not.toHaveProperty('parseFailed');
  });

  test('un error que no es de interpretación JSON no se silencia', () => {
    const failing = { toString: () => { throw new RangeError('not a parse error'); } } as unknown as string;
    expect(() => diagnosticMetadata(failing)).toThrow(RangeError);
  });
});
